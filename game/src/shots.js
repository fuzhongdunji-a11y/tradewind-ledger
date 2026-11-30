// The screenshot scenes behind ?shot=start|play|end|win. stageShot(world, name) takes a freshly created
// world and rearranges it, field by field, into a frozen scene: nothing is simulated afterwards, so
// the same seed always paints the same frame. Placement uses the real world objects (ships, balls),
// never drawn fakes. Numbers come from SHOT in config.js; the few staging-only values live here.
import { CARGO, COMBAT, PORTS, SAILING, SHOT } from './config.js';
import { addShip, KIND_ENEMY, pointOfSailFactor, setBallProgress, shipWeight } from './world.js';
import { forceBroadside } from './combat.js';
import { SCREEN_OVER, SCREEN_PORT, SCREEN_SAIL, SCREEN_TITLE } from './render.js';
import { buildOver } from './score.js';
import { marketEvents } from './trade.js';

/** The wind in every scene: blowing toward this angle off the ship's heading (a beam reach), this strong. */
const WIND_OFF_HEADING = 1.0;
const WIND_STRENGTH = 0.85;
/** How far along its arc the play scene's balls hang: just off the muzzle, so flash and smoke are at their biggest. */
const ARC_PROGRESS = 0.12;
/** The end scene: the fallback port (used when no market event is running at the staged time), and a believable mid-game ledger. */
const END_PORT = 'lantern';
const END_TIME = 40;
const END_LEDGER = { gold: 380, hull: 84, crew: 16, cargo: { spice: 8, cloth: 5 } };
/** The win scene: home port, a frozen clock under par (so the speed bonus is real), and a fortune traded up
 *  to a purse just past the goal (the win fires on docking, so a real run ends a little over the line). */
const WIN_TIME = 512;
const WIN_LEDGER = { gold: 2560, hull: 76, crew: 15, guns: 6, cargo: { rum: 6, spice: 4 } };
/** The win ship rides at anchor this far south of the port centre: still inside dock range (port.r + TRADE.dockRange),
 *  and it walks the camera far enough south that Skull Cay below Gull Haven sits whole in the frame (halo, land, name) instead of clipped by its lower edge. */
const WIN_ANCHOR_DY = 90;
/** The end ship rides at anchor this far east of the port centre: still inside dock range for every port (smallest port.r 55 + TRADE.dockRange 70 = 125 >= 100),
 *  and it walks the camera far enough east that the island west of Cape Ember (halo included) leaves the frame whole instead of showing a clipped sliver at the left edge. */
const END_ANCHOR_DX = 100;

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
  // bare: the title band and text own this frame, so the HUD rose and minimap are skipped in the staged shot only, and no hostile sails here - black sails are met at sea (the play scene).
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
  // The landings are this same broadside's fall of shot, built as world.js stepBalls builds them and marked by the
  // game's own hit rule (combat.js shipHitBy: within hitRadius of a living ship; the enemy is the only one here),
  // so fx.note paints the impact (flash, debris, damage number) at the enemy. The balls stay at ARC_PROGRESS: the arc is drawn from them.
  for (const ball of balls) {
    const landing = { x: ball.toX, y: ball.toY, owner: ball.owner, damage: ball.damage };
    if (enemy.hull > 0 && Math.hypot(landing.x - enemy.x, landing.y - enemy.y) < COMBAT.hitRadius) {
      landing.hit = true;
      landing.ship = enemy;
    }
    world.landings.push(landing);
  }
  return { screen: SCREEN_SAIL, menuIndex: 0, message: 'Black sail off the port beam!', best: 0, over: null };
}

function stageEnd(world) {
  const player = world.player;
  world.ships.length = 0;
  // Mid-way through the first market event (it always runs from at most 20 s to at least 70 s). Dock where that
  // event runs, so the port screen shows the event itself (news line, trend arrow, event-scaled price) instead of
  // a rumour of one elsewhere; a real run can reach this too (sail to that port while its event runs).
  world.time = END_TIME;
  const event = marketEvents(world).find((entry) => entry.strength > 0);
  const port = PORTS.find((entry) => entry.id === (event ? event.port : END_PORT));
  Object.assign(player, { gold: END_LEDGER.gold, hull: END_LEDGER.hull, crew: END_LEDGER.crew, cargo: { ...END_LEDGER.cargo } });
  setUnderSail(world, port.x + END_ANCHOR_DX, port.y, 0, SAILING.startTrim);
  Object.assign(player, { speed: 0, dockedAt: port.id, nearPort: port.id });
  return { screen: SCREEN_PORT, menuIndex: 0, message: `Welcome to ${port.name}.`, best: 0, over: null };
}

/** Docked at the home port with a full purse and no chest (the state checkWin calls a 'gold' win): a fortune traded up and brought home, score screen up. */
function stageWin(world) {
  const port = PORTS.find((entry) => entry.home);
  const player = world.player;
  world.ships.length = 0;
  world.time = WIN_TIME;
  world.chestTaken = false;
  Object.assign(player, { ...WIN_LEDGER, cargo: { ...WIN_LEDGER.cargo }, chest: false });
  setUnderSail(world, port.x, port.y + WIN_ANCHOR_DY, 0, SAILING.startTrim);
  Object.assign(player, { speed: 0, dockedAt: port.id, nearPort: port.id });
  // Built exactly as main.js does at a real win (no stored best yet).
  const over = buildOver(world, 'victory', 'gold');
  over.best = 0;
  over.newBest = over.score > over.best;
  if (over.newBest) over.best = over.score;
  return { screen: SCREEN_OVER, menuIndex: 0, message: `Victory. Score ${over.score}.`, best: over.best, over };
}

/** Sets `world` to the named scene (start, play, end or win; any other name is start) and returns the ui to draw. */
export function stageShot(world, name) {
  if (name === 'play') return stagePlay(world);
  if (name === 'end') return stageEnd(world);
  if (name === 'win') return stageWin(world);
  return stageStart(world);
}
