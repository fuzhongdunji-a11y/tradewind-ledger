// The full-screen scenes laid over the sea view: title, port market, pause and the score screen.
import { PALETTE, PLAYER, PORTS, TRADE, TREASURE_ISLAND, VIEW } from './config.js';
import { cargoTons, holdSpace } from './world.js';
import { portNews, portPrices } from './trade.js';

/** Clear space kept at each side of the sea view by centred title and overlay text. */
const TITLE_MARGIN = 50;
const PORT_ROWS = ['Repair hull', 'Hire sailor', 'Buy cannon'];
const PORT_HINT = 'Up/Down choose   Left sell / Right buy   Enter use   Esc leave';
const CONTROLS = 'Left/Right rudder    Up/Down trim sail    Space fire    P pause';

export function createSceneView(pen) {
  const { ctx, text, box, dim } = pen;

  function drawTitle(world, ui) {
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 40, VIEW.width, 190);
    ctx.fillRect(0, 540, VIEW.width, 150);
    ctx.globalAlpha = 1;
    // Everything is centred on the sea view and squeezed to fit inside it with a clear margin.
    const centre = VIEW.width / 2;
    const fit = VIEW.width - 2 * TITLE_MARGIN;
    pen.setFont(68, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = PALETTE.ink;
    ctx.strokeText('TRADEWIND LEDGER', centre, 135, fit);
    ctx.fillStyle = PALETTE.parchmentLight;
    ctx.fillText('TRADEWIND LEDGER', centre, 135, fit);
    text('Trade low, sell high, sink the black sails.', centre, 190, 28, PALETTE.gold, 'center', true, fit);
    const pulse = 0.90 + 0.10 * Math.sin(world.time * 4);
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
    const h = 490;
    const x = (VIEW.width - w) / 2;
    const y = 50; // bottom edge 540: clears the win shot's island halo (top y 554)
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

  return { drawTitle, drawPort, drawPause, drawOver };
}
