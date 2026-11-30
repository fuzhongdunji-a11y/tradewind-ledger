// Everything afloat, in chart space: ship silhouettes (white player sail, black enemy sail, striped
// merchant), wakes and hull bars, then cannon arcs, balls and splashes on top. The gun effects (muzzle
// flash, smoke, splinters, water columns, sinking hulls) are drawn here from the state feedback.js
// keeps; every position is a function of effect.age, so nothing here is random.
import { COMBAT, PALETTE, SAILING } from './config.js';
import { TAU } from './canvas-pen.js';

const SHIP_SCALE = 2.2;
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
      // Shade the outer (leech-side) half of the sail for a two-tone read; clipped to the sail path.
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = PALETTE.ink;
      const mid = endY / 2;
      ctx.fillRect(mastX - 40, side > 0 ? mid : -40, 80, side > 0 ? 40 - mid : mid + 40);
      ctx.restore();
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
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const spread of [-0.3, 0.3]) {
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - dx * length - dy * spread * length, sy - dy * length + dx * spread * length);
    }
    ctx.strokeStyle = PALETTE.wakeFoam; // soft foam edge under the crisp wake line
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = PALETTE.wake;
    ctx.lineWidth = 4;
    ctx.stroke();
    // Bow spray: foam flecks swept back from the stem along both sides. A pure function of position,
    // heading and speed share (no randomness, no clock), so staged shots stay deterministic.
    const bx = x + dx * 24 * SHIP_SCALE;
    const by = y + dy * 24 * SHIP_SCALE;
    for (let fleck = 0; fleck < 6; fleck += 1) {
      const side = fleck % 2 ? 1 : -1;
      const reach = (fleck >> 1) + 1;
      const back = reach * 9 * share;
      const out = (8 + reach * 6) * share * side;
      const px = bx - dx * back - dy * out;
      const py = by - dy * back + dx * out;
      disc(px, py, 1.5 + 2.5 * share, PALETTE.wakeFoam);
    }
  }

  function drawHullBar(x, y, ship, size) {
    if (ship.hull >= ship.maxHull) return;
    bar(x - 24, y - 52 * size, 48, 9, ship.hull / ship.maxHull, ship.hull / ship.maxHull > 0.4 ? PALETTE.good : PALETTE.warn);
  }

  /** Hostile marker: a dashed warning ring on the water so a distant black sail reads at a glance. */
  function drawEnemyRing(x, y, size) {
    const rx = 34 * SHIP_SCALE * size;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = PALETTE.warn;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.ellipse(x, y, rx, rx * 0.6, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  /** Hull size and sail plan of a ship: enemies differ by type (raider small and sleek, galleon big with two sails). */
  function shipBuild(ship) {
    const type = ship.type ? COMBAT.enemyTypes[ship.type] : null;
    return { size: type?.size ?? 1, beam: type?.beam ?? 1, sails: type?.sails ?? 1, sailScale: type?.sailScale ?? 1 };
  }

  /** How an enemy or merchant looks: its build plus sail colours and how full the sail is. */
  function otherShipLook(ship, wind, flash) {
    const enemy = ship.kind === 'enemy';
    return {
      ...shipBuild(ship),
      flash,
      windRel: ((wind.angle - ship.heading + 3 * Math.PI) % TAU) - Math.PI,
      trim: 0.8,
      fullness: ship.speed / ship.topSpeed,
      sail: enemy ? PALETTE.enemySail : PALETTE.merchantSail,
      stripe: enemy ? null : PALETTE.merchantStripe,
      rim: enemy ? PALETTE.parchmentDark : PALETTE.ink,
      flag: enemy,
    };
  }

  /**
   * A ship going down (feedback.js 'sink' effect): foam ring and bubbles on the water, the hull
   * rolling onto its side (beam squashes, bow yaws), shrinking and fading, then planks adrift.
   */
  function drawSinking(effect, wind) {
    const age = effect.age;
    const t = age / effect.life;
    const roll = Math.min(1, t * 1.6);
    const drift = effect.speed * 0.5 * (age - (age * age) / (2 * effect.life));
    const x = effect.x + Math.cos(effect.angle) * drift;
    const y = effect.y + Math.sin(effect.angle) * drift;
    ctx.save();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.splash;
    ctx.globalAlpha = 0.7 * (1 - t);
    ctx.beginPath();
    ctx.ellipse(x, y, (24 + 70 * t) * effect.scale, (14 + 40 * t) * effect.scale, effect.angle, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 2;
    for (const part of effect.parts) {
      if (!part.bubble) continue;
      const rise = age - part.delay;
      if (rise < 0 || rise > 1.4) continue;
      ctx.globalAlpha = 0.85 * (1 - rise / 1.4);
      ctx.beginPath();
      ctx.arc(x + part.ox, y + part.oy - 22 * rise, part.r * (0.6 + 0.4 * rise), 0, TAU);
      ctx.stroke();
    }
    if (t < 0.8) {
      ctx.globalAlpha = t < 0.45 ? 1 : 1 - (t - 0.45) / 0.35;
      const look = otherShipLook(effect.ship, wind, 0);
      look.beam *= 1 - 0.5 * roll;
      look.size *= 1 - 0.25 * t;
      drawShip(x, y, effect.angle + effect.side * 0.5 * roll, look);
    }
    ctx.globalAlpha = Math.min(1, (1 - t) * 2.5);
    ctx.fillStyle = PALETTE.hull;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.5;
    for (const part of effect.parts) {
      if (part.bubble) continue;
      ctx.save();
      ctx.translate(effect.x + part.ox + part.vx * age, effect.y + part.oy + part.vy * age);
      ctx.rotate(part.rot + part.spin * age);
      ctx.fillRect(-part.len / 2, -2.5, part.len, 5);
      ctx.strokeRect(-part.len / 2, -2.5, part.len, 5);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawShips(world, fx) {
    const wind = world.wind;
    if (fx) for (const effect of fx.effects) if (effect.type === 'sink') drawSinking(effect, wind);
    for (const ship of world.ships) {
      const share = ship.speed / ship.topSpeed;
      const kick = 7 * (fx?.recoilOf(ship) ?? 0);
      const x = ship.x - Math.cos(ship.heading) * kick;
      const y = ship.y - Math.sin(ship.heading) * kick;
      drawWake(x, y, ship.heading, share * 0.8);
      if (ship.kind === 'enemy') drawEnemyRing(x, y, shipBuild(ship).size);
      drawShip(x, y, ship.heading, otherShipLook(ship, wind, fx?.flashOf(ship)));
      drawHullBar(ship.x, ship.y, ship, shipBuild(ship).size);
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
      // Three passes over one path so the pale arc reads over dark sea and light shallows:
      // a soft ribbon, a dark dashed bed, then the bright dashes on top.
      const arc = new Path2D();
      for (let step = 0; step <= 20; step += 1) {
        const t = step / 20;
        const ax = lerp(ball.fromX, ball.toX, t);
        const ay = lerp(ball.fromY, ball.toY, t) - rise * t * (1 - t);
        if (step === 0) arc.moveTo(ax, ay);
        else arc.lineTo(ax, ay);
      }
      ctx.setLineDash([]);
      ctx.lineWidth = 11;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.16;
      ctx.stroke(arc);
      ctx.globalAlpha = 1;
      ctx.setLineDash([11, 8]);
      ctx.lineWidth = 6;
      ctx.strokeStyle = PALETTE.arcShadow;
      ctx.stroke(arc);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = color;
      ctx.stroke(arc);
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

  // --- gun effects (state in feedback.js; every position here is a function of effect.age) ---

  /** Distance covered after `age` seconds by something that starts at speed 1 and brakes at rate k. */
  const travel = (age, k) => (1 - Math.exp(-k * age)) / k;
  const GRAVITY = 300;

  /** The flash at the muzzle: a hot lens along the shot with a few rays, gone in a quarter second. */
  function drawFlash(effect) {
    const t = effect.age / effect.life;
    const length = 50 * (1 - 0.5 * t);
    const width = 16 * (1 - t);
    ctx.save();
    ctx.translate(effect.x, effect.y);
    ctx.rotate(effect.angle);
    ctx.globalAlpha = 1 - t * t;
    ctx.fillStyle = '#ff9d2e';
    ctx.beginPath();
    ctx.ellipse(length * 0.4, 0, length, width, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fff4b8';
    ctx.beginPath();
    ctx.ellipse(length * 0.3, 0, length * 0.6, width * 0.5, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#ffe28a';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const ray of [-0.6, -0.25, 0.25, 0.6]) {
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ray) * length * 0.9, Math.sin(ray) * length * 0.9);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** Powder or hull smoke: puffs thrown out, braking, swelling, drifting down wind and fading. */
  function drawSmoke(effect) {
    const color = effect.dark ? 'rgb(70, 62, 56)' : 'rgb(238, 232, 214)';
    for (const puff of effect.parts) {
      const age = effect.age - puff.delay;
      if (age < 0) continue;
      const t = age / effect.life;
      const grow = 1 - (1 - t) * (1 - t);
      ctx.globalAlpha = 0.62 * (1 - t) * Math.min(1, t / 0.08 + 0.35);
      const run = travel(age, 2.2);
      disc(effect.x + puff.vx * run + effect.wx * age, effect.y + puff.vy * run + effect.wy * age - 9 * age, puff.r0 + (puff.r1 - puff.r0) * grow, color);
    }
    ctx.globalAlpha = 1;
  }

  /** Splinters tumbling out of a hit hull and sparks that die fast; both fall into the sea. */
  function drawDebris(effect) {
    const age = effect.age;
    const run = travel(age, 2.5);
    ctx.lineCap = 'round';
    for (const piece of effect.parts) {
      const lift = piece.vz * age - 0.5 * GRAVITY * age * age;
      if (lift < -4) continue;
      const x = effect.x + piece.vx * run;
      const y = effect.y + piece.vy * run - lift;
      if (piece.spark) {
        if (age > 0.35) continue;
        ctx.globalAlpha = 1 - age / 0.35;
        ctx.strokeStyle = '#ffd25a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - piece.vx * 0.05, y - piece.vy * 0.05 + lift * 0.02);
        ctx.stroke();
      } else {
        ctx.globalAlpha = Math.min(1, (0.9 - age) * 3);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(piece.rot + piece.spin * age);
        ctx.fillStyle = PALETTE.hull;
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 1;
        ctx.fillRect(-piece.size / 2, -piece.size / 6 - 1, piece.size, piece.size / 3 + 2);
        ctx.strokeRect(-piece.size / 2, -piece.size / 6 - 1, piece.size, piece.size / 3 + 2);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** A ball that missed: a tall column of white water that shoots up, then collapses into foam and drops. */
  function drawColumn(effect) {
    const age = effect.age;
    const t = age / effect.life;
    const rise = t < 0.3 ? 1 - (1 - t / 0.3) ** 2 : (1 - (t - 0.3) / 0.7) ** 1.5;
    const height = 84 * rise;
    const half = 12 + 12 * t;
    const { x, y } = effect;
    ctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    ctx.strokeStyle = PALETTE.splash;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y, 10 + 40 * t, 5 + 20 * t, 0, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = PALETTE.splash;
    ctx.beginPath();
    ctx.moveTo(x - half, y);
    ctx.quadraticCurveTo(x - half * 0.4, y - height * 0.5, x - half * 0.45, y - height);
    ctx.quadraticCurveTo(x, y - height - half * 0.9, x + half * 0.45, y - height);
    ctx.quadraticCurveTo(x + half * 0.4, y - height * 0.5, x + half, y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.seaShallow;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (const drop of effect.parts) {
      const lift = drop.vz * age - 0.5 * GRAVITY * 1.1 * age * age;
      if (lift < 0) continue;
      disc(x + drop.vx * age, y - 6 - lift, drop.r, PALETTE.splash);
    }
    ctx.globalAlpha = 1;
  }

  /** Muzzle flashes, smoke, splinters and water columns, on top of the arcs and balls. */
  function drawBlasts(fx) {
    for (const effect of fx.effects) {
      if (effect.type === 'flash') drawFlash(effect);
      else if (effect.type === 'smoke') drawSmoke(effect);
      else if (effect.type === 'debris') drawDebris(effect);
      else if (effect.type === 'column') drawColumn(effect);
    }
  }

  return { drawShips, drawCannonFire, drawBlasts };
}
