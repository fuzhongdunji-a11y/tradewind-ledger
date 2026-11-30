// Naval combat: the player's broadsides, the enemies' approach-fire-flee behaviour, the merchants'
// running from danger, and what cannonballs do when they land. world.js flies the balls and lists
// where they landed this step (world.landings); this file is the one place those landings become
// damage, sinkings and loot.
//
// Call order each frame: world.step(...) first, then updateCombat(world, dt). Landings and sunk ships
// from world.step are only valid until the next world.step, so combat must run right after it.
//
// Firing: main.js calls requestFire(world) on each step the fire key is held; updateCombat takes
// that request, and the reload decides whether a broadside actually leaves the guns.
import { CHART, COMBAT, TRADE } from './config.js';
import { angleDiff, EVENT_SUNK, holdSpace, KIND_ENEMY, KIND_MERCHANT, spawnBall } from './world.js';
import { clamp, distance } from './geom.js';

export const EVENT_PLAYER_FIRED = 256;
export const EVENT_ENEMY_FIRED = 512;
export const EVENT_PLAYER_HIT = 1024;
export const EVENT_ENEMY_HIT = 2048;
export const EVENT_LOOT = 4096;

export const STATE_PATROL = 'patrol';
export const STATE_APPROACH = 'approach';
export const STATE_FIGHT = 'fight';
export const STATE_FLEE = 'flee';
export const STATE_RUN = 'run';

/** Gap along the hull (px) between the guns of one broadside, so the balls leave side by side. */
const GUN_SPACING = 7;
/** A ship with no target in range fires toward its bow, landing this share of the cannon range away. */
const BOW_SHOT_SHARE = 0.75;
/** An enemy only fires when its heading is within this of square-on to the player (cosine of the angle off the beam). */
const BROADSIDE_TOLERANCE = 0.75;
/** The enemies' reload varies by this much either side, and a first shot comes this soon at most (shares of reload). */
const RELOAD_JITTER = 0.15;
const FIRST_SHOT_SHARE = 0.8;
/** An enemy gives up the chase once the player is this many times sightRange away. */
const LOSE_SIGHT_SHARE = 1.15;
/** A merchant keeps running this long (s) after the danger it saw is gone. */
const RUN_SECONDS = 4;
/** A fleeing enemy is gone once this close (px) to the chart's edge margin. */
const DESPAWN_BUFFER = 8;
/** Chance that a sunk ship's loot includes goods as well as gold. */
const LOOT_CARGO_CHANCE = 0.6;

/** The player asks to fire; updateCombat takes the request on its next call. */
export function requestFire(world) {
  world.pendingFire = true;
}

/** Seconds between the player's broadsides: a bigger crew loads faster. */
export function playerReloadSeconds(player) {
  return COMBAT.reload - COMBAT.reloadPerCrewBonus * player.crew;
}

function ownerOf(world, ship) {
  return ship === world.player ? 'player' : ship.id;
}

/** Where a moving ship will be when a ball fired from (fromX, fromY) arrives. */
function leadPoint(target, fromX, fromY) {
  const flight = clamp(distance(fromX, fromY, target.x, target.y) / COMBAT.shotSpeed, COMBAT.flightMin, COMBAT.flightMax);
  return {
    x: target.x + Math.cos(target.heading) * target.speed * flight,
    y: target.y + Math.sin(target.heading) * target.speed * flight,
  };
}

/**
 * Fires one ball per gun from `ship` (the player or another ship) toward (targetX, targetY), each with
 * its own aim error of up to `aimError` radians either side, each hitting for `damage`. It ignores reload and range and sets no
 * recoil: the normal paths do that around it. Returns the balls, so a staged shot can set
 * `ball.progress` to freeze an arc mid-flight.
 */
export function forceBroadside(world, ship, targetX, targetY, aimError = COMBAT.spread, damage = COMBAT.damagePerGun) {
  const owner = ownerOf(world, ship);
  const guns = Math.max(1, ship.guns);
  const bearing = Math.atan2(targetY - ship.y, targetX - ship.x);
  const range = distance(ship.x, ship.y, targetX, targetY);
  const balls = [];
  for (let gun = 0; gun < guns; gun += 1) {
    const slot = (gun - (guns - 1) / 2) * GUN_SPACING;
    const x = ship.x + Math.cos(ship.heading) * slot;
    const y = ship.y + Math.sin(ship.heading) * slot;
    const aim = bearing + (world.random() * 2 - 1) * aimError;
    balls.push(spawnBall(world, owner, x, y, x + Math.cos(aim) * range, y + Math.sin(aim) * range, damage));
  }
  return balls;
}

