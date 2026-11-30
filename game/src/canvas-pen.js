// The drawing primitives every renderer module shares: text, outlined labels, discs, bars, boxes and
// the dimming veil, all bound to one 2D context. Knows nothing about the game, only about paint.
import { FONT, PALETTE, VIEW } from './config.js';

export const TAU = Math.PI * 2;
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function createPen(ctx) {
  const fonts = new Map();

  function setFont(size, bold) {
    const key = size * 2 + (bold ? 1 : 0);
    if (!fonts.has(key)) fonts.set(key, `${bold ? 'bold ' : ''}${size}px ${FONT}`);
    ctx.font = fonts.get(key);
  }

  /** Draws text; `maxWidth` (optional) squeezes it to fit rather than letting it run off. */
  function text(value, x, y, size, color, align = 'left', bold = false, maxWidth = undefined) {
    setFont(size, bold);
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, maxWidth);
  }

  /** Text with an ink outline, for labels over the sea. */
  function label(value, x, y, size, color = PALETTE.parchmentLight, bold = true) {
    setFont(size, bold);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 5;
    ctx.strokeStyle = PALETTE.ink;
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function wrap(value, width, size) {
    setFont(size, false);
    const lines = [];
    let line = '';
    for (const word of value.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  function disc(x, y, radius, fill) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function bar(x, y, width, height, share, color) {
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = color;
    ctx.fillRect(x + 2, y + 2, Math.max(0, (width - 4) * clamp(share, 0, 1)), height - 4);
  }

  function box(x, y, width, height) {
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(x, y, width, height);
    ctx.lineWidth = 4;
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.strokeRect(x, y, width, height);
  }

  function dim(alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.globalAlpha = 1;
  }

  return { ctx, setFont, text, label, wrap, disc, bar, box, dim };
}
