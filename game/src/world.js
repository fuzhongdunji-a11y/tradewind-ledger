// The game's state and the sailing simulation, with no drawing, no browser and no input handling:
// the chart's features, the drifting wind, the player's ship, the other ships' movement, and
// cannonballs in flight. step() advances one fixed step and returns what happened as bit flags.
// Fighting decisions (aiming, firing, damage, enemy behaviour) live in combat.js; buying and
// selling in trade.js. Those files change this state through the fields documented below.
//
// Units and angles follow config.js: radians, 0 = east, clockwise on screen. A wind angle is the
// direction the wind blows toward. A rudder of +1 turns clockwise (to starboard on screen).
import { CARGO, CHART, COMBAT, GOAL, ISLANDS, PLAYER, PORTS, SAILING, SHOALS, TRADE, TREASURE_ISLAND, WIND } from './config.js';
import { createRandom } from './random.js';

export const EVENT_DOCKED = 1;
export const EVENT_DIG = 2;
export const EVENT_HIT_ISLAND = 4;
export const EVENT_SCRAPED_SHOAL = 8;
export const EVENT_SUNK = 16;
export const EVENT_SHIP_SUNK = 32;
export const EVENT_SPLASH = 64;
export const EVENT_GUST = 128;

export const KIND_ENEMY = 'enemy';
export const KIND_MERCHANT = 'merchant';

const TAU = Math.PI * 2;
/** Land is every island plus the treasure island. */
const LAND = [...ISLANDS, TREASURE_ISLAND];
const HOME_PORT = PORTS.find((port) => port.home);

/** Share of top speed at which the rudder bites fully; slower, the ship turns at turnRateAtSpeedZero. */
const FULL_TURN_SPEED_SHARE = 0.4;
/** A land impact slower than this (px/s) costs nothing and raises no event. */
const MIN_IMPACT_SPEED = 15;
const IMPACT_SPEED_KEPT = 0.2;
/** How eagerly the wind's strength follows its slow target (per second). */
const STRENGTH_EASE = 0.5;
/** Other ships look this far ahead (px) for land, and keep this much clearance (px). */
const LOOKAHEAD = 90;
const LAND_CLEARANCE = 35;
const AVOID_TURN = 0.9;
/** A wandering ship picks a new waypoint within this distance (px) of the old one. */
const WAYPOINT_REACHED = 120;
const WANDER_SPEED = 0.7;
const MERCHANT_SPEED = 0.7;
/** Within this distance (px) of the chart edge margin other ships turn back toward the middle. */
const EDGE_TURN_BUFFER = 80;
/** Attempts at finding a clear starting spot for an enemy before settling for the last try. */
const SPAWN_TRIES = 60;
/** The swell's visual sway: amplitude (px, radians for roll) and periods (s). */
const SWELL = { x: 2.2, y: 3, roll: 0.05, periodX: 5.3, periodY: 3.7, periodRoll: 4.4 };

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const lerp = (from, to, amount) => from + (to - from) * amount;
const distance = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

/** The shortest signed turn from angle a to angle b, in -PI..PI. */
export function angleDiff(a, b) {
  return ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
}

function turnToward(current, target, maxTurn) {
  return current + clamp(angleDiff(current, target), -maxTurn, maxTurn);
}

/** Tons of goods in a hold (a goods-id -> tons map). */
export function cargoTons(cargo) {
  let tons = 0;
  for (const id in cargo) tons += cargo[id];
  return tons;
}

/** Everything the ship carries that slows it, in tons: goods, chest, guns and crew. */
export function shipWeight(ship) {
  return cargoTons(ship.cargo) + (ship.chest ? GOAL.chestWeight : 0) + ship.guns * PLAYER.gunWeight + ship.crew * CARGO.crewWeight;
}

/** Tons of goods the hold can still take: capacity less the guns' space, the chest and goods aboard. */
export function holdSpace(ship) {
  return Math.max(0, CARGO.holdCapacity - ship.guns * PLAYER.gunWeight - (ship.chest ? GOAL.chestWeight : 0) - cargoTons(ship.cargo));
}

