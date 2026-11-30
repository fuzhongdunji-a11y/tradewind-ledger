// The screenshot scenes behind ?shot=start|play|end. stageShot(world, name) takes a freshly created
// world and rearranges it, field by field, into a frozen scene: nothing is simulated afterwards, so
// the same seed always paints the same frame. Placement uses the real world objects (ships, balls),
// never drawn fakes. Numbers come from SHOT in config.js; the few staging-only values live here.
import { CARGO, PORTS, SAILING, SHOT } from './config.js';
import { addShip, KIND_ENEMY, pointOfSailFactor, setBallProgress, shipWeight } from './world.js';
import { forceBroadside } from './combat.js';
import { SCREEN_PORT, SCREEN_SAIL, SCREEN_TITLE } from './render.js';

/** The wind in every scene: blowing toward this angle off the ship's heading (a beam reach), this strong. */
const WIND_OFF_HEADING = 1.0;
const WIND_STRENGTH = 0.85;
/** How far along its arc the play scene's balls hang: just off the muzzle, so flash and smoke are at their biggest. */
const ARC_PROGRESS = 0.12;
/** The end scene: a port with a cheap good to buy, and a believable mid-game ledger. */
const END_PORT = 'lantern';
const END_TIME = 40;
const END_LEDGER = { gold: 380, hull: 84, crew: 16, cargo: { spice: 8, cloth: 5 } };

/** Puts the ship under way at (x, y) on `heading`, sail at `trim`, at the speed that wind and weight would give it. */
function setUnderSail(world, x, y, heading, trim) {
  const player = world.player;
  const wind = world.wind;
  wind.angle = heading + WIND_OFF_HEADING;
  wind.strength = WIND_STRENGTH;
  wind.base = WIND_STRENGTH;
  wind.gustLeft = 0;
  const slow = Math.min(CARGO.maxSlow, CARGO.slowPerTon * shipWeight(player));
  Object.assign(player, {
    x,
    y,
    heading,
    trim,
    trimTarget: trim,
    speed: SAILING.topSpeed * pointOfSailFactor(heading, wind.angle) * WIND_STRENGTH * trim * (1 - slow),
    rudder: 0,
    dockedAt: null,
    nearPort: null,
  });
}

/** Adds a black-sail enemy at an offset from the player, under way on `heading`. */
function placeEnemy(world, offset) {
  const player = world.player;
  return addShip(world, KIND_ENEMY, player.x + offset.dx, player.y + offset.dy, offset.heading, { type: offset.type ?? 'brig' });
}

function stageStart(world) {
  const setup = SHOT.start;
  world.ships.length = 0;
  setUnderSail(world, setup.player.x, setup.player.y, setup.player.heading, setup.player.trim);
  for (const enemy of setup.enemies) placeEnemy(world, enemy);
  // bare: the title band and text own this frame, so the HUD rose and minimap are skipped in the staged shot only.
  return { screen: SCREEN_TITLE, menuIndex: 0, message: '', best: 0, over: null, bare: true };
}

function stagePlay(world) {
  const setup = SHOT.play;
  const player = world.player;
  const spec = setup.player;
  world.ships.length = 0;
  Object.assign(player, { hull: spec.hull, crew: spec.crew, guns: spec.guns, gold: spec.gold, cargo: { rum: spec.cargo } });
  setUnderSail(world, spec.x, spec.y, spec.heading, spec.trim);

  // One enemy on the horizon edge: the last (farthest) one in the config.
  const enemy = placeEnemy(world, setup.enemies[setup.enemies.length - 1]);
  enemy.speed = 0;
  const balls = forceBroadside(world, player, enemy.x, enemy.y);
  for (const ball of balls) setBallProgress(ball, ARC_PROGRESS);
  return { screen: SCREEN_SAIL, menuIndex: 0, message: 'Black sail off the port beam!', best: 0, over: null };
}

function stageEnd(world) {
  const port = PORTS.find((entry) => entry.id === END_PORT);
  const player = world.player;
  world.ships.length = 0;
  // Mid-way through the first market event (it always runs from at most 20 s to at least 70 s), so the news line shows.
  world.time = END_TIME;
  Object.assign(player, { gold: END_LEDGER.gold, hull: END_LEDGER.hull, crew: END_LEDGER.crew, cargo: { ...END_LEDGER.cargo } });
  setUnderSail(world, port.x, port.y, 0, SAILING.startTrim);
  Object.assign(player, { speed: 0, dockedAt: port.id, nearPort: port.id });
  return { screen: SCREEN_PORT, menuIndex: 0, message: `Welcome to ${port.name}.`, best: 0, over: null };
}

/** Sets `world` to the named scene (start, play or end; any other name is start) and returns the ui to draw. */
export function stageShot(world, name) {
  if (name === 'play') return stagePlay(world);
  if (name === 'end') return stageEnd(world);
  return stageStart(world);
}
