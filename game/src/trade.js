// Port trade: what each port charges and pays, buying and selling goods, and the shipwright's
// services (repairs, crew, guns). A port's price for a good is its table price (TRADE.priceByPort)
// times three moving parts: a slow drift, a timed market event (shortage or glut, see MARKET), and the
// player's own trading (each unit sold lowers the price, each unit bought raises it, and the change
// fades back at TRADE.recoverPerSecond). Drift and events are worked out from the seed and world.time
// when asked, so one seed always gives the same market and nothing here has to run each step.
// world.market holds only the player's price pushes. Numbers and text only: no drawing.
//
// Goods are traded by the unit; a unit weighs the good's `weight` tons (the hold map counts tons).
import { MARKET, PLAYER, PORTS, TRADE } from './config.js';
import { holdSpace } from './world.js';
import { createRandom } from './random.js';

const TAU = Math.PI * 2;
/** The player's own trading never moves a price further than this share. */
const MAX_SWING = 0.5;

const idOf = (thing) => (typeof thing === 'string' ? thing : thing.id);
const goodById = (good) => TRADE.goods.find((entry) => entry.id === idOf(good));
const clampSwing = (offset) => Math.min(MAX_SWING, Math.max(-MAX_SWING, offset));
const between = (random, range) => range.low + random() * (range.high - range.low);

/** A seeded generator for one thing in the market (a drift wave, an event slot): the same seed and keys always give the same numbers. */
function marketRandom(world, ...keys) {
  let mixed = world.seed | 0;
  for (const key of keys) mixed = Math.imul(mixed ^ key, 0x45d9f3b) + 0x9e3779b9;
  const random = createRandom(mixed);
  random();
  return random;
}

// --- drift and events (all derived from seed and time) ---

const driftPhases = new WeakMap();
const slotEvents = new WeakMap();

/** The slow drift multiplier for a port's good: two waves with seeded phases, bounded by MARKET.driftLow..driftHigh. */
function driftAt(world, portId, goodId) {
  let phases = driftPhases.get(world);
  if (!phases) driftPhases.set(world, (phases = {}));
  const key = `${portId}.${goodId}`;
  if (!phases[key]) {
    const random = marketRandom(world, PORTS.findIndex((port) => port.id === portId), TRADE.goods.findIndex((good) => good.id === goodId), 7);
    phases[key] = [random() * TAU, random() * TAU];
  }
  const [slow, fast] = MARKET.driftPeriods;
  const wave = 0.6 * Math.sin((TAU * world.time) / slow + phases[key][0]) + 0.4 * Math.sin((TAU * world.time) / fast + phases[key][1]);
  return (MARKET.driftLow + MARKET.driftHigh) / 2 + ((MARKET.driftHigh - MARKET.driftLow) / 2) * wave;
}

/** The event that may start in a slot (always one in the first), or null: { port, good, kind, mult, start, end }. */
function eventOfSlot(world, slot) {
  let cache = slotEvents.get(world);
  if (!cache) slotEvents.set(world, (cache = new Map()));
  if (cache.has(slot)) return cache.get(slot);
  const random = marketRandom(world, slot, 13);
  const chance = random();
  const port = PORTS[Math.floor(random() * PORTS.length)];
  const good = TRADE.goods[Math.floor(random() * TRADE.goods.length)];
  const shortage = random() < MARKET.shortageChance;
  const mult = between(random, shortage ? MARKET.shortage : MARKET.glut);
  const start = slot * MARKET.slotSeconds + random() * MARKET.startJitter;
  const end = start + MARKET.durationMin + random() * (MARKET.durationMax - MARKET.durationMin);
  const event = slot === 0 || chance < MARKET.eventChance ? { port: port.id, good: good.id, kind: shortage ? 'shortage' : 'glut', mult, start, end } : null;
  cache.set(slot, event);
  return event;
}

/** The market events in force now (at most two at once), each with `strength` 0..1 (eased in and out) and `left` seconds. */
export function marketEvents(world) {
  const current = Math.floor(world.time / MARKET.slotSeconds);
  const active = [];
  for (const slot of [current - 1, current]) {
    const event = slot < 0 ? null : eventOfSlot(world, slot);
    if (!event || world.time < event.start || world.time >= event.end) continue;
    const strength = Math.min(1, Math.min(world.time - event.start, event.end - world.time) / MARKET.rampSeconds);
    active.push({ ...event, strength, left: event.end - world.time });
  }
  return active;
}

