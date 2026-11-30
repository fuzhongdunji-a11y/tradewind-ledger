// Visual feedback that is not part of the simulation: a white flash on a ship that was just hit,
// a small camera kick when the player is hurt, numbers that float up and fade (damage, loot, trade
// gold), and the gun effects below. It only reads what the game already reports (the event bits, the
// balls and the landings combat.js resolved) and keeps its own short-lived state; nothing here changes
// the world. In ?shot= mode main.js notes the staged world once, so a scene can show the moment of a
// shot. render.js and ship-view.js draw what this holds.
//
//   const fx = createFeedback();
//   fx.note(world, events)       after each sea step: reads the event bits, world.balls and world.landings
//   fx.trade(gold)               a market deal: +gold earned, -gold spent (floats in the view's right strip)
//   fx.update(dt)                once per frame (not while paused)
//   fx.reset()                   a new voyage or the title
//   fx.flashOf(ship) -> 0..1     white overlay strength on a ship's hull
//   fx.recoilOf(ship) -> 0..1    how far a ship that just fired is kicked back (the player has player.recoil)
//   fx.shakeOffset() -> {x, y}   px to add to the camera
//   fx.holdsWorld() -> bool      true while a hit or sinking freezes the world (main.js then runs no step)
//   fx.zoomScale() -> 1..1.03    the firing pulse on the sea view's scale; exactly 1 when idle
//   fx.floaters                  [{ text, x, y, screen, size, color, age, life }]; world px, or view px if `screen`
//   fx.effects                   [{ type, x, y, angle, age, life, parts, wx, wy, dark, scale, ... }], world px
// Hitstop and the firing zoom are driven only by event bits, so a staged ?shot= scene (noted with
// events 0, never stepped) leaves both idle. The world is held in whole steps only: main.js simply
// runs none while holdsWorld() is true; dt is never scaled.
// The firing shake already exists (world.shake, set by combat.js and applied in render.js's camera).
//
// Gun effects. note() spots every new ball in world.balls (muzzle flash and powder smoke at the gun,
// a hull recoil for the ship that fired), every landing (splinters and sparks on a hit, a tall water
// column on a miss) and every ship in world.sunkShips (it rolls over and goes down, with bubbles and
// floating planks). Effect types: flash, smoke, debris, column, sink. They are deterministic: shapes
// come from a private seeded generator (reset() reseeds it) used only in note() order, and ship-view.js
// places everything from `age` alone, so the frame rate never changes what is painted.
import { COMBAT, PALETTE, VIEW } from './config.js';
import { EVENT_LOOT, EVENT_PLAYER_FIRED, EVENT_PLAYER_HIT } from './combat.js';
import { EVENT_HIT_ISLAND, EVENT_SHIP_SUNK, EVENT_SUNK } from './world.js';
import { createRandom } from './random.js';

const FLASH_SECONDS = 0.14;
const FLASH_STRENGTH = 0.75;
/** Camera kick when the player is hurt: px at the start, fading over `seconds`. Gentle on purpose. */
const HURT_SHAKE = { px: 4, seconds: 0.2, rateX: 83, rateY: 71 };
/** Hitstop (s of real time with no world step): a player's ball hitting a ship, or a ship the player sank.
 *  After a hold, plain hits freeze nothing for `cooldown` more seconds (a broadside is one beat). */
const HITSTOP = { hit: 0.05, sink: 0.09, cooldown: 0.4 };
/** Firing pulse: the sea view is scaled up by `amount` at the shot and eases back over `seconds`. */
const FIRE_ZOOM = { amount: 0.03, seconds: 0.25 };
const FLOATER_SECONDS = 1.1;
/** How far (px) a number climbs over its life; render.js eases it. */
export const FLOATER_RISE = 46;
/** A new number is shifted along these x offsets (px) so ones born together do not stack. */
const LANES = [0, -26, 26];
const MAX_FLOATERS = 24;
const FX_SEED = 0x7a1d;
const MAX_EFFECTS = 64;
/** Seconds each effect type lives. */
const LIFE = { flash: 0.24, smoke: 2.0, debris: 0.9, column: 1.0, sink: 3.4 };
const RECOIL_SECONDS = 0.3;
/** How far ahead of the gun (px) the flash and smoke start, so they leave the hull's side. */
const MUZZLE_REACH = 20;
/** The nearest ship within this many px of a new ball's origin is the one that fired it. */
const FIRER_REACH = 40;
/** Where trade gold floats (view px): the dimmed strip right of the market box. */
const TRADE_SPOT = { x: VIEW.width - 80, y: 330 };

