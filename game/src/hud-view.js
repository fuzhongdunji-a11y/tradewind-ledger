// The heads-up display: the crew/cargo ledger panel on the right, the minimap in the sea view's
// corner, and the floating numbers (feedback.js) that climb over the sea.
import { CARGO, CHART, COMBAT, FIELD, GOAL, ISLANDS, PALETTE, PANEL, PLAYER, PORTS, SHOALS, TRADE, TREASURE_ISLAND, VIEW } from './config.js';
import { cargoTons, holdSpace } from './world.js';
import { FLOATER_RISE } from './feedback.js';

const SHIP_NAME = 'The Tradewind';
const WIND_FROM = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
const MINIMAP = { width: 150, margin: 12 };

const goodName = (id) => TRADE.goods.find((good) => good.id === id)?.name ?? id;

export function createHudView(pen) {
  const { ctx, text, label, wrap, disc, bar } = pen;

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

  /** Numbers that climb and fade: world-anchored ones follow the chart, `screen` ones sit in the view.
   *  `inWorld(draw)` runs a draw call under the world's zoom pulse; only world-anchored items use it. */
  function drawFloaters(fx, cam, inWorld = (drawIt) => drawIt()) {
    for (const item of fx.floaters) {
      const share = item.age / item.life;
      const eased = 1 - (1 - share) * (1 - share);
      ctx.globalAlpha = share < 0.65 ? 1 : 1 - (share - 0.65) / 0.35;
      const x = item.screen ? item.x : item.x - cam.x;
      const y = (item.screen ? item.y : item.y - cam.y) - FLOATER_RISE * eased;
      const put = () => label(item.text, x, y, item.size, item.color);
      if (item.screen) put();
      else inWorld(put);
    }
    ctx.globalAlpha = 1;
  }

  return { drawMinimap, drawPanel, drawFloaters };
}
