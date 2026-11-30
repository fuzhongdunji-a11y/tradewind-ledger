// Shared geometry helpers: clamping a value and measuring a distance. Imports nothing.

/** Held within low..high. */
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Distance between two points. */
export const distance = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