/**
 * The speed multiplier for the angle between heading and the direction the wind comes FROM
 * (0 = head to wind, PI = dead downwind): luffing in the no-go zone, rising smoothly to the beam
 * reach (a right angle) and easing off to the downwind run.
 */
export function pointOfSailFactor(heading, windAngle) {
  const offWind = Math.abs(angleDiff(windAngle + Math.PI, heading));
  if (offWind <= SAILING.noGoAngle) return SAILING.upwindFactor;
  if (offWind < Math.PI / 2) {
    const along = (offWind - SAILING.noGoAngle) / (Math.PI / 2 - SAILING.noGoAngle);
    return lerp(SAILING.upwindFactor, SAILING.beamFactor, along * along * (3 - 2 * along));
  }
  return lerp(SAILING.beamFactor, SAILING.downwindFactor, (offWind - Math.PI / 2) / (Math.PI / 2));
}

/** The shoal under a point, or null. */
function shoalAt(x, y) {
  for (const shoal of SHOALS) if (distance(x, y, shoal.x, shoal.y) < shoal.r) return shoal;
  return null;
}

function isClearWater(x, y, margin) {
  for (const land of LAND) if (distance(x, y, land.x, land.y) < land.r + margin) return false;
  return true;
}

/** Pushes a ship out of any land it overlaps; returns the land touched, or null. */
function pushOutOfLand(ship, radius) {
  for (const land of LAND) {
    const dx = ship.x - land.x;
    const dy = ship.y - land.y;
    const gap = land.r + radius;
    const d = Math.hypot(dx, dy);
    if (d >= gap) continue;
    const nx = d > 0 ? dx / d : 1;
    const ny = d > 0 ? dy / d : 0;
    ship.x = land.x + nx * gap;
    ship.y = land.y + ny * gap;
    return land;
  }
  return null;
}

/** Keeps a ship inside the chart's margin; returns whether it had to. */
function clampToChart(ship) {
  const x = clamp(ship.x, CHART.edgeMargin, CHART.width - CHART.edgeMargin);
  const y = clamp(ship.y, CHART.edgeMargin, CHART.height - CHART.edgeMargin);
  const clamped = x !== ship.x || y !== ship.y;
  ship.x = x;
  ship.y = y;
  return clamped;
}

function createWind(random) {
  return {
    angle: WIND.startAngle,
    strength: WIND.startStrength,
    /** The slow, gust-free strength the real strength follows. */
    base: WIND.startStrength,
    gustLeft: 0,
    phaseSlow: random() * TAU,
    phaseFast: random() * TAU,
    phaseStrength: random() * TAU,
  };
}

function createPlayer() {
  return {
    x: HOME_PORT.x,
    y: HOME_PORT.y,
    heading: 0,
    speed: 0,
    rudder: 0,
    trim: SAILING.startTrim,
    trimTarget: SAILING.startTrim,
    /** The trim input last step, so a held key changes the trim once per press. */
    trimInput: 0,
    hull: PLAYER.hull,
    maxHull: PLAYER.hull,
    crew: PLAYER.crew,
    guns: PLAYER.startGuns,
    gold: PLAYER.startGold,
    /** goods id -> tons in the hold. */
    cargo: { rum: CARGO.startCargo },
    chest: false,
    /** Seconds until the guns can fire again (counted down by combat.js). */
    reload: 0,
    /** Gun recoil in px, kicking back along the heading and fading (set and decayed by combat.js). */
    recoil: 0,
    /** The port the ship is docked at (set on docking, cleared once it sails out of range), or null. */
    dockedAt: HOME_PORT.id,
    /** The port within docking range right now, or null. */
    nearPort: HOME_PORT.id,
    scrapeDamage: 0,
    inShoal: false,
    /** Visual sway only: it is never added to x, y or heading. */
    swell: { x: 0, y: 0, roll: 0 },
  };
}