/** The nearest afloat ship of `kind` within cannon range of the player, or null. */
function nearestInRange(world, kind) {
  const player = world.player;
  let best = null;
  let bestDistance = COMBAT.range;
  for (const ship of world.ships) {
    if (ship.kind !== kind || ship.hull <= 0) continue;
    const d = distance(player.x, player.y, ship.x, ship.y);
    if (d <= bestDistance) {
      best = ship;
      bestDistance = d;
    }
  }
  return best;
}

function firePlayer(world) {
  const player = world.player;
  if (player.guns <= 0) return 0;
  // Enemies first, so a fight is aimed as before; with none in range the guns take a merchant.
  const target = nearestInRange(world, KIND_ENEMY) ?? nearestInRange(world, KIND_MERCHANT);
  let aim;
  if (target) aim = leadPoint(target, player.x, player.y);
  else aim = { x: player.x + Math.cos(player.heading) * COMBAT.range * BOW_SHOT_SHARE, y: player.y + Math.sin(player.heading) * COMBAT.range * BOW_SHOT_SHARE };
  forceBroadside(world, player, aim.x, aim.y, COMBAT.spread);
  player.reload = playerReloadSeconds(player);
  player.recoil = COMBAT.recoilKick;
  world.shake = COMBAT.shakeSeconds;
  return EVENT_PLAYER_FIRED;
}

// --- what landings do ---

/** The ship a landing at (x, y) hits: the nearest one within hitRadius that the owner is at war with. */
function shipHitBy(world, landing) {
  const radius = COMBAT.hitRadius;
  let best = null;
  let bestDistance = radius;
  const consider = (ship) => {
    const d = distance(landing.x, landing.y, ship.x, ship.y);
    if (d < bestDistance) {
      best = ship;
      bestDistance = d;
    }
  };
  if (landing.owner === 'player') {
    for (const ship of world.ships) if (ship.hull > 0) consider(ship);
  } else {
    consider(world.player);
    for (const ship of world.ships) if (ship.kind === KIND_MERCHANT && ship.id !== landing.owner) consider(ship);
  }
  return best;
}

function resolveLandings(world) {
  let events = 0;
  for (const landing of world.landings) {
    const ship = shipHitBy(world, landing);
    if (!ship) continue;
    landing.hit = true;
    landing.ship = ship; // for feedback.js: which ship to flash
    ship.hull -= landing.damage;
    if (ship === world.player) {
      events |= EVENT_PLAYER_HIT;
      if (ship.hull <= 0 && !world.over) {
        ship.hull = 0;
        world.over = true;
        events |= EVENT_SUNK;
      }
    } else {
      ship.lastHitBy = landing.owner;
      events |= EVENT_ENEMY_HIT;
    }
  }
  return events;
}

/** Credits the loot of every ship the player sank (world.sunkShips, from the last world.step). */
function collectLoot(world) {
  let events = 0;
  const player = world.player;
  for (const ship of world.sunkShips) {
    if (ship.lastHitBy !== 'player') continue;
    const stats = ship.kind === KIND_ENEMY ? COMBAT.enemyTypes[ship.type] : COMBAT.merchant;
    const loot = { kind: ship.kind, gold: stats.lootGold, tons: 0, good: null };
    player.gold += stats.lootGold;
    if (world.random() < LOOT_CARGO_CHANCE) {
      const good = TRADE.goods[Math.floor(world.random() * TRADE.goods.length)];
      const tons = Math.min(stats.lootCargo, Math.floor(holdSpace(player)));
      if (tons > 0) {
        player.cargo[good.id] = (player.cargo[good.id] ?? 0) + tons;
        loot.tons = tons;
        loot.good = good.id;
      }
    }
    world.lastLoot = loot;
    events |= EVENT_LOOT;
  }
  return events;
}

// --- enemy behaviour ---

function setOrder(ship, heading, speed) {
  ship.controlled = true;
  ship.order.heading = heading;
  ship.order.speed = speed;
}

function enemyFlees(ship, player) {
  const awayFromPlayer = Math.atan2(ship.y - player.y, ship.x - player.x);
  setOrder(ship, awayFromPlayer, 1);
  const margin = CHART.edgeMargin + DESPAWN_BUFFER;
  return ship.x < margin || ship.x > CHART.width - margin || ship.y < margin || ship.y > CHART.height - margin;
}

/** The heading that closes on the player while turning the ship broadside to it, and backs off when too close. */
function firingHeading(ship, player, range) {
  const type = COMBAT.enemyTypes[ship.type];
  const bearing = Math.atan2(player.y - ship.y, player.x - ship.x);
  const quarter = Math.PI / 2;
  let offset = quarter;
  if (range < type.keepRange) offset += ((type.keepRange - range) / type.keepRange) * quarter;
  else if (range > type.fireRange) offset -= clamp((range - type.fireRange) / (COMBAT.enemy.sightRange - type.fireRange), 0, 1) * quarter;
  return bearing + ship.side * offset;
}

