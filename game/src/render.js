// Drawing only: the world's state and a small `ui` object in, pixels out. The 1280x720 playfield is
// scaled to fit the window and centred (margin = backdrop colour). The sea view fills the left
// VIEW.width, following the player's ship over the chart; the crew/cargo ledger fills the PANEL on
// the right and is always drawn. Overlays (title, port market, pause, score) sit on the sea view.
//
// Entry: createRenderer(canvas) -> { draw(world, ui) }, ui = {
//   screen:    'title' | 'sail' | 'port' | 'pause' | 'over'
//   menuIndex: selected row in the port menu (0..goods-1 = goods, then repair, hire crew, buy gun)
//   message:   one line of news for the ledger (optional; falls back to world.lastLoot)
//   over:      { result: 'victory'|'sunk', via: 'chest'|'gold'|null, rows: [[label, text], ...],
//                score, best, newBest }   (only read on 'over')
//   best:      best score so far (title screen)
// }
import { CAMERA, CARGO, CHART, COMBAT, FIELD, FONT, GOAL, ISLANDS, PALETTE, PANEL, PLAYER, PORTS, SAILING, SHOALS, TRADE, TREASURE_ISLAND, VIEW } from './config.js';
import { cargoTons, holdSpace } from './world.js';
import { portNews, portPrices } from './trade.js';
import { FLOATER_RISE } from './feedback.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_SAIL = 'sail';
export const SCREEN_PORT = 'port';
export const SCREEN_PAUSE = 'pause';
export const SCREEN_OVER = 'over';

const TAU = Math.PI * 2;
const SHIP_NAME = 'The Tradewind';
const ISLAND_NAMES = ['Bonehead Isle', 'Tern Rock', 'Mist Key', 'Anvil Isle', 'Skull Cay', 'Kraken Isle', 'Lonely Cay'];
const WIND_FROM = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
const SHIP_SCALE = 1.7;
/** Clear space kept at each side of the sea view by centred title and overlay text. */
const TITLE_MARGIN = 50;
const WAVE_CELL = 110;
const STREAKS = 16;
const MINIMAP = { width: 150, margin: 12 };
const PORT_ROWS = ['Repair hull', 'Hire sailor', 'Buy cannon'];
const PORT_HINT = 'Up/Down choose   Left sell / Right buy   Enter use   Esc leave';
const CONTROLS = 'Left/Right rudder    Up/Down trim sail    Space fire    P pause';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const lerp = (from, to, amount) => from + (to - from) * amount;
const goodName = (id) => TRADE.goods.find((good) => good.id === id)?.name ?? id;