export function createWorld(seed) {
  const random = createRandom(seed);
  const world = {
    seed,
    random,
    time: 0,
    wind: createWind(random),
    player: createPlayer(),
    /** Enemies and merchants (see addShip). */
    ships: [],
    /** Cannonballs in flight (see spawnBall). */
    balls: [],
    /** Where balls landed this step, for combat.js to resolve into hits: { x, y, owner, damage }. */
    landings: [],
    /** Splashes on the water, ageing out: { x, y, age }. */
    splashes: [],
    /** Ships removed this step because their hull reached 0 (loot them here). */
    sunkShips: [],
    nextShipId: 1,
    kills: 0,
    digProgress: 0,
    chestTaken: false,
    atEdge: false,
    over: false,
    spawnTimers: { enemy: 0, merchant: 0 },
    /** Set by combat.js's requestFire(), taken by updateCombat(): the player wants to fire. */
    pendingFire: false,
    /** Seconds of screen shake left after a broadside (render.js reads it, combat.js counts it down). */
    shake: 0,
    /** The last sunk ship's loot, for the HUD: { kind, gold, tons, good } or null (set by combat.js). */
    lastLoot: null,
    /** Dynamic port prices, kept by trade.js: port id -> good id -> { offset, at }. */
    market: {},
  };
  placeStartingShips(world);
  return world;
}

/**
 * Adds a ship of `kind` ('enemy' or 'merchant') and returns it. combat.js sets `controlled = true`
 * and writes `order` each step to take over the ship's course; otherwise the world steers it.
 * `aiState`, `reload` and `timer` are free for combat.js to use.
 */
export function addShip(world, kind, x, y, heading, overrides = {}) {
  const type = kind === KIND_ENEMY ? overrides.type ?? 'brig' : null;
  const stats = kind === KIND_ENEMY ? COMBAT.enemyTypes[type] : COMBAT.merchant;
  const ship = {
    id: world.nextShipId,
    kind,
    /** An enemy's type id (a COMBAT.enemyTypes key), or null for a merchant. */
    type,
    /** Rad/s this ship's rudder turns it (the world's default for merchants). */
    turnRate: stats.turnRate ?? SAILING.turnRate,
    x,
    y,
    heading,
    speed: 0,
    topSpeed: stats.topSpeed,
    hull: stats.hull,
    maxHull: stats.hull,
    crew: stats.crew ?? 0,
    guns: stats.guns ?? 0,
    /** What the ship is told to do: a heading and a share (0..1) of its top speed. */
    order: { heading, speed: 0 },
    controlled: false,
    aiState: 'patrol',
    reload: 0,
    timer: 0,
    /** Wander waypoint, or a merchant's destination port. */
    target: { x, y, port: null },
    ...overrides,
  };
  ship.speed = ship.speed || ship.topSpeed * WANDER_SPEED;
  world.nextShipId += 1;
  world.ships.push(ship);
  pickWaypoint(world, ship);
  return ship;
}

/**
 * Launches a ball from (x, y) to land at (toX, toY). Flight time = distance / shotSpeed, clamped to
 * flightMin..flightMax; the renderer draws the arc from `progress` alone. `owner` is 'player' or a ship id.
 */
export function spawnBall(world, owner, x, y, toX, toY, damage) {
  const duration = clamp(distance(x, y, toX, toY) / COMBAT.shotSpeed, COMBAT.flightMin, COMBAT.flightMax);
  const ball = { owner, fromX: x, fromY: y, toX, toY, x, y, progress: 0, duration, damage };
  world.balls.push(ball);
  return ball;
}

/** Puts a ball at `progress` (0..1) along its flight, updating its ground position; staged shots use it to freeze an arc mid-air. */
export function setBallProgress(ball, progress) {
  ball.progress = progress;
  ball.x = lerp(ball.fromX, ball.toX, progress);
  ball.y = lerp(ball.fromY, ball.toY, progress);
}