/** The share the active events scale a port's good by (1 = none). */
function eventFactor(world, portId, goodId) {
  let factor = 1;
  for (const event of marketEvents(world)) if (event.port === portId && event.good === goodId) factor *= 1 + (event.mult - 1) * event.strength;
  return factor;
}

/** The port's news for its trading screen: its own events first, then one rumour of an event elsewhere. [{ text, kind: 'shortage'|'glut', here }] */
export function portNews(world, portId) {
  const news = [];
  const events = marketEvents(world).filter((event) => event.strength > 0);
  for (const event of events.filter((entry) => entry.port === portId)) {
    const name = goodById(event.good).name;
    const seconds = Math.ceil(event.left);
    news.push({ kind: event.kind, here: true, text: event.kind === 'shortage' ? `${name} shortage: prices soar! (${seconds}s)` : `${name} glut: prices crash! (${seconds}s)` });
  }
  const far = events.find((event) => event.port !== portId);
  if (far) {
    const port = PORTS.find((entry) => entry.id === far.port);
    news.push({ kind: far.kind, here: false, text: `Rumour: ${goodById(far.good).name} ${far.kind === 'shortage' ? 'is dear' : 'is cheap'} at ${port.name}` });
  }
  return news;
}

// --- the player's own price pushes ---

/** The port's price change from the player's trading right now, as a share of the price (0 = unmoved). */
function currentOffset(world, portId, goodId) {
  const entry = world.market[portId]?.[goodId];
  if (!entry) return 0;
  const faded = TRADE.recoverPerSecond * (world.time - entry.at);
  return entry.offset > 0 ? Math.max(0, entry.offset - faded) : Math.min(0, entry.offset + faded);
}

function pushOffset(world, portId, goodId, change) {
  const offset = clampSwing(currentOffset(world, portId, goodId) + change);
  world.market[portId] ??= {};
  world.market[portId][goodId] = { offset, at: world.time };
}

/** What the port asks for one unit of the good (the price you pay to buy). Accepts ids or entries. */
export function priceAt(world, port, good) {
  const entry = goodById(good);
  const portId = idOf(port);
  const tablePrice = entry.basePrice * TRADE.priceByPort[portId][entry.id];
  const moving = driftAt(world, portId, entry.id) * eventFactor(world, portId, entry.id) * (1 + currentOffset(world, portId, entry.id));
  return Math.max(1, Math.round(tablePrice * Math.min(MARKET.ceiling, Math.max(MARKET.floor, moving))));
}

/** What the port pays for one unit of the good. */
export function sellPriceAt(world, port, good) {
  return Math.max(1, Math.round(priceAt(world, port, good) * TRADE.sellMargin));
}

/** One row per good for a port's trading screen: prices, the unit weight, how much you hold, and `trend` (+1 shortage, -1 glut, 0 none) from a live event here. */
export function portPrices(world, port) {
  const portId = idOf(port);
  const events = marketEvents(world).filter((event) => event.port === portId && event.strength > 0);
  return TRADE.goods.map((good) => {
    const event = events.find((entry) => entry.good === good.id);
    return {
      id: good.id,
      name: good.name,
      weight: good.weight,
      buy: priceAt(world, portId, good),
      sell: sellPriceAt(world, portId, good),
      held: Math.floor((world.player.cargo[good.id] ?? 0) / good.weight),
      trend: event ? (event.kind === 'shortage' ? 1 : -1) : 0,
    };
  });
}

function notDocked(world, portId) {
  return world.player.dockedAt !== portId;
}

/**
 * Buys up to `units` of a good at `port`, as many as the hold and the purse allow (each unit costs a
 * little more than the last). Returns { ok, reason?, units, tons, gold }; gold is what was spent.
 */
