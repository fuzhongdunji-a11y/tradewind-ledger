// Visual feedback that is not part of the simulation: a white flash on a ship that was just hit,
// a small camera kick when the player is hurt, and numbers that float up and fade (damage, loot,
// trade gold). It only reads what the game already reports (the event bits and the landings combat.js
// resolved) and keeps its own short-lived state; nothing here changes the world, and nothing runs in
// ?shot= mode, so staged screenshots stay exactly as before. render.js draws what this holds.
//
//   const fx = createFeedback();
//   fx.note(world, events)       after each sea step: reads the event bits and world.landings
//   fx.trade(gold)               a market deal: +gold earned, -gold spent (floats in the view's right strip)
//   fx.update(dt)                once per frame (not while paused)
//   fx.reset()                   a new voyage or the title
//   fx.flashOf(ship) -> 0..1     white overlay strength on a ship's hull
//   fx.shakeOffset() -> {x, y}   px to add to the camera
//   fx.floaters                  [{ text, x, y, screen, size, color, age, life }]; world px, or view px if `screen`
// The firing shake already exists (world.shake, set by combat.js and applied in render.js's camera).
import { PALETTE, VIEW } from './config.js';
import { EVENT_LOOT, EVENT_PLAYER_HIT } from './combat.js';
import { EVENT_HIT_ISLAND } from './world.js';

const FLASH_SECONDS = 0.14;
const FLASH_STRENGTH = 0.75;
/** Camera kick when the player is hurt: px at the start, fading over `seconds`. Gentle on purpose. */
const HURT_SHAKE = { px: 4, seconds: 0.2, rateX: 83, rateY: 71 };
const FLOATER_SECONDS = 1.1;
/** How far (px) a number climbs over its life; render.js eases it. */
export const FLOATER_RISE = 46;
/** A new number is shifted along these x offsets (px) so ones born together do not stack. */
const LANES = [0, -26, 26];
const MAX_FLOATERS = 24;
/** Where trade gold floats (view px): the dimmed strip right of the market box. */
const TRADE_SPOT = { x: VIEW.width - 80, y: 330 };

export function createFeedback() {
  const flashes = new Map();
  const floaters = [];
  let shake = 0;
  let clock = 0;
  let lane = 0;

  function float(text, x, y, color, size, screen = false) {
    floaters.push({ text, x: x + LANES[lane % LANES.length], y, screen, size, color, age: 0, life: FLOATER_SECONDS });
    lane += 1;
    if (floaters.length > MAX_FLOATERS) floaters.shift();
  }

  return {
    floaters,

    note(world, events) {
      // One number per ship per step, however many balls of a broadside struck it.
      const damage = new Map();
      for (const landing of world.landings) {
        if (!landing.hit || !landing.ship) continue;
        flashes.set(landing.ship, FLASH_SECONDS);
        damage.set(landing.ship, (damage.get(landing.ship) ?? 0) + landing.damage);
      }
      for (const [ship, total] of damage) {
        const hurt = ship === world.player;
        float(`-${Math.round(total)}`, ship.x, ship.y - 34, hurt ? PALETTE.warn : PALETTE.parchmentLight, hurt ? 26 : 22);
      }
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
      for (const [ship, left] of flashes) {
        if (left - dt <= 0) flashes.delete(ship);
        else flashes.set(ship, left - dt);
      }
      for (let index = floaters.length - 1; index >= 0; index -= 1) {
        floaters[index].age += dt;
        if (floaters[index].age >= floaters[index].life) floaters.splice(index, 1);
      }
    },

    reset() {
      flashes.clear();
      floaters.length = 0;
      shake = 0;
    },

    flashOf(ship) {
      return ((flashes.get(ship) ?? 0) / FLASH_SECONDS) * FLASH_STRENGTH;
    },

    shakeOffset() {
      const amount = HURT_SHAKE.px * (shake / HURT_SHAKE.seconds);
      return { x: Math.sin(clock * HURT_SHAKE.rateX) * amount, y: Math.cos(clock * HURT_SHAKE.rateY) * amount };
    },
  };
}