/** The win, if docked at the home port with the goal met: 'chest', 'gold', or null. */
export function checkWin(world) {
  const player = world.player;
  if (player.dockedAt !== HOME_PORT.id) return null;
  if (player.chest) return 'chest';
  return player.gold >= GOAL.winGold ? 'gold' : null;
}

// --- starting and spawning other ships ---

function randomChartPoint(world) {
  const random = world.random;
  return {
    x: CHART.edgeMargin + random() * (CHART.width - 2 * CHART.edgeMargin),
    y: CHART.edgeMargin + random() * (CHART.height - 2 * CHART.edgeMargin),
  };
}

/** Picks an enemy type by weight; the mix moves toward the heavier types as time passes and kills mount (seeded). */
function pickEnemyType(world) {
  const rules = COMBAT.enemy;
  const danger = clamp(world.time / rules.dangerSeconds + world.kills * rules.dangerPerKill, 0, 1);
  const ids = Object.keys(COMBAT.enemyTypes);
  const weights = ids.map((id) => lerp(COMBAT.enemyTypes[id].weightStart, COMBAT.enemyTypes[id].weightEnd, danger));
  let roll = world.random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let index = 0; index < ids.length; index += 1) {
    roll -= weights[index];
    if (roll < 0) return ids[index];
  }
  // Only reachable through rounding: fall back to the last type that has weight.
  return ids[weights.map((weight) => weight > 0).lastIndexOf(true)];
}

function placeStartingShips(world) {
  const random = world.random;
  for (let index = 0; index < COMBAT.enemy.spawnCount; index += 1) {
    let point = randomChartPoint(world);
    for (let tries = 0; tries < SPAWN_TRIES; tries += 1) {
      point = randomChartPoint(world);
      if (isClearWater(point.x, point.y, LAND_CLEARANCE) && distance(point.x, point.y, HOME_PORT.x, HOME_PORT.y) > COMBAT.enemy.sightRange) break;
    }
    addShip(world, KIND_ENEMY, point.x, point.y, random() * TAU, { type: pickEnemyType(world) });
  }
  for (let index = 0; index < COMBAT.merchant.count; index += 1) {
    const port = PORTS[(index * 2 + 1) % PORTS.length];
    addShip(world, KIND_MERCHANT, port.x, port.y + port.r + 20, random() * TAU);
  }
}

/** A point just inside a random edge of the chart, and a heading roughly toward the middle. */
function spawnAtEdge(world, kind) {
  const random = world.random;
  const side = Math.floor(random() * 4);
  const inset = CHART.edgeMargin + 10;
  const along = random();
  const x = side === 0 ? inset : side === 1 ? CHART.width - inset : lerp(inset, CHART.width - inset, along);
  const y = side === 2 ? inset : side === 3 ? CHART.height - inset : lerp(inset, CHART.height - inset, along);
  const towardMiddle = Math.atan2(CHART.height / 2 - y, CHART.width / 2 - x);
  addShip(world, kind, x, y, towardMiddle + (random() - 0.5) * 0.8, kind === KIND_ENEMY ? { type: pickEnemyType(world) } : {});
}

function respawnMissingShips(world, dt) {
  const wanted = { enemy: COMBAT.enemy.spawnCount, merchant: COMBAT.merchant.count };
  const afloat = { enemy: 0, merchant: 0 };
  for (const ship of world.ships) afloat[ship.kind] += 1;
  for (const kind of [KIND_ENEMY, KIND_MERCHANT]) {
    if (afloat[kind] >= wanted[kind]) {
      world.spawnTimers[kind] = COMBAT.enemy.respawnSeconds;
      continue;
    }
    world.spawnTimers[kind] -= dt;
    if (world.spawnTimers[kind] <= 0) {
      spawnAtEdge(world, kind);
      world.spawnTimers[kind] = COMBAT.enemy.respawnSeconds;
    }
  }
}

// --- wind ---