export function createFeedback() {
  const flashes = new Map();
  const recoils = new Map();
  const floaters = [];
  const effects = [];
  let seenBalls = new WeakSet();
  let random = createRandom(FX_SEED);
  let shake = 0;
  let clock = 0;
  let lane = 0;
  let hold = 0;
  let holdCooldown = 0;
  let zoom = 0;

  function float(text, x, y, color, size, screen = false) {
    floaters.push({ text, x: x + LANES[lane % LANES.length], y, screen, size, color, age: 0, life: FLOATER_SECONDS });
    lane += 1;
    if (floaters.length > MAX_FLOATERS) floaters.shift();
  }

  /** Freeze the world for `seconds`; a plain hit is ignored in the cooldown, a sinking never is. Never stacks. */
  function freeze(seconds) {
    if (seconds <= HITSTOP.hit && holdCooldown > 0) return;
    hold = Math.max(hold, seconds);
    holdCooldown = Math.max(holdCooldown, seconds + HITSTOP.cooldown);
  }

  const spread = (amount) => (random() * 2 - 1) * amount;

  function add(type, x, y, angle, parts, extra = {}) {
    effects.push({ type, x, y, angle, age: 0, life: LIFE[type], parts, wx: 0, wy: 0, dark: false, scale: 1, ...extra });
    if (effects.length > MAX_EFFECTS) effects.shift();
  }

  /** Smoke puffs thrown out around `angle`; they slow down quickly, then ride the wind. */
  function puffs(count, angle, speed, size) {
    const list = [];
    for (let index = 0; index < count; index += 1) {
      const heading = angle + spread(0.5);
      const pace = speed * (0.5 + random() * 0.7);
      list.push({ vx: Math.cos(heading) * pace, vy: Math.sin(heading) * pace, r0: size * (0.3 + random() * 0.2), r1: size * (0.8 + random() * 0.6), delay: random() * 0.12 });
    }
    return list;
  }

  function smoke(x, y, angle, parts, wind, extra) {
    const drift = 6 + 14 * wind.strength;
    add('smoke', x, y, angle, parts, { wx: Math.cos(wind.angle) * drift, wy: Math.sin(wind.angle) * drift, ...extra });
  }

  /** A gun going off: flash and smoke ahead of the muzzle, and the firing ship's hull kicked back. */
  function muzzle(world, ball) {
    const angle = Math.atan2(ball.toY - ball.fromY, ball.toX - ball.fromX);
    const x = ball.fromX + Math.cos(angle) * MUZZLE_REACH;
    const y = ball.fromY + Math.sin(angle) * MUZZLE_REACH;
    const age = ball.progress * ball.duration; // a staged ball already in flight shows the same moment
    add('flash', x, y, angle, [], { age });
    smoke(x, y, angle, puffs(6, angle, 80, 30), world.wind, { age });
    let nearest = FIRER_REACH;
    let firer = null;
    for (const ship of world.ships) {
      const gap = Math.hypot(ship.x - ball.fromX, ship.y - ball.fromY);
      if (gap < nearest) {
        nearest = gap;
        firer = ship;
      }
    }
    if (firer) recoils.set(firer, Math.max(0, RECOIL_SECONDS - age));
  }

  /** A ball striking a hull: splinters and sparks fly, and a dark puff hangs there. */
  function hullHit(world, x, y) {
    const parts = [];
    for (let index = 0; index < 14; index += 1) {
      const heading = random() * Math.PI * 2;
      const spark = index >= 8;
      const pace = spark ? 130 + random() * 110 : 60 + random() * 100;
      parts.push({ vx: Math.cos(heading) * pace, vy: Math.sin(heading) * pace * 0.7, vz: spark ? 40 + random() * 60 : 70 + random() * 110, size: 4 + random() * 5, rot: random() * 6.3, spin: spread(14), spark });
    }
    add('debris', x, y, 0, parts);
    smoke(x, y, 0, puffs(3, -Math.PI / 2, 24, 22), world.wind, { dark: true });
  }

  /** A ball falling short or wide: a tall column of white water. */
  function waterColumn(landing) {
    const parts = [];
    for (let index = 0; index < 10; index += 1) parts.push({ vx: spread(46), vz: 90 + random() * 110, r: 2 + random() * 2.5 });
    add('column', landing.x, landing.y, 0, parts);
  }

  /** A ship going down: it rolls over and fades, bubbles rise, planks float on. */
  function sinking(world, ship) {
    const scale = (ship.type ? COMBAT.enemyTypes[ship.type]?.size : 1) ?? 1;
    const parts = [];
    for (let index = 0; index < 8; index += 1) {
      parts.push({ bubble: false, ox: spread(26 * scale), oy: spread(18 * scale), vx: spread(9), vy: spread(9), len: 9 + random() * 10, rot: random() * 6.3, spin: spread(0.6) });
    }
    for (let index = 0; index < 10; index += 1) {
      parts.push({ bubble: true, ox: spread(24 * scale), oy: spread(14 * scale), delay: random() * 1.2, r: 3 + random() * 4 });
    }
    add('sink', ship.x, ship.y, ship.heading, parts, { ship, scale, side: random() < 0.5 ? -1 : 1, speed: ship.speed });
    hullHit(world, ship.x, ship.y);
    smoke(ship.x, ship.y, 0, puffs(5, -Math.PI / 2, 30, 38 * scale), world.wind, { dark: true });
  }

  return {
    floaters,
    effects,

    note(world, events) {
      for (const ball of world.balls) {
        if (seenBalls.has(ball)) continue;
        seenBalls.add(ball);
        muzzle(world, ball);
      }
      if (events & EVENT_PLAYER_FIRED) zoom = FIRE_ZOOM.seconds;
      // One number per ship per step, however many balls of a broadside struck it.
      const damage = new Map();
      for (const landing of world.landings) {
        if (!landing.hit) {
          waterColumn(landing);
          continue;
        }
        if (!landing.ship) continue;
        flashes.set(landing.ship, FLASH_SECONDS);
        if (landing.ship !== world.player && landing.owner === 'player') freeze(HITSTOP.hit);
        hullHit(world, landing.x, landing.y);
        damage.set(landing.ship, (damage.get(landing.ship) ?? 0) + landing.damage);
      }
      for (const [ship, total] of damage) {
        const hurt = ship === world.player;
        float(`-${Math.round(total)}`, ship.x, ship.y - 34, hurt ? PALETTE.warn : PALETTE.parchmentLight, hurt ? 26 : 22);
      }
      if (events & EVENT_SHIP_SUNK) {
        for (const ship of world.sunkShips) {
          sinking(world, ship);
          if (ship.lastHitBy === 'player') freeze(HITSTOP.sink);
        }
      }
      if (events & EVENT_SUNK) smoke(world.player.x, world.player.y, 0, puffs(5, -Math.PI / 2, 30, 40), world.wind, { dark: true });
      if (events & (EVENT_PLAYER_HIT | EVENT_HIT_ISLAND)) shake = HURT_SHAKE.seconds;
      if (events & EVENT_LOOT && world.lastLoot) {
        // The prize is the last ship the player sank this step (world.sunkShips is still valid now).
        const prize = world.sunkShips.filter((ship) => ship.lastHitBy === 'player').pop() ?? world.player;
        float(`+${world.lastLoot.gold}g`, prize.x, prize.y - 20, PALETTE.gold, 28);
      }
    },

    trade(gold) {
      if (!gold) return;
      float(`${gold > 0 ? '+' : '-'}${Math.abs(gold)}g`, TRADE_SPOT.x, TRADE_SPOT.y, gold > 0 ? PALETTE.good : PALETTE.warn, 26, true);
    },

    update(dt) {
      clock += dt;
      shake = Math.max(0, shake - dt);
      hold = Math.max(0, hold - dt);
      holdCooldown = Math.max(0, holdCooldown - dt);
      zoom = Math.max(0, zoom - dt);
      for (const table of [flashes, recoils]) {
        for (const [ship, left] of table) {
          if (left - dt <= 0) table.delete(ship);
          else table.set(ship, left - dt);
        }
      }
      for (let index = effects.length - 1; index >= 0; index -= 1) {
        effects[index].age += dt;
        if (effects[index].age >= effects[index].life) effects.splice(index, 1);
      }
      for (let index = floaters.length - 1; index >= 0; index -= 1) {
        floaters[index].age += dt;
        if (floaters[index].age >= floaters[index].life) floaters.splice(index, 1);
      }
    },

    reset() {
      flashes.clear();
      recoils.clear();
      floaters.length = 0;
      effects.length = 0;
      seenBalls = new WeakSet();
      random = createRandom(FX_SEED);
      shake = 0;
      hold = 0;
      holdCooldown = 0;
      zoom = 0;
    },

    flashOf(ship) {
      return ((flashes.get(ship) ?? 0) / FLASH_SECONDS) * FLASH_STRENGTH;
    },

    recoilOf(ship) {
      return (recoils.get(ship) ?? 0) / RECOIL_SECONDS;
    },

    holdsWorld() {
      return hold > 0;
    },

    zoomScale() {
      const left = zoom / FIRE_ZOOM.seconds;
      return 1 + FIRE_ZOOM.amount * left * left; // quick kick, eased out
    },

    shakeOffset() {
      const amount = HURT_SHAKE.px * (shake / HURT_SHAKE.seconds);
      return { x: Math.sin(clock * HURT_SHAKE.rateX) * amount, y: Math.cos(clock * HURT_SHAKE.rateY) * amount };
    },
  };
}
