// Everything afloat, in chart space: ship silhouettes (white player sail, black enemy sail, striped
// merchant), wakes and hull bars, then cannon arcs, balls and splashes on top.
import { COMBAT, PALETTE, SAILING } from './config.js';
import { TAU } from './canvas-pen.js';

const SHIP_SCALE = 1.7;
const lerp = (from, to, amount) => from + (to - from) * amount;

export function createShipView(pen) {
  const { ctx, disc, bar } = pen;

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

  return { drawShips, drawCannonFire };
}