export function buy(world, port, good, units) {
  const player = world.player;
  const entry = goodById(good);
  const portId = idOf(port);
  if (!entry || notDocked(world, portId)) return { ok: false, reason: 'not docked here', units: 0, tons: 0, gold: 0 };

  let bought = 0;
  let spent = 0;
  let limit = null;
  for (let count = 0; count < Math.floor(units); count += 1) {
    const price = priceAt(world, portId, entry);
    if (holdSpace(player) < entry.weight) {
      limit = 'hold full';
      break;
    }
    if (player.gold < price) {
      limit = 'not enough gold';
      break;
    }
    player.gold -= price;
    player.cargo[entry.id] = (player.cargo[entry.id] ?? 0) + entry.weight;
    pushOffset(world, portId, entry.id, TRADE.buyImpact);
    bought += 1;
    spent += price;
  }
  const result = { ok: bought > 0, units: bought, tons: bought * entry.weight, gold: spent };
  if (limit) result.reason = limit;
  return result;
}

/** Sells up to `units` of a good (Infinity sells it all) at `port`. Returns { ok, reason?, units, tons, gold }; gold is what was earned. */
export function sell(world, port, good, units) {
  const player = world.player;
  const entry = goodById(good);
  const portId = idOf(port);
  if (!entry || notDocked(world, portId)) return { ok: false, reason: 'not docked here', units: 0, tons: 0, gold: 0 };

  const owned = Math.floor((player.cargo[entry.id] ?? 0) / entry.weight);
  const count = Math.min(Math.floor(units), owned);
  let earned = 0;
  for (let sold = 0; sold < count; sold += 1) {
    earned += sellPriceAt(world, portId, entry);
    pushOffset(world, portId, entry.id, -TRADE.sellImpact);
  }
  if (count > 0) {
    player.gold += earned;
    player.cargo[entry.id] -= count * entry.weight;
    if (player.cargo[entry.id] <= 0) delete player.cargo[entry.id];
  }
  return count > 0 ? { ok: true, units: count, tons: count * entry.weight, gold: earned } : { ok: false, reason: 'nothing to sell', units: 0, tons: 0, gold: 0 };
}

/** Repairs hull at PLAYER.repairPerGold points of hull per gold, as far as the purse allows. Returns { ok, reason?, hull, gold }. */
export function repair(world) {
  const player = world.player;
  if (!player.dockedAt) return { ok: false, reason: 'not docked', hull: 0, gold: 0 };
  const missing = player.maxHull - player.hull;
  if (missing <= 0) return { ok: false, reason: 'hull is sound', hull: 0, gold: 0 };
  const restored = Math.min(missing, player.gold * PLAYER.repairPerGold);
  if (restored <= 0) return { ok: false, reason: 'not enough gold', hull: 0, gold: 0 };
  const cost = Math.ceil(restored / PLAYER.repairPerGold);
  player.gold -= cost;
  player.hull += restored;
  return { ok: true, hull: restored, gold: cost };
}

/** Hires up to `count` sailors at PLAYER.crewCost each, up to PLAYER.maxCrew. Returns { ok, reason?, crew, gold }. */
export function hireCrew(world, count = 1) {
  const player = world.player;
  if (!player.dockedAt) return { ok: false, reason: 'not docked', crew: 0, gold: 0 };
  const room = PLAYER.maxCrew - player.crew;
  const hired = Math.min(Math.floor(count), room, Math.floor(player.gold / PLAYER.crewCost));
  if (hired <= 0) return { ok: false, reason: room <= 0 ? 'crew is full' : 'not enough gold', crew: 0, gold: 0 };
  player.crew += hired;
  player.gold -= hired * PLAYER.crewCost;
  return { ok: true, crew: hired, gold: hired * PLAYER.crewCost };
}

/** Buys one more gun at PLAYER.gunCost; guns take room from the hold. Returns { ok, reason?, guns, gold }. */
export function buyGun(world) {
  const player = world.player;
  if (!player.dockedAt) return { ok: false, reason: 'not docked', guns: 0, gold: 0 };
  if (player.guns >= PLAYER.maxGuns) return { ok: false, reason: 'no room for more guns', guns: 0, gold: 0 };
  if (player.gold < PLAYER.gunCost) return { ok: false, reason: 'not enough gold', guns: 0, gold: 0 };
  if (holdSpace(player) < PLAYER.gunWeight) return { ok: false, reason: 'hold too full', guns: 0, gold: 0 };
  player.gold -= PLAYER.gunCost;
  player.guns += 1;
  return { ok: true, guns: 1, gold: PLAYER.gunCost };
}
