// Drawing only: the world's state and a small `ui` object in, pixels out. The 1280x720 playfield is
// scaled to fit the window and centred (margin = backdrop colour). The sea view fills the left
// VIEW.width, following the player's ship over the chart; the crew/cargo ledger fills the PANEL on
// the right and is always drawn. Overlays (title, port market, pause, score) sit on the sea view.
// This file owns the canvas, the camera and the draw order; the drawing itself lives in canvas-pen.js
// (primitives), chart-view.js (sea and land), ship-view.js (ships, cannon fire), hud-view.js (ledger,
// minimap, floaters) and scene-view.js (title, port, pause, score screens).
//
// Entry: createRenderer(canvas) -> { draw(world, ui) }, ui = {
//   screen:    'title' | 'sail' | 'port' | 'pause' | 'over'
//   menuIndex: selected row in the port menu (0..goods-1 = goods, then repair, hire crew, buy gun)
//   message:   one line of news for the ledger (optional; falls back to world.lastLoot)
//   over:      { result: 'victory'|'sunk', via: 'chest'|'gold'|null, rows: [[label, text], ...],
//                score, best, newBest }   (only read on 'over')
//   best:      best score so far (title screen)
// }
import { CAMERA, CHART, COMBAT, FIELD, PALETTE, VIEW } from './config.js';
import { createPen } from './canvas-pen.js';
import { clamp } from './geom.js';
import { createChartView } from './chart-view.js';
import { createShipView } from './ship-view.js';
import { createHudView } from './hud-view.js';
import { createSceneView } from './scene-view.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_SAIL = 'sail';
export const SCREEN_PORT = 'port';
export const SCREEN_PAUSE = 'pause';
export const SCREEN_OVER = 'over';

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const screen = { scale: 1, x: 0, y: 0 };
  const pen = createPen(ctx);
  const chart = createChartView(pen);
  const ships = createShipView(pen);
  const hud = createHudView(pen);
  const scenes = createSceneView(pen);

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    screen.scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
    screen.x = (canvas.width - FIELD.width * screen.scale) / 2;
    screen.y = (canvas.height - FIELD.height * screen.scale) / 2;
  }

  function camera(world, fx) {
    const player = world.player;
    let x = player.x + Math.cos(player.heading) * CAMERA.lookAhead - VIEW.width / 2;
    let y = player.y + Math.sin(player.heading) * CAMERA.lookAhead - VIEW.height / 2;
    x = clamp(x, 0, CHART.width - VIEW.width);
    y = clamp(y, 0, CHART.height - VIEW.height);
    if (world.shake > 0) {
      const amount = COMBAT.recoilKick * 0.6 * (world.shake / COMBAT.shakeSeconds);
      x += Math.sin(world.time * 83) * amount;
      y += Math.cos(world.time * 71) * amount;
    }
    if (fx) {
      // The hurt kick (feedback.js); a staged shot's fx is idle, so staged scenes never shake.
      const kick = fx.shakeOffset();
      x += kick.x;
      y += kick.y;
    }
    return { x, y };
  }

  // The firing pulse scales the view about its centre. Everything tied to the world uses this one
  // transform so it moves with the sea; at pulse 1 (idle, staged shots) nothing is applied at all.
  function applyPulse(pulse) {
    if (pulse !== 1) ctx.transform(pulse, 0, 0, pulse, (VIEW.width * (1 - pulse)) / 2, (VIEW.height * (1 - pulse)) / 2);
  }

  function inPulse(pulse, drawIt) {
    if (pulse === 1) return drawIt();
    ctx.save();
    applyPulse(pulse);
    drawIt();
    ctx.restore();
  }

  function draw(world, ui, fx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(screen.scale, 0, 0, screen.scale, screen.x, screen.y);

    const cam = camera(world, fx);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEW.width, VIEW.height);
    ctx.clip();
    ctx.save();
    const pulse = fx ? fx.zoomScale() : 1; // firing pulse (feedback.js); exactly 1 when idle
    applyPulse(pulse);
    chart.drawSea(cam, world);
    chart.drawShoals(cam);
    chart.drawLand(cam, world);
    chart.drawPorts(cam, world);
    ships.drawShips(world, fx);
    ships.drawCannonFire(world);
    if (fx) ships.drawBlasts(fx);
    ctx.restore();
    inPulse(pulse, () => chart.drawWindStreaks(world)); // streaks sit on the sea, so they scale with it
    if (!ui.bare) {
      chart.drawRose(87, VIEW.height - 200, 46); // over the minimap, clear of Tern Rock
      hud.drawMinimap(world, cam);
    }

    if (ui.screen === SCREEN_TITLE) scenes.drawTitle(world, ui);
    else if (ui.screen === SCREEN_PORT) scenes.drawPort(world, ui);
    else if (ui.screen === SCREEN_PAUSE) scenes.drawPause();
    else if (ui.screen === SCREEN_OVER && ui.over) scenes.drawOver(ui);
    if (fx) hud.drawFloaters(fx, cam, (drawIt) => inPulse(pulse, drawIt));
    ctx.restore();

    // The ledger sits at the right edge: VIEW.width .. FIELD.width, full height.
    ctx.save();
    ctx.translate(VIEW.width, 0);
    hud.drawPanel(world, ui);
    ctx.restore();
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