function updateWind(world, dt) {
  const wind = world.wind;
  const random = world.random;
  const time = world.time;
  let events = 0;

  const targetAngle =
    WIND.startAngle + WIND.swing * (0.7 * Math.sin((TAU * time) / WIND.turnPeriod + wind.phaseSlow) + 0.3 * Math.sin((TAU * time) / (WIND.turnPeriod * 0.37) + wind.phaseFast));
  wind.angle += clamp(angleDiff(wind.angle, targetAngle), -WIND.turnRate * dt, WIND.turnRate * dt);

  const middle = (WIND.minStrength + WIND.maxStrength) / 2;
  const half = (WIND.maxStrength - WIND.minStrength) / 2;
  const targetStrength = middle + half * Math.sin((TAU * time) / WIND.strengthPeriod + wind.phaseStrength);
  wind.base = lerp(wind.base, targetStrength, Math.min(1, STRENGTH_EASE * dt));

  // A gust swells and fades over gustSeconds. gustChance is a chance per second.
  if (wind.gustLeft > 0) wind.gustLeft = Math.max(0, wind.gustLeft - dt);
  else if (random() < WIND.gustChance * dt) {
    wind.gustLeft = WIND.gustSeconds;
    events |= EVENT_GUST;
  }
  const gust = wind.gustLeft > 0 ? WIND.gustBoost * Math.sin(Math.PI * (1 - wind.gustLeft / WIND.gustSeconds)) : 0;
  wind.strength = clamp(wind.base + gust, WIND.minStrength, WIND.maxStrength);
  return events;
}

// --- the player's ship ---

function steerPlayer(player, input, dt) {
  player.rudder = lerp(player.rudder, clamp(input.rudder, -1, 1), Math.min(1, SAILING.rudderEase * dt));

  // Each press of trim up/down moves the target one step; the sail follows at trimRate.
  const trimInput = Math.sign(input.trim);
  if (trimInput !== 0 && trimInput !== player.trimInput) {
    player.trimTarget = clamp(player.trimTarget + trimInput * SAILING.trimStep, SAILING.trimMin, SAILING.trimMax);
  }
  player.trimInput = trimInput;
  player.trim += clamp(player.trimTarget - player.trim, -SAILING.trimRate * dt, SAILING.trimRate * dt);

  const weight = shipWeight(player);
  const speedShare = Math.min(1, player.speed / (SAILING.topSpeed * FULL_TURN_SPEED_SHARE));
  const turnRate = lerp(SAILING.turnRateAtSpeedZero, SAILING.turnRate, speedShare) / (1 + CARGO.turnPenaltyPerTon * weight);
  player.heading += player.rudder * turnRate * dt;
}

function sailPlayer(world, dt) {
  const player = world.player;
  const wind = world.wind;
  const slow = Math.min(CARGO.maxSlow, CARGO.slowPerTon * shipWeight(player));
  const shoal = shoalAt(player.x, player.y);
  player.inShoal = shoal !== null;
  const shoalFactor = shoal ? CHART.shoalSlow : 1;
  const target = SAILING.topSpeed * pointOfSailFactor(player.heading, wind.angle) * wind.strength * player.trim * (1 - slow) * shoalFactor;
  const change = target - player.speed;
  player.speed += clamp(change, -SAILING.drag * dt, SAILING.acceleration * dt);
  player.x += Math.cos(player.heading) * player.speed * dt;
  player.y += Math.sin(player.heading) * player.speed * dt;
}

function applySwell(world) {
  const swell = world.player.swell;
  swell.x = SWELL.x * Math.sin((TAU * world.time) / SWELL.periodX);
  swell.y = SWELL.y * Math.sin((TAU * world.time) / SWELL.periodY);
  swell.roll = SWELL.roll * Math.sin((TAU * world.time) / SWELL.periodRoll);
}

