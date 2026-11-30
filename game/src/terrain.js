// The chart's solid and slow features as the simulation sees them: which shoal lies under a point,
// whether water is clear of land, pushing a ship out of an island, and keeping it inside the chart's
// margin. Pure geometry over config.js's chart; it holds no state and knows nothing of ships' orders
// or the wind (world.js calls these while stepping).
import { CHART, ISLANDS, SHOALS, TREASURE_ISLAND } from './config.js';

/** Land is every island plus the treasure island. */
export const LAND = [...ISLANDS, TREASURE_ISLAND];

/** Shared geometry helpers: a value held within low..high, and the distance between two points. */
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const distance = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

/** The shoal under a point, or null. */
export function shoalAt(x, y) {
  for (const shoal of SHOALS) if (distance(x, y, shoal.x, shoal.y) < shoal.r) return shoal;
  return null;
}

export function isClearWater(x, y, margin) {
  for (const land of LAND) if (distance(x, y, land.x, land.y) < land.r + margin) return false;
  return true;
}

/** Pushes a ship out of any land it overlaps; returns the land touched, or null. */
export function pushOutOfLand(ship, radius) {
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
export function clampToChart(ship) {
  const x = clamp(ship.x, CHART.edgeMargin, CHART.width - CHART.edgeMargin);
  const y = clamp(ship.y, CHART.edgeMargin, CHART.height - CHART.edgeMargin);
  const clamped = x !== ship.x || y !== ship.y;
  ship.x = x;
  ship.y = y;
  return clamped;
}
