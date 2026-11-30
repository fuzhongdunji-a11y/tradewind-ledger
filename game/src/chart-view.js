// The charted sea: waves, grid, shoals, islands, ports (all in chart space, under the camera), plus the
// sea-view furniture drawn in screen space over it (wind streaks, compass rose).
import { CHART, ISLANDS, PALETTE, PORTS, SHOALS, TRADE, TREASURE_ISLAND, VIEW } from './config.js';
import { TAU } from './canvas-pen.js';

const ISLAND_NAMES = ['Bonehead Isle', 'Tern Rock', 'Mist Key', 'Anvil Isle', 'Skull Cay', 'Kraken Isle', 'Lonely Cay'];
const WAVE_CELL = 110;
const STREAKS = 16;
const ROSE_CENTER = { x: 2050, y: 1150 }; // printed chart rose, open water, left of the play-shot panel
const ROSE_RADIUS = 135;
const PATCH_CELL = 380; // tonal patches: one soft blob per cell
const SWELL_CELL = 150; // swell strokes: one candidate per cell
const CURRENT_SPACING = 560; // distance between current bands

/** A repeatable pseudo-random number in 0..1 for a pair of integers (for chart decoration only). */
function hash(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createChartView(pen) {
  const { ctx, text, label, disc } = pen;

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

  /** Broad soft blobs of lighter / darker water, one per jittered lattice cell (stacked discs fake the soft edge). */
  function drawTonalPatches(cam) {
    const firstI = Math.floor(cam.x / PATCH_CELL) - 1;
    const firstJ = Math.floor(cam.y / PATCH_CELL) - 1;
    for (let i = firstI; i <= firstI + Math.ceil(VIEW.width / PATCH_CELL) + 1; i += 1) {
      for (let j = firstJ; j <= firstJ + Math.ceil(VIEW.height / PATCH_CELL) + 1; j += 1) {
        const x = (i + hash(i + 31, j)) * PATCH_CELL;
        const y = (j + hash(i, j + 53)) * PATCH_CELL;
        const radius = PATCH_CELL * (0.45 + 0.35 * hash(i + 5, j + 9));
        ctx.fillStyle = hash(i + 77, j + 13) < 0.5 ? PALETTE.seaMid : PALETTE.seaAbyss;
        ctx.globalAlpha = 0.16;
        for (let ring = 1; ring >= 0.4; ring -= 0.3) {
          ctx.beginPath();
          ctx.arc(x, y, radius * ring, 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Lighter bands of current / shallower water wandering across the open sea (not the shoal discs). */
  function drawCurrents(cam, world) {
    const firstBand = Math.floor((cam.y - 200) / CURRENT_SPACING);
    const lastBand = Math.ceil((cam.y + VIEW.height + 200) / CURRENT_SPACING);
    const startX = Math.floor(cam.x / 70) * 70 - 70;
    ctx.strokeStyle = PALETTE.seaShallow;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let band = firstBand; band <= lastBand; band += 1) {
      const base = (band + hash(band, 91) * 0.5) * CURRENT_SPACING;
      const phase = hash(band, 17) * TAU;
      const slant = (hash(band, 29) - 0.5) * 0.4;
      for (const [width, alpha] of [[70, 0.05], [38, 0.05], [14, 0.06]]) {
        ctx.lineWidth = width;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        for (let x = startX; x <= cam.x + VIEW.width + 70; x += 70) {
          const y = base + x * slant + 90 * Math.sin(x * 0.0035 + phase + world.time * 0.03);
          if (x === startX) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Long curved swell strokes that follow a slow directional sine field and creep along it with time. */
  function drawSwell(cam, world) {
    ctx.strokeStyle = PALETTE.swell;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const firstI = Math.floor(cam.x / SWELL_CELL) - 1;
    const firstJ = Math.floor(cam.y / SWELL_CELL) - 1;
    for (let i = firstI; i <= firstI + Math.ceil(VIEW.width / SWELL_CELL) + 1; i += 1) {
      for (let j = firstJ; j <= firstJ + Math.ceil(VIEW.height / SWELL_CELL) + 1; j += 1) {
        if (hash(i + 3, j + 71) < 0.4) continue;
        const crest = hash(i + 11, j);
        const x0 = (i + hash(i, j + 3)) * SWELL_CELL;
        const y0 = (j + hash(j + 5, i)) * SWELL_CELL;
        const angle = 0.35 * Math.sin(x0 * 0.0017 + y0 * 0.0011 + world.time * 0.1) + 0.25;
        const creep = Math.sin(world.time * 0.5 + crest * TAU) * 6;
        const half = 34 + 26 * crest;
        const ax = Math.cos(angle);
        const ay = Math.sin(angle);
        const cx = x0 - ay * creep;
        const cy = y0 + ax * creep;
        const bow = 12 * (crest + 0.5);
        ctx.moveTo(cx - ax * half, cy - ay * half);
        ctx.quadraticCurveTo(cx - ay * bow, cy + ax * bow, cx + ax * half, cy + ay * half);
      }
    }
    ctx.stroke();
  }

  function drawSea(cam, world) {
    ctx.fillStyle = PALETTE.seaAbyss;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.translate(-cam.x, -cam.y);
    ctx.fillStyle = PALETTE.seaDeep;
    ctx.fillRect(0, 0, CHART.width, CHART.height);

    drawTonalPatches(cam);
    drawCurrents(cam, world);
    drawSwell(cam, world);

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
    drawChartRose();
  }

  // Faded printed compass rose on open water: line art, no disc, fixed constants only.
  function drawChartRose() {
    const { x, y } = ROSE_CENTER;
    const R = ROSE_RADIUS;
    const polar = (angle, r) => [x + Math.cos(angle) * r, y + Math.sin(angle) * r];
    ctx.strokeStyle = PALETTE.ink;
    for (const [r, width, alpha] of [[R, 2.5, 0.5], [R * 0.75, 1.5, 0.4]]) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
    }
    for (let point = 0; point < 16; point += 1) {
      const angle = point * (TAU / 16) - Math.PI / 2;
      const [length, half, base, alpha] = point % 4 === 0 ? [R, 0.16, 33, 0.55] : point % 2 === 0 ? [118, 0.14, 26, 0.55] : [74, 0.1, 18, 0.4];
      ctx.globalAlpha = alpha;
      ctx.fillStyle = point === 0 ? PALETTE.flag : PALETTE.ink;
      ctx.beginPath();
      ctx.moveTo(...polar(angle, length));
      ctx.lineTo(...polar(angle + half, base));
      ctx.lineTo(...polar(angle - half, base));
      ctx.fill();
    }
    ctx.globalAlpha = 0.35; // rhumb ticks outside the ring
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let point = 0; point < 8; point += 1) {
      const angle = point * (TAU / 8);
      ctx.moveTo(...polar(angle, R + 8));
      ctx.lineTo(...polar(angle, R + 32));
    }
    ctx.stroke();
    ctx.globalAlpha = 0.55;
    disc(x, y, 7, PALETTE.ink);
    ctx.globalAlpha = 0.6;
    text('N', x, y - R - 24, 24, PALETTE.ink, 'center', true);
    ctx.globalAlpha = 1;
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

  return { drawSea, drawShoals, drawLand, drawPorts, drawWindStreaks, drawRose };
}