/** Land, shoals, the chart's edge: returns event flags. */
function touchTerrain(world, dt) {
  const player = world.player;
  let events = 0;

  const impactSpeed = player.speed;
  if (pushOutOfLand(player, PLAYER.sailRadius)) {
    if (impactSpeed > MIN_IMPACT_SPEED) {
      player.hull -= CHART.islandDamage * (impactSpeed / SAILING.topSpeed);
      events |= EVENT_HIT_ISLAND;
    }
    player.speed *= IMPACT_SPEED_KEPT;
  }

  if (player.inShoal) {
    player.scrapeDamage += CHART.shoalDamagePerSecond * dt * (0.3 + 0.7 * Math.min(1, player.speed / SAILING.topSpeed));
    if (player.scrapeDamage >= 1) {
      player.scrapeDamage -= 1;
      player.hull -= 1;
      events |= EVENT_SCRAPED_SHOAL;
    }
  }

  world.atEdge = clampToChart(player);
  return events;
}

function updatePorts(world) {
  const player = world.player;
  let nearest = null;
  let nearestDistance = Infinity;
  for (const port of PORTS) {
    const d = distance(player.x, player.y, port.x, port.y);
    if (d <= port.r + TRADE.dockRange && d < nearestDistance) {
      nearest = port;
      nearestDistance = d;
    }
  }
  player.nearPort = nearest ? nearest.id : null;
  if (!nearest) {
    player.dockedAt = null;
    return 0;
  }
  if (player.dockedAt !== nearest.id && player.speed < TRADE.dockMaxSpeed) {
    player.dockedAt = nearest.id;
    player.speed = 0;
    return EVENT_DOCKED;
  }
  return 0;
}

function updateDig(world, dt) {
  const player = world.player;
  if (world.chestTaken) return 0;
  const spot = TREASURE_ISLAND.digSpot;
  if (distance(player.x, player.y, spot.x, spot.y) <= GOAL.digRange && player.speed < TRADE.dockMaxSpeed) {
    world.digProgress = Math.min(1, world.digProgress + dt / GOAL.digSeconds);
  } else {
    world.digProgress = Math.max(0, world.digProgress - 2 * dt / GOAL.digSeconds);
  }
  if (world.digProgress < 1) return 0;
  world.chestTaken = true;
  player.chest = true;
  return EVENT_DIG;
}

function stepPlayer(world, input, dt) {
  const player = world.player;
  steerPlayer(player, input, dt);
  sailPlayer(world, dt);
  let events = touchTerrain(world, dt);
  applySwell(world);
  events |= updatePorts(world);
  events |= updateDig(world, dt);
  if (player.hull <= 0) {
    player.hull = 0;
    world.over = true;
    events |= EVENT_SUNK;
  }
  return events;
}

// --- other ships ---

function pickWaypoint(world, ship) {
  if (ship.kind === KIND_MERCHANT) {
    let port;
    do port = PORTS[Math.floor(world.random() * PORTS.length)];
    while (PORTS.length > 1 && port.id === ship.target.port);
    ship.target = { x: port.x, y: port.y + port.r + 25, port: port.id };
  } else {
    const point = randomChartPoint(world);
    ship.target = { x: point.x, y: point.y, port: null };
  }
}

/** Bends a desired heading away from land lying ahead. */
function avoidLand(ship, heading) {
  const probeX = ship.x + Math.cos(heading) * LOOKAHEAD;
  const probeY = ship.y + Math.sin(heading) * LOOKAHEAD;
  for (const land of LAND) {
    if (distance(probeX, probeY, land.x, land.y) >= land.r + LAND_CLEARANCE) continue;
    const side = Math.sin(heading) * (land.x - ship.x) - Math.cos(heading) * (land.y - ship.y);
    return heading + (side > 0 ? -AVOID_TURN : AVOID_TURN);
  }
  return heading;
}

