// Port trade: what each port charges and pays, buying and selling goods, and the shipwright's
// services (repairs, crew, guns). Prices start from TRADE.priceByPort and move only through the
// player's own trading: each unit sold lowers that port's price for the good, each unit bought raises
// it, and the change fades back at TRADE.recoverPerSecond. State lives in world.market and is
// worked out from world.time when asked, so the same play gives the same prices and nothing here
// has to run each step. Numbers and text only: no drawing.
//
// Goods are traded by the unit; a unit weighs the good's `weight` tons (the hold map counts tons).
import { PLAYER, TRADE } from './config.js';
import { holdSpace } from './world.js';

/** A port's price for a good never swings further than this share from its table price. */
const MAX_SWING = 0.5;

const idOf = (thing) => (typeof thing === 'string' ? thing : thing.id);
const goodById = (good) => TRADE.goods.find((entry) => entry.id === idOf(good));

/** The port's price change for a good right now, as a share of the table price (0 = unmoved). */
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

const clampSwing = (offset) => Math.min(MAX_SWING, Math.max(-MAX_SWING, offset));

/** What the port asks for one unit of the good (the price you pay to buy). Accepts ids or entries. */
export function priceAt(world, port, good) {
  const entry = goodById(good);
  const portId = idOf(port);
  const tablePrice = entry.basePrice * TRADE.priceByPort[portId][entry.id];
  return Math.max(1, Math.round(tablePrice * (1 + currentOffset(world, portId, entry.id))));
}

/** What the port pays for one unit of the good. */
export function sellPriceAt(world, port, good) {
  return Math.max(1, Math.round(priceAt(world, port, good) * TRADE.sellMargin));
}

/** One row per good for a port's trading screen: prices, the unit weight and how much you hold. */
export function portPrices(world, port) {
  return TRADE.goods.map((good) => ({
    id: good.id,
    name: good.name,
    weight: good.weight,
    buy: priceAt(world, port, good),
    sell: sellPriceAt(world, port, good),
    held: Math.floor((world.player.cargo[good.id] ?? 0) / good.weight),
  }));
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