function enemyFiresAt(world, ship, range) {
  const player = world.player;
  const type = COMBAT.enemyTypes[ship.type];
  if (ship.reload > 0 || ship.guns <= 0 || range > type.fireRange) return 0;
  const bearing = Math.atan2(player.y - ship.y, player.x - ship.x);
  if (Math.abs(Math.cos(angleDiff(ship.heading, bearing))) > BROADSIDE_TOLERANCE) return 0;
  const aim = leadPoint(player, ship.x, ship.y);
  forceBroadside(world, ship, aim.x, aim.y, type.aimError, type.damage);
  ship.reload = type.reload * (1 + (world.random() * 2 - 1) * RELOAD_JITTER);
  return EVENT_ENEMY_FIRED;
}

/** Runs one enemy's state machine; returns event flags, and true in `gone` when it should leave the sea. */
function updateEnemy(world, ship) {
  const player = world.player;
  const type = COMBAT.enemyTypes[ship.type];
  const range = distance(ship.x, ship.y, player.x, player.y);
  const sighted = !player.dockedAt && range < COMBAT.enemy.sightRange * (ship.aiState === STATE_PATROL ? 1 : LOSE_SIGHT_SHARE);

  if (ship.side === undefined) ship.side = world.random() < 0.5 ? -1 : 1;
  if (ship.aiState !== STATE_FLEE && ship.hull < ship.maxHull * COMBAT.enemy.fleeHullShare) ship.aiState = STATE_FLEE;

  if (ship.aiState === STATE_FLEE) return { events: 0, gone: enemyFlees(ship, player) };

  if (!sighted) {
    ship.aiState = STATE_PATROL;
    ship.controlled = false;
    return { events: 0, gone: false };
  }
  if (ship.aiState === STATE_PATROL) ship.reload = Math.max(ship.reload, world.random() * type.reload * FIRST_SHOT_SHARE);
  ship.aiState = range > type.fireRange ? STATE_APPROACH : STATE_FIGHT;
  setOrder(ship, firingHeading(ship, player, range), ship.aiState === STATE_APPROACH ? 1 : 0.6);
  return { events: ship.aiState === STATE_FIGHT ? enemyFiresAt(world, ship, range) : 0, gone: false };
}

// --- merchant behaviour ---

/** Where the danger is for a merchant: the nearest enemy, or a ball's current position (not its landing spot, which no sailor could know), within fleeRange. */
function dangerNear(world, ship) {
  let danger = null;
  let nearest = COMBAT.merchant.fleeRange;
  const consider = (x, y) => {
    const d = distance(ship.x, ship.y, x, y);
    if (d < nearest) {
      nearest = d;
      danger = { x, y };
    }
  };
  for (const other of world.ships) if (other.kind === KIND_ENEMY) consider(other.x, other.y);
  for (const ball of world.balls) consider(ball.x, ball.y);
  return danger;
}

function updateMerchant(world, ship, dt) {
  const danger = dangerNear(world, ship);
  if (danger) {
    ship.timer = RUN_SECONDS;
    ship.runFrom = danger;
  } else ship.timer = Math.max(0, ship.timer - dt);

  if (ship.timer > 0) {
    ship.aiState = STATE_RUN;
    setOrder(ship, Math.atan2(ship.y - ship.runFrom.y, ship.x - ship.runFrom.x), 1);
  } else {
    // Back under the world's own orders: sail between ports (it still bolts from the player itself).
    ship.aiState = STATE_PATROL;
    ship.controlled = false;
  }
}

/**
 * Advances combat one step: reloads, loot from ships sunk last step, ball impacts, the player's fire
 * request, and every other ship's behaviour. Returns EVENT_* flags (this file's, plus world.js's
 * EVENT_SUNK when the player's hull reaches 0).
 */
export function updateCombat(world, dt) {
  const player = world.player;
  let events = 0;

  player.reload = Math.max(0, player.reload - dt);
  world.shake = Math.max(0, world.shake - dt);
  player.recoil = Math.max(0, player.recoil - (COMBAT.recoilKick * dt) / COMBAT.shakeSeconds);

  events |= collectLoot(world);
  events |= resolveLandings(world);

  if (world.pendingFire) {
    world.pendingFire = false;
    if (!world.over && player.reload <= 0) events |= firePlayer(world);
  }

  for (let index = world.ships.length - 1; index >= 0; index -= 1) {
    const ship = world.ships[index];
    if (ship.hull <= 0) continue; // sunk: world.step removes it next frame
    ship.reload = Math.max(0, ship.reload - dt);
    if (ship.kind === KIND_MERCHANT) {
      updateMerchant(world, ship, dt);
      continue;
    }
    const result = updateEnemy(world, ship);
    events |= result.events;
    if (result.gone) world.ships.splice(index, 1);
  }
  return events;
}