/** The world's own orders for a ship nobody else controls: wander, or a merchant's run between ports. */
function defaultOrder(world, ship) {
  const player = world.player;
  const order = ship.order;
  let speed = ship.kind === KIND_MERCHANT ? MERCHANT_SPEED : WANDER_SPEED;
  let heading;

  if (ship.kind === KIND_MERCHANT && distance(ship.x, ship.y, player.x, player.y) < COMBAT.merchant.fleeRange) {
    heading = Math.atan2(ship.y - player.y, ship.x - player.x);
    speed = 1;
  } else {
    if (distance(ship.x, ship.y, ship.target.x, ship.target.y) < WAYPOINT_REACHED) pickWaypoint(world, ship);
    heading = Math.atan2(ship.target.y - ship.y, ship.target.x - ship.x);
  }

  const nearEdge =
    ship.x < CHART.edgeMargin + EDGE_TURN_BUFFER ||
    ship.x > CHART.width - CHART.edgeMargin - EDGE_TURN_BUFFER ||
    ship.y < CHART.edgeMargin + EDGE_TURN_BUFFER ||
    ship.y > CHART.height - CHART.edgeMargin - EDGE_TURN_BUFFER;
  if (nearEdge) heading = Math.atan2(CHART.height / 2 - ship.y, CHART.width / 2 - ship.x);

  order.heading = avoidLand(ship, heading);
  order.speed = speed;
}

function moveShip(ship, dt) {
  ship.heading = turnToward(ship.heading, ship.order.heading, ship.turnRate * dt);
  const shoalFactor = shoalAt(ship.x, ship.y) ? CHART.shoalSlow : 1;
  const target = ship.topSpeed * clamp(ship.order.speed, 0, 1) * shoalFactor;
  ship.speed += clamp(target - ship.speed, -SAILING.drag * dt, SAILING.acceleration * dt);
  ship.x += Math.cos(ship.heading) * ship.speed * dt;
  ship.y += Math.sin(ship.heading) * ship.speed * dt;
  if (pushOutOfLand(ship, PLAYER.sailRadius)) ship.speed *= IMPACT_SPEED_KEPT;
  clampToChart(ship);
}

/** Removes ships whose hull reached 0 (last step's damage), recording them in world.sunkShips. */
function removeSunkShips(world) {
  world.sunkShips.length = 0;
  let events = 0;
  for (let index = world.ships.length - 1; index >= 0; index -= 1) {
    const ship = world.ships[index];
    if (ship.hull > 0) continue;
    world.ships.splice(index, 1);
    world.sunkShips.push(ship);
    if (ship.kind === KIND_ENEMY) world.kills += 1;
    events |= EVENT_SHIP_SUNK;
  }
  return events;
}

function stepShips(world, dt) {
  for (const ship of world.ships) {
    if (!ship.controlled) defaultOrder(world, ship);
    moveShip(ship, dt);
  }
}

// --- cannonballs ---

function stepBalls(world, dt) {
  let events = 0;
  for (let index = world.balls.length - 1; index >= 0; index -= 1) {
    const ball = world.balls[index];
    setBallProgress(ball, ball.progress + dt / ball.duration);
    if (ball.progress < 1) continue;
    world.balls.splice(index, 1);
    world.landings.push({ x: ball.toX, y: ball.toY, owner: ball.owner, damage: ball.damage });
    world.splashes.push({ x: ball.toX, y: ball.toY, age: 0 });
    events |= EVENT_SPLASH;
  }
  for (let index = world.splashes.length - 1; index >= 0; index -= 1) {
    world.splashes[index].age += dt;
    if (world.splashes[index].age >= COMBAT.splashSeconds) world.splashes.splice(index, 1);
  }
  return events;
}

/**
 * One fixed step. `input` = { rudder: -1|0|1, trim: -1|0|1 } (held values; a trim press counts once).
 * Returns EVENT_* bit flags. After the player is sunk (`world.over`) the sea keeps moving but the
 * player's ship no longer does.
 */
export function step(world, input, dt) {
  world.landings.length = 0;
  let events = removeSunkShips(world);
  world.time += dt;
  events |= updateWind(world, dt);
  if (!world.over) events |= stepPlayer(world, input, dt);
  stepShips(world, dt);
  respawnMissingShips(world, dt);
  events |= stepBalls(world, dt);
  return events;
}