/** A repeatable pseudo-random number in 0..1 for a pair of integers (for chart decoration only). */
function hash(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const screen = { scale: 1, x: 0, y: 0 };
  const fonts = new Map();

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    screen.scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
    screen.x = (canvas.width - FIELD.width * screen.scale) / 2;
    screen.y = (canvas.height - FIELD.height * screen.scale) / 2;
  }

  // --- small helpers ---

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

  /** A wobbly island outline centred on (x, y) with mean radius r. */
  function blobPath(x, y, r) {
    const seed = x * 0.013 + y * 0.007;
    ctx.beginPath();
    for (let step = 0; step <= 24; step += 1) {
      const angle = (step / 24) * TAU;
      const radius = r * (1 + 0.12 * Math.sin(angle * 3 + seed) + 0.07 * Math.sin(angle * 5 + seed * 2));
      const px = x + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius;
      if (step === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function palm(x, y, size) {
    ctx.strokeStyle = PALETTE.palm;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let leaf = 0; leaf < 6; leaf += 1) {
      const angle = leaf * (TAU / 6) + 0.3;
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * size, y + Math.sin(angle) * size);
    }
    ctx.stroke();
    disc(x, y, 3, PALETTE.ink);
  }

  function anchor(x, y, size, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y - size * 0.75, size * 0.2, 0, TAU);
    ctx.moveTo(x, y - size * 0.55);
    ctx.lineTo(x, y + size * 0.7);
    ctx.moveTo(x - size * 0.4, y - size * 0.3);
    ctx.lineTo(x + size * 0.4, y - size * 0.3);
    ctx.moveTo(x - size * 0.6, y + size * 0.1);
    ctx.arc(x, y + size * 0.1, size * 0.6, Math.PI, 0, true);
    ctx.stroke();
  }

  // --- the chart: sea, grid, land ---

  function drawSea(cam, world) {
    ctx.fillStyle = PALETTE.seaAbyss;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.translate(-cam.x, -cam.y);
    ctx.fillStyle = PALETTE.seaDeep;
    ctx.fillRect(0, 0, CHART.width, CHART.height);

    // Wave ticks: short arcs scattered on a fixed lattice.
    ctx.strokeStyle = PALETTE.grid;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const firstI = Math.floor(cam.x / WAVE_CELL);
    const firstJ = Math.floor(cam.y / WAVE_CELL);
    for (let i = firstI; i <= firstI + Math.ceil(VIEW.width / WAVE_CELL); i += 1) {
      for (let j = firstJ; j <= firstJ + Math.ceil(VIEW.height / WAVE_CELL); j += 1) {
        const wx = (i + hash(i, j)) * WAVE_CELL;
        const wy = (j + hash(j, i + 7)) * WAVE_CELL + Math.sin(world.time * 1.2 + i * 3 + j) * 2;
        ctx.moveTo(wx - 9, wy);
        ctx.quadraticCurveTo(wx, wy - 6, wx + 9, wy);
      }
    }
    ctx.stroke();

    // Chart grid and its border.
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let gx = Math.ceil(cam.x / CHART.gridSpacing) * CHART.gridSpacing; gx < cam.x + VIEW.width; gx += CHART.gridSpacing) {
      ctx.moveTo(gx, cam.y);
      ctx.lineTo(gx, cam.y + VIEW.height);
    }
    for (let gy = Math.ceil(cam.y / CHART.gridSpacing) * CHART.gridSpacing; gy < cam.y + VIEW.height; gy += CHART.gridSpacing) {
      ctx.moveTo(cam.x, gy);
      ctx.lineTo(cam.x + VIEW.width, gy);
    }
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.strokeStyle = PALETTE.parchment;
    ctx.strokeRect(0, 0, CHART.width, CHART.height);
  }

  function onScreen(cam, x, y, margin) {
    return x > cam.x - margin && x < cam.x + VIEW.width + margin && y > cam.y - margin && y < cam.y + VIEW.height + margin;
  }

  function drawShoals(cam) {
    for (const shoal of SHOALS) {
      if (!onScreen(cam, shoal.x, shoal.y, shoal.r)) continue;
      ctx.globalAlpha = 0.35;
      disc(shoal.x, shoal.y, shoal.r, PALETTE.seaShallow);
      ctx.globalAlpha = 1;
      ctx.fillStyle = PALETTE.shoal;
      for (let gx = -shoal.r; gx <= shoal.r; gx += 20) {
        for (let gy = -shoal.r; gy <= shoal.r; gy += 20) {
          const jx = gx + (hash(gx + shoal.x, gy) - 0.5) * 12;
          const jy = gy + (hash(gx, gy + shoal.y) - 0.5) * 12;
          if (Math.hypot(jx, jy) < shoal.r - 6) ctx.fillRect(shoal.x + jx, shoal.y + jy, 4, 4);
        }
      }
    }
  }

  function drawLand(cam, world) {
    ISLANDS.forEach((island, index) => {
      if (!onScreen(cam, island.x, island.y, island.r + 60)) return;
      drawIsland(island);
      palm(island.x - island.r * 0.2, island.y + island.r * 0.1, 12);
      label(ISLAND_NAMES[index % ISLAND_NAMES.length], island.x, island.y + island.r + 34, 20);
    });

    const isle = TREASURE_ISLAND;
    if (onScreen(cam, isle.x, isle.y, isle.r + 80)) {
      drawIsland(isle);
      palm(isle.x + 25, isle.y - 30, 16);
      palm(isle.x + 5, isle.y + 30, 14);
      palm(isle.x + 40, isle.y + 5, 12);
      label(isle.name, isle.x, isle.y + isle.r + 34, 22, PALETTE.gold);
      const spot = isle.digSpot;
      ctx.lineCap = 'round';
      if (world.chestTaken) disc(spot.x, spot.y, 6, PALETTE.ink);
      else {
        ctx.strokeStyle = PALETTE.flag;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(spot.x - 10, spot.y - 10);
        ctx.lineTo(spot.x + 10, spot.y + 10);
        ctx.moveTo(spot.x + 10, spot.y - 10);
        ctx.lineTo(spot.x - 10, spot.y + 10);
        ctx.stroke();
        if (world.digProgress > 0) {
          ctx.strokeStyle = PALETTE.gold;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(spot.x, spot.y, 24, -Math.PI / 2, -Math.PI / 2 + TAU * world.digProgress);
          ctx.stroke();
        }
      }
    }
  }

  function drawIsland(land) {
    ctx.globalAlpha = 0.45;
    disc(land.x, land.y, land.r + 16, PALETTE.seaShallow);
    ctx.globalAlpha = 1;
    blobPath(land.x, land.y, land.r);
    ctx.fillStyle = PALETTE.land;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = PALETTE.landEdge;
    ctx.stroke();
    blobPath(land.x, land.y, land.r * 0.6);
    ctx.fillStyle = PALETTE.parchmentLight;
    ctx.globalAlpha = 0.5;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawPorts(cam, world) {
    for (const port of PORTS) {
      if (!onScreen(cam, port.x, port.y, port.r + 120)) continue;
      const near = world.player.nearPort === port.id;
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = near ? PALETTE.gold : PALETTE.parchmentDark;
      ctx.beginPath();
      ctx.arc(port.x, port.y, port.r + TRADE.dockRange * 0.6, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      disc(port.x, port.y, port.r * 0.55, PALETTE.land);
      ctx.lineWidth = 4;
      ctx.strokeStyle = PALETTE.landEdge;
      ctx.stroke();
      anchor(port.x, port.y + 2, 22, PALETTE.ink);
      if (port.home) {
        ctx.fillStyle = PALETTE.flag;
        ctx.beginPath();
        ctx.moveTo(port.x + 4, port.y - 44);
        ctx.lineTo(port.x + 26, port.y - 36);
        ctx.lineTo(port.x + 4, port.y - 28);
        ctx.fill();
        ctx.strokeStyle = PALETTE.ink;
        ctx.beginPath();
        ctx.moveTo(port.x + 4, port.y - 28);
        ctx.lineTo(port.x + 4, port.y - 8);
        ctx.stroke();
      }
      label(port.name, port.x, port.y + port.r + 42, 24, near ? PALETTE.gold : PALETTE.parchmentLight);
    }
  }

  // --- ships ---

  /** A hull and one sail seen from above, at (x, y) pointing along `heading`. */
  function drawShip(x, y, heading, look) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading);
    ctx.scale(SHIP_SCALE * look.size, SHIP_SCALE * look.size * look.beam);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.moveTo(24, 0);
    ctx.quadraticCurveTo(14, -10, -6, -10);
    ctx.lineTo(-18, -6);
    ctx.quadraticCurveTo(-22, 0, -18, 6);
    ctx.lineTo(-6, 10);
    ctx.quadraticCurveTo(14, 10, 24, 0);
    ctx.fillStyle = PALETTE.hull;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
    if (look.flash > 0) {
      // Hit flash: a translucent white wash on the hull only, so the sail colours still tell the ships apart.
      ctx.globalAlpha = look.flash;
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Deck, a keel line and a small stern cabin so the hull reads as a hull at any size.
    ctx.beginPath();
    ctx.moveTo(19, 0);
    ctx.quadraticCurveTo(12, -6.5, -6, -6.5);
    ctx.lineTo(-15, -4);
    ctx.quadraticCurveTo(-18, 0, -15, 4);
    ctx.lineTo(-6, 6.5);
    ctx.quadraticCurveTo(12, 6.5, 19, 0);
    ctx.fillStyle = PALETTE.parchmentDark;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = PALETTE.hull;
    ctx.fillRect(-15, -3.5, 7, 7);
    ctx.strokeRect(-15, -3.5, 7, 7);

    // Sail: a big triangle from the mast, its foot swinging out along the boom to leeward and
    // its leech billowing with speed.
    // A two-masted ship (galleon) carries a big mainsail aft and a smaller foresail.
    const masts = look.sails === 2 ? [{ x: -3, share: 1 }, { x: 13, share: 0.6 }] : [{ x: 4, share: 1 }];
    const rel = look.windRel;
    const side = rel >= 0 ? 1 : -1;
    const swing = 0.4 + 0.9 * (1 - Math.abs(rel) / Math.PI);
    for (const mast of masts) {
      const mastX = mast.x;
      const scale = mast.share * look.sailScale;
      const length = (20 + 12 * look.trim) * scale;
      const endX = mastX - Math.cos(swing) * length;
      const endY = side * Math.sin(swing) * length;
      const billow = (3 + 7 * look.fullness) * scale;
      const headX = mastX + 17 * scale;
      const tackX = mastX - 12 * scale;
      ctx.beginPath();
      ctx.moveTo(headX, 0);
      ctx.quadraticCurveTo((headX + endX) / 2, endY / 2 + side * billow, endX, endY);
      ctx.lineTo(tackX, 0);
      ctx.closePath();
      ctx.fillStyle = look.sail;
      ctx.fill();
      if (look.stripe) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = look.stripe;
        for (let band = -40; band < 40; band += 10) ctx.fillRect(mastX + band, -40, 5, 80);
        ctx.restore();
      }
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = look.rim;
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.moveTo(headX, 0);
      ctx.lineTo(tackX, 0);
      ctx.stroke();
      disc(mastX, 0, 3, PALETTE.ink);
      if (look.flag && mast === masts[masts.length - 1]) {
        ctx.fillStyle = PALETTE.flag;
        ctx.beginPath();
        ctx.moveTo(headX, -1);
        ctx.lineTo(headX + 10, -5);
        ctx.lineTo(headX + 10, 3);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawWake(x, y, heading, share) {
    if (share < 0.05) return;
    const length = 14 + 60 * share;
    const dx = Math.cos(heading);
    const dy = Math.sin(heading);
    const sx = x - dx * 32;
    const sy = y - dy * 32;
    ctx.strokeStyle = PALETTE.wake;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const spread of [-0.3, 0.3]) {
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - dx * length - dy * spread * length, sy - dy * length + dx * spread * length);
    }
    ctx.stroke();
  }

  function drawHullBar(x, y, ship, size) {
    if (ship.hull >= ship.maxHull) return;
    bar(x - 24, y - 52 * size, 48, 9, ship.hull / ship.maxHull, ship.hull / ship.maxHull > 0.4 ? PALETTE.good : PALETTE.warn);
  }

  /** Hull size and sail plan of a ship: enemies differ by type (raider small and sleek, galleon big with two sails). */
  function shipBuild(ship) {
    const type = ship.type ? COMBAT.enemyTypes[ship.type] : null;
    return { size: type?.size ?? 1, beam: type?.beam ?? 1, sails: type?.sails ?? 1, sailScale: type?.sailScale ?? 1 };
  }

  function drawShips(world, fx) {
    const wind = world.wind;
    for (const ship of world.ships) {
      const share = ship.speed / ship.topSpeed;
      const enemy = ship.kind === 'enemy';
      const build = shipBuild(ship);
      drawWake(ship.x, ship.y, ship.heading, share * 0.8);
      drawShip(ship.x, ship.y, ship.heading, {
        ...build,
        flash: fx?.flashOf(ship),
        windRel: ((wind.angle - ship.heading + 3 * Math.PI) % TAU) - Math.PI,
        trim: 0.8,
        fullness: share,
        sail: enemy ? PALETTE.enemySail : PALETTE.merchantSail,
        stripe: enemy ? null : PALETTE.merchantStripe,
        rim: enemy ? PALETTE.parchmentDark : PALETTE.ink,
        flag: enemy,
      });
      drawHullBar(ship.x, ship.y, ship, build.size);
    }
    const player = world.player;
    const kick = player.recoil || 0;
    const px = player.x + player.swell.x - Math.cos(player.heading) * kick;
    const py = player.y + player.swell.y - Math.sin(player.heading) * kick;
    drawWake(px, py, player.heading, player.speed / SAILING.topSpeed);
    drawShip(px, py, player.heading + player.swell.roll, {
      windRel: ((wind.angle - player.heading + 3 * Math.PI) % TAU) - Math.PI,
      flash: fx?.flashOf(player),
      size: 1,
      beam: 1,
      sails: 1,
      sailScale: 1,
      trim: player.trim,
      fullness: Math.min(1, 0.3 + player.speed / SAILING.topSpeed) * player.trim,
      sail: PALETTE.playerSail,
      stripe: null,
      rim: PALETTE.ink,
      flag: false,
    });
  }

  // --- cannon fire ---

  function drawCannonFire(world) {
    ctx.lineCap = 'round';
    for (const ball of world.balls) {
      const color = ball.owner === 'player' ? PALETTE.arc : PALETTE.warn;
      const rise = 4 * COMBAT.arcHeight;
      ctx.setLineDash([11, 8]);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (let step = 0; step <= 20; step += 1) {
        const t = step / 20;
        const ax = lerp(ball.fromX, ball.toX, t);
        const ay = lerp(ball.fromY, ball.toY, t) - rise * t * (1 - t);
        if (step === 0) ctx.moveTo(ax, ay);
        else ctx.lineTo(ax, ay);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(ball.toX, ball.toY, 14, 8, 0, 0, TAU);
      ctx.stroke();

      const lift = rise * ball.progress * (1 - ball.progress);
      ctx.fillStyle = PALETTE.arcShadow;
      ctx.beginPath();
      ctx.ellipse(ball.x, ball.y, 7, 4, 0, 0, TAU);
      ctx.fill();
      disc(ball.x, ball.y - lift, 6, PALETTE.ink);
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.parchmentLight;
      ctx.stroke();

      if (ball.progress < 0.18) {
        const puff = ball.progress / 0.18;
        ctx.globalAlpha = 1 - puff;
        disc(ball.fromX, ball.fromY - 6, 12 + 22 * puff, PALETTE.parchmentLight);
        ctx.globalAlpha = 1;
      }
    }

    ctx.lineWidth = 4;
    ctx.strokeStyle = PALETTE.splash;
    for (const splash of world.splashes) {
      const p = splash.age / COMBAT.splashSeconds;
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      ctx.arc(splash.x, splash.y, 8 + 32 * p, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(splash.x, splash.y, 4 + 18 * p, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = PALETTE.splash;
      for (let drop = 0; drop < 6; drop += 1) {
        const angle = drop * 1.05 + 0.4;
        ctx.beginPath();
        ctx.arc(splash.x + Math.cos(angle) * (6 + 24 * p), splash.y + Math.sin(angle) * (4 + 14 * p) - 18 * Math.sin(Math.PI * p), 3, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // --- sea-view furniture (screen space) ---

  function drawWindStreaks(world) {
    const wind = world.wind;
    const dx = Math.cos(wind.angle);
    const dy = Math.sin(wind.angle);
    const reach = 14 + 30 * wind.strength;
    ctx.strokeStyle = PALETTE.wake;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let streak = 0; streak < STREAKS; streak += 1) {
      const drift = world.time * (30 + 70 * wind.strength) * (0.6 + hash(streak, 3) * 0.6);
      const sx = (((hash(streak, 1) * VIEW.width + dx * drift) % VIEW.width) + VIEW.width) % VIEW.width;
      const sy = (((hash(streak, 2) * VIEW.height + dy * drift) % VIEW.height) + VIEW.height) % VIEW.height;
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + dx * reach, sy + dy * reach);
    }
    ctx.stroke();
  }

  function drawRose(cx, cy, radius) {
    ctx.globalAlpha = 0.85;
    disc(cx, cy, radius + 10, PALETTE.parchment);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.strokeStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.stroke();
    for (let point = 0; point < 8; point += 1) {
      const angle = point * (TAU / 8) - Math.PI / 2;
      const long = point % 2 === 0 ? radius : radius * 0.6;
      ctx.fillStyle = point === 0 ? PALETTE.flag : PALETTE.ink;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * long, cy + Math.sin(angle) * long);
      ctx.lineTo(cx + Math.cos(angle + 0.28) * radius * 0.25, cy + Math.sin(angle + 0.28) * radius * 0.25);
      ctx.lineTo(cx + Math.cos(angle - 0.28) * radius * 0.25, cy + Math.sin(angle - 0.28) * radius * 0.25);
      ctx.fill();
    }
    text('N', cx, cy - radius - 14, 20, PALETTE.ink, 'center', true);
  }

  function drawMinimap(world, cam) {
    const s = MINIMAP.width / CHART.width;
    const w = MINIMAP.width;
    const h = CHART.height * s;
    const ox = MINIMAP.margin;
    const oy = VIEW.height - MINIMAP.margin - h;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = PALETTE.seaAbyss;
    ctx.fillRect(ox, oy, w, h);
    ctx.globalAlpha = 1;
    for (const shoal of SHOALS) disc(ox + shoal.x * s, oy + shoal.y * s, shoal.r * s, PALETTE.shoal);
    for (const land of ISLANDS) disc(ox + land.x * s, oy + land.y * s, Math.max(2, land.r * s), PALETTE.land);
    disc(ox + TREASURE_ISLAND.x * s, oy + TREASURE_ISLAND.y * s, Math.max(3, TREASURE_ISLAND.r * s), PALETTE.gold);
    for (const port of PORTS) {
      ctx.fillStyle = port.home ? PALETTE.flag : PALETTE.parchmentLight;
      ctx.fillRect(ox + port.x * s - 3, oy + port.y * s - 3, 6, 6);
    }
    for (const ship of world.ships) if (ship.kind === 'enemy') disc(ox + ship.x * s, oy + ship.y * s, 3, PALETTE.enemySail);
    disc(ox + world.player.x * s, oy + world.player.y * s, 4, PALETTE.playerSail);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = PALETTE.parchment;
    ctx.strokeRect(ox + cam.x * s, oy + cam.y * s, VIEW.width * s, VIEW.height * s);
    ctx.lineWidth = 3;
    ctx.strokeRect(ox, oy, w, h);
  }

  // --- the ledger panel ---

  function row(name, value, y, color = PALETTE.text) {
    text(name, PANEL.padding, y, 20, PALETTE.muted);
    text(value, PANEL.width - PANEL.padding, y, 24, color, 'right', true);
  }

  function drawPanel(world, ui) {
    const player = world.player;
    const wind = world.wind;
    const pad = PANEL.padding;
    const right = PANEL.width - pad;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(0, 0, PANEL.width, FIELD.height);
    ctx.fillStyle = PALETTE.panelEdge;
    ctx.fillRect(0, 0, 5, FIELD.height);

    text(SHIP_NAME, pad, 38, 30, PALETTE.gold, 'left', true);
    text("Captain's ledger", pad, 62, 18, PALETTE.muted);

    // Wind compass: the arrow points where the wind blows to.
    const cx = pad + 46;
    const cy = 124;
    disc(cx, cy, 42, PALETTE.seaDeep);
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.parchment;
    ctx.stroke();
    text('N', cx, cy - 46, 16, PALETTE.muted, 'center', true);
    const reach = 12 + 24 * wind.strength;
    const ax = cx + Math.cos(wind.angle) * reach;
    const ay = cy + Math.sin(wind.angle) * reach;
    ctx.strokeStyle = PALETTE.gold;
    ctx.fillStyle = PALETTE.gold;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(wind.angle) * reach, cy - Math.sin(wind.angle) * reach);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(wind.angle) * (reach + 8), cy + Math.sin(wind.angle) * (reach + 8));
    ctx.lineTo(ax + Math.cos(wind.angle + 2.4) * 12, ay + Math.sin(wind.angle + 2.4) * 12);
    ctx.lineTo(ax + Math.cos(wind.angle - 2.4) * 12, ay + Math.sin(wind.angle - 2.4) * 12);
    ctx.fill();
    const from = WIND_FROM[(((Math.round((wind.angle + Math.PI) / (Math.PI / 4)) % 8) + 8) % 8)];
    text('Wind', 118, 102, 20, PALETTE.muted);
    text(`from ${from}`, 118, 130, 28, PALETTE.text, 'left', true);
    text(`${wind.strength > 0.8 ? 'Strong' : wind.strength > 0.5 ? 'Fresh' : 'Light'} ${Math.round(wind.strength * 100)}%`, 118, 156, 22, PALETTE.gold, 'left', true);

    row('Speed', `${(player.speed / 10).toFixed(1)} kn`, 198);
    row('Sail', `${Math.round(player.trim * 100)}%`, 226);

    row('Gold', `${Math.floor(player.gold)}`, 266, PALETTE.gold);
    const share = player.chest ? 1 : player.gold / GOAL.winGold;
    bar(pad, 276, PANEL.width - pad * 2, 14, share, PALETTE.gold);
    text(player.chest ? 'Chest aboard: sail home!' : `Goal ${GOAL.winGold} gold or the chest`, pad, 312, 18, PALETTE.muted);

    row('Hull', `${Math.ceil(player.hull)}/${player.maxHull}`, 346, player.hull / player.maxHull > 0.4 ? PALETTE.text : PALETTE.warn);
    bar(pad, 356, PANEL.width - pad * 2, 14, player.hull / player.maxHull, player.hull / player.maxHull > 0.4 ? PALETTE.good : PALETTE.warn);
    row('Crew', `${player.crew}`, 402);
    row('Guns', `${player.guns}`, 430);
    bar(pad, 438, PANEL.width - pad * 2, 8, 1 - player.reload / COMBAT.reload, player.reload > 0 ? PALETTE.muted : PALETTE.good);

    text('Cargo', pad, 480, 22, PALETTE.gold, 'left', true);
    TRADE.goods.forEach((good, index) => {
      const tons = player.cargo[good.id] ?? 0;
      const y = 506 + index * 24;
      text(good.name, pad, y, 20, tons > 0 ? PALETTE.text : PALETTE.muted);
      text(`${tons} t`, right, y, 20, tons > 0 ? PALETTE.text : PALETTE.muted, 'right');
    });
    if (player.chest) text('Treasure chest', pad, 602, 20, PALETTE.gold, 'left', true);
    const used = cargoTons(player.cargo) + (player.chest ? GOAL.chestWeight : 0);
    const capacity = CARGO.holdCapacity - player.guns * PLAYER.gunWeight;
    row('Hold', `${used}/${capacity} t`, 632, holdSpace(player) < 1 ? PALETTE.warn : PALETTE.text);
    bar(pad, 640, PANEL.width - pad * 2, 10, used / capacity, PALETTE.merchantSail);

    const port = PORTS.find((entry) => entry.id === player.dockedAt);
    text(port ? `Docked: ${port.name}` : 'At sea', pad, 676, 20, port ? PALETTE.good : PALETTE.muted, 'left', true);
    let news = ui.message;
    if (!news && world.lastLoot) {
      const loot = world.lastLoot;
      news = `Prize: +${loot.gold} gold${loot.tons ? `, ${loot.tons} t ${goodName(loot.good)}` : ''}`;
    }
    wrap(news ?? '', PANEL.width - pad * 2, 18).slice(0, 2).forEach((line, index) => text(line, pad, 698 + index * 18, 18, PALETTE.parchment));
  }

  // --- overlays ---

  function drawTitle(world, ui) {
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 40, VIEW.width, 190);
    ctx.fillRect(0, 540, VIEW.width, 150);
    ctx.globalAlpha = 1;
    // Everything is centred on the sea view and squeezed to fit inside it with a clear margin.
    const centre = VIEW.width / 2;
    const fit = VIEW.width - 2 * TITLE_MARGIN;
    setFont(68, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = PALETTE.ink;
    ctx.strokeText('TRADEWIND LEDGER', centre, 135, fit);
    ctx.fillStyle = PALETTE.parchmentLight;
    ctx.fillText('TRADEWIND LEDGER', centre, 135, fit);
    text('Trade low, sell high, sink the black sails.', centre, 190, 28, PALETTE.gold, 'center', true, fit);
    const pulse = 0.65 + 0.35 * Math.sin(world.time * 4);
    ctx.globalAlpha = pulse;
    text('Enter: set sail', centre, 600, 44, PALETTE.text, 'center', true, fit);
    ctx.globalAlpha = 1;
    text(CONTROLS, centre, 640, 22, PALETTE.parchment, 'center', false, fit);
    if (ui.best > 0) text(`Best score ${ui.best}`, centre, 674, 22, PALETTE.gold, 'center', true, fit);
  }

  function drawPort(world, ui) {
    const port = PORTS.find((entry) => entry.id === world.player.dockedAt);
    if (!port) return;
    dim(0.45);
    const w = 660;
    const h = 520;
    const x = (VIEW.width - w) / 2;
    const y = (VIEW.height - h) / 2;
    box(x, y, w, h);
    text(port.name, x + w / 2, y + 42, 36, PALETTE.gold, 'center', true);
    // Market news: events here (red = prices spike, green = prices crash), then one rumour of another port.
    const news = portNews(world, port.id).slice(0, 2);
    if (news.length === 0) text('Market and shipwright', x + w / 2, y + 68, 18, PALETTE.muted, 'center');
    news.forEach((item, line) => {
      const color = item.here ? (item.kind === 'shortage' ? PALETTE.warn : PALETTE.good) : PALETTE.muted;
      text(item.text, x + w / 2, y + 66 + line * 20, item.here ? 19 : 16, color, 'center', item.here);
    });
    const colName = x + 44;
    const colBuy = x + 360;
    const colSell = x + 460;
    const colHeld = x + w - 36;
    text('Good', colName, y + 108, 20, PALETTE.muted);
    text('Buy', colBuy, y + 108, 20, PALETTE.muted, 'right');
    text('Sell', colSell, y + 108, 20, PALETTE.muted, 'right');
    text('Held', colHeld, y + 108, 20, PALETTE.muted, 'right');

    const goods = portPrices(world, port.id);
    const rowHeight = 46;
    const top = y + 122;
    const rowCount = goods.length + PORT_ROWS.length;
    const player = world.player;
    for (let index = 0; index < rowCount; index += 1) {
      const ry = top + index * rowHeight + (index >= goods.length ? 10 : 0);
      if (index === ui.menuIndex) {
        ctx.fillStyle = PALETTE.gold;
        ctx.globalAlpha = 0.28;
        ctx.fillRect(x + 12, ry, w - 24, rowHeight - 4);
        ctx.globalAlpha = 1;
        ctx.fillStyle = PALETTE.gold;
        ctx.beginPath();
        ctx.moveTo(x + 18, ry + 10);
        ctx.lineTo(x + 18, ry + 30);
        ctx.lineTo(x + 32, ry + 20);
        ctx.fill();
      }
      const base = ry + 30;
      if (index < goods.length) {
        const good = goods[index];
        const basePrice = TRADE.goods[index].basePrice;
        text(`${good.name}  (${good.weight} t)`, colName, base, 26, PALETTE.text, 'left', true);
        if (good.trend !== 0) {
          // Arrow beside the price: up and red for a shortage, down and green for a glut.
          const ax = colBuy - 66;
          const ay = base - 9;
          ctx.fillStyle = good.trend > 0 ? PALETTE.warn : PALETTE.good;
          ctx.beginPath();
          ctx.moveTo(ax, ay - good.trend * 9);
          ctx.lineTo(ax - 8, ay + good.trend * 6);
          ctx.lineTo(ax + 8, ay + good.trend * 6);
          ctx.fill();
        }
        text(`${good.buy}`, colBuy, base, 26, good.buy <= basePrice * 0.85 ? PALETTE.good : good.buy >= basePrice * 1.2 ? PALETTE.warn : PALETTE.text, 'right', true);
        text(`${good.sell}`, colSell, base, 26, good.sell >= basePrice * 1.1 ? PALETTE.good : PALETTE.text, 'right', true);
        text(`${good.held}`, colHeld, base, 26, PALETTE.text, 'right', true);
      } else {
        const service = index - goods.length;
        let detail;
        if (service === 0) {
          const missing = player.maxHull - player.hull;
          detail = missing <= 0 ? 'hull is sound' : `+${Math.ceil(Math.min(missing, player.gold * PLAYER.repairPerGold))} hull for ${Math.ceil(Math.min(missing, player.gold * PLAYER.repairPerGold) / PLAYER.repairPerGold)}g`;
        } else if (service === 1) detail = `${PLAYER.crewCost}g each  (${player.crew}/${PLAYER.maxCrew})`;
        else detail = `${PLAYER.gunCost}g  (${player.guns}/${PLAYER.maxGuns}, -${PLAYER.gunWeight} t hold)`;
        text(PORT_ROWS[service], colName, base, 26, PALETTE.text, 'left', true);
        text(detail, colHeld, base, 22, PALETTE.parchment, 'right');
      }
    }
    text(`Gold ${Math.floor(player.gold)}`, x + 44, y + h - 46, 28, PALETTE.gold, 'left', true);
    text(`Hold ${cargoTons(player.cargo)} t, ${Math.floor(holdSpace(player))} free`, x + w - 36, y + h - 46, 22, PALETTE.text, 'right');
    text(PORT_HINT, x + w / 2, y + h - 16, 17, PALETTE.muted, 'center');
  }

  function drawPause() {
    dim(0.6);
    text('PAUSED', VIEW.width / 2, 340, 72, PALETTE.parchmentLight, 'center', true);
    text('P: resume', VIEW.width / 2, 395, 30, PALETTE.gold, 'center', true);
    text(CONTROLS, VIEW.width / 2, 450, 20, PALETTE.parchment, 'center', false, VIEW.width - 2 * TITLE_MARGIN);
  }

  function drawOver(ui) {
    const over = ui.over;
    dim(0.7);
    const won = over.result === 'victory';
    const w = 620;
    const h = 560;
    const x = (VIEW.width - w) / 2;
    const y = (VIEW.height - h) / 2;
    box(x, y, w, h);
    text(won ? 'VICTORY' : 'SUNK', x + w / 2, y + 84, 72, won ? PALETTE.gold : PALETTE.warn, 'center', true);
    const subtitle = !won ? 'The Tradewind goes down with all hands.' : over.via === 'chest' ? `The treasure of ${TREASURE_ISLAND.name} is home!` : 'The purse is full. A fortune made!';
    text(subtitle, x + w / 2, y + 126, 24, PALETTE.parchment, 'center');
    over.rows.forEach(([name, value], index) => {
      const ry = y + 184 + index * 38;
      text(name, x + 50, ry, 26, PALETTE.muted);
      text(value, x + w - 50, ry, 26, PALETTE.text, 'right', true);
    });
    const totalY = y + 184 + over.rows.length * 38 + 30;
    ctx.fillStyle = PALETTE.panelEdge;
    ctx.fillRect(x + 50, totalY - 40, w - 100, 3);
    text('Score', x + 50, totalY + 6, 40, PALETTE.gold, 'left', true);
    text(`${over.score}`, x + w - 50, totalY + 6, 40, PALETTE.gold, 'right', true);
    text(over.newBest ? 'New best score!' : `Best ${over.best}`, x + w / 2, totalY + 52, 26, over.newBest ? PALETTE.good : PALETTE.parchment, 'center', true);
    text('Enter: sail again', x + w / 2, y + h - 28, 32, PALETTE.text, 'center', true);
  }

  // --- one frame ---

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
      // The hurt kick (feedback.js); shot mode passes no fx, so staged scenes never shake.
      const kick = fx.shakeOffset();
      x += kick.x;
      y += kick.y;
    }
    return { x, y };
  }

  /** Numbers that climb and fade: world-anchored ones follow the chart, `screen` ones sit in the view. */
  function drawFloaters(fx, cam) {
    for (const item of fx.floaters) {
      const share = item.age / item.life;
      const eased = 1 - (1 - share) * (1 - share);
      ctx.globalAlpha = share < 0.65 ? 1 : 1 - (share - 0.65) / 0.35;
      label(item.text, item.screen ? item.x : item.x - cam.x, (item.screen ? item.y : item.y - cam.y) - FLOATER_RISE * eased, item.size, item.color);
    }
    ctx.globalAlpha = 1;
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
    drawSea(cam, world);
    drawShoals(cam);
    drawLand(cam, world);
    drawPorts(cam, world);
    drawShips(world, fx);
    drawCannonFire(world);
    ctx.restore();
    drawWindStreaks(world);
    if (!ui.bare) {
      drawRose(VIEW.width - 80, 84, 46);
      drawMinimap(world, cam);
    }

    if (ui.screen === SCREEN_TITLE) drawTitle(world, ui);
    else if (ui.screen === SCREEN_PORT) drawPort(world, ui);
    else if (ui.screen === SCREEN_PAUSE) drawPause();
    else if (ui.screen === SCREEN_OVER && ui.over) drawOver(ui);
    if (fx) drawFloaters(fx, cam);
    ctx.restore();

    // The ledger sits at the right edge: VIEW.width .. FIELD.width, full height.
    ctx.save();
    ctx.translate(VIEW.width, 0);
    drawPanel(world, ui);
    ctx.restore();
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
