// Boot and the one loop: input is polled every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one) while the ship is at sea, and the renderer paints
// what is there. The game moves between five states: title, sail, port, pause and over.
//
//   title -Enter-> sail         sail -docked-> port        port -Esc-> sail
//   sail -P-> pause -P-> sail   sail -win/sunk-> over      over -Enter-> title
//
// ?seed=N fixes the sea's randomness. ?shot=start|play|end (with &seed=N) stages that scene
// instead of running the loop: shots.js's stageShot(world, name) mutates a fresh world into the
// scene and returns the `ui` to draw; it is painted twice, then window.__shotReady is set.
import { BEST_KEY, PORTS, STEP, TRADE } from './config.js';
import {
  checkWin, createWorld, step as stepWorld,
  EVENT_DIG, EVENT_DOCKED, EVENT_GUST, EVENT_HIT_ISLAND, EVENT_SCRAPED_SHOAL, EVENT_SHIP_SUNK, EVENT_SPLASH, EVENT_SUNK,
} from './world.js';
import { EVENT_ENEMY_FIRED, EVENT_ENEMY_HIT, EVENT_LOOT, EVENT_PLAYER_FIRED, EVENT_PLAYER_HIT, requestFire, updateCombat } from './combat.js';
import { buy, buyGun, hireCrew, repair, sell } from './trade.js';
import { buildOver } from './score.js';
import { createAudio, SFX } from './audio.js';
import { createFeedback } from './feedback.js';
import { createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSE, SCREEN_PORT, SCREEN_SAIL, SCREEN_TITLE } from './render.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;
/** How long a news line stays up (s of play time). */
const MESSAGE_SECONDS = 4;
/** Port menu rows: one per good, then these three services (the order render.js draws them in). */
const SERVICE_ROWS = 3;
const MENU_ROWS = TRADE.goods.length + SERVICE_ROWS;
/** Speed (px/s) a ship has when it casts off, so the rudder bites at once. */
const CAST_OFF_SPEED = 30;
/** The title scene: the ship circles in open water on a gentle rudder, full sail. */
const TITLE_START = { x: 1400, y: 1250, heading: 0.3 };
const TITLE_RUDDER = 0.5;
const TITLE_RUDDER_SWAY = 0.2;
const TITLE_RUDDER_PERIOD = 9;
/** The title ship raises its sail with two trim presses (the world counts a press once). */
const TITLE_TRIM_STEPS = [0, 2];

/** Which event bits make which sound. Each row is tested on its own, so simultaneous events all sound (a bit in two rows would sound twice). */
const EVENT_SOUNDS = [
  [EVENT_PLAYER_FIRED | EVENT_ENEMY_FIRED, SFX.fire],
  [EVENT_SPLASH, SFX.splash],
  [EVENT_ENEMY_HIT, SFX.hit],
  [EVENT_PLAYER_HIT | EVENT_HIT_ISLAND | EVENT_SCRAPED_SHOAL, SFX.hurt],
  [EVENT_SHIP_SUNK, SFX.sink],
];

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function announce(message) {
  status.textContent = message;
}

// --- screenshot mode ---

async function runShot(name) {
  const { stageShot } = await import('./shots.js');
  const world = createWorld(seed);
  const ui = stageShot(world, name);
  // Noting the staged world once turns its balls in flight into the muzzle effects of their moment.
  const fx = createFeedback();
  fx.note(world, 0);
  let painted = 0;
  function paint() {
    renderer.draw(world, ui, fx);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

// --- the game ---

function runGame() {
  const input = createInput(canvas);
  const audio = createAudio();
  const fx = createFeedback();
  const ui = { screen: SCREEN_TITLE, menuIndex: 0, message: '', best: readBest(), over: null };
  let accumulator = 0;
  let last = performance.now();
  let voyages = 0;
  let trimPulse = 0;
  let titleSteps = 0;
  let messageLeft = 0;
  let world = createTitleWorld();

  function createTitleWorld() {
    const fresh = createWorld(seed);
    const player = fresh.player;
    Object.assign(player, { x: TITLE_START.x, y: TITLE_START.y, heading: TITLE_START.heading, dockedAt: null, nearPort: null });
    titleSteps = 0;
    fx.reset();
    return fresh;
  }

  function say(message, seconds = MESSAGE_SECONDS) {
    ui.message = message;
    messageLeft = seconds;
  }

  function setScreen(next, announcement) {
    ui.screen = next;
    accumulator = 0;
    if (announcement) announce(announcement);
  }

  function startVoyage() {
    world = createWorld(seed + voyages);
    fx.reset();
    voyages += 1;
    trimPulse = 0;
    say('Gull Haven. Fair winds, captain! Enter opens the market.', 6);
    setScreen(SCREEN_SAIL, 'Set sail from Gull Haven. Arrow keys steer, Space fires.');
  }

  function finishVoyage(result, via) {
    const over = buildOver(world, result, via);
    over.best = ui.best;
    over.newBest = over.score > ui.best;
    if (over.newBest) {
      ui.best = over.score;
      over.best = over.score;
      saveBest(ui.best);
    }
    ui.over = over;
    audio.play(result === 'victory' ? SFX.win : SFX.lose);
    setScreen(SCREEN_OVER, result === 'victory' ? `Victory. Score ${over.score}.` : `Your ship is sunk. Score ${over.score}.`);
  }

  function enterPort() {
    const port = PORTS.find((entry) => entry.id === world.player.dockedAt);
    if (!port) return;
    ui.menuIndex = 0;
    say(`Welcome to ${port.name}.`, 60);
    setScreen(SCREEN_PORT, `Docked at ${port.name}. Up and down choose, left sells, right buys.`);
  }

  function leavePort() {
    const player = world.player;
    player.speed = Math.max(player.speed, CAST_OFF_SPEED);
    say('Fair winds!');
    setScreen(SCREEN_SAIL, 'Back at sea.');
  }

  // --- at sea ---

  function noteEvents(events) {
    for (const [mask, sound] of EVENT_SOUNDS) if (events & mask) audio.play(sound);
    fx.note(world, events);
    if (events & EVENT_LOOT) {
      const loot = world.lastLoot;
      if (loot) {
        const goods = loot.tons ? `, ${loot.tons} t ${TRADE.goods.find((good) => good.id === loot.good)?.name ?? ''}` : '';
        say(`Prize taken: +${loot.gold} gold${goods}`, 6);
      }
    } else if (events & EVENT_PLAYER_HIT) say(`Hit! Hull ${Math.ceil(world.player.hull)}`);
    else if (events & EVENT_HIT_ISLAND) say('Aground! The hull takes a beating.');
    else if (events & EVENT_ENEMY_HIT) say('A hit on the black sail!');
    else if (events & EVENT_DIG) say('The chest is yours! Sail it home to Gull Haven.', 8);
    else if (events & EVENT_GUST) say('A gust fills the sails.');
  }

  /** One fixed step at sea: world first, then combat (the S2 frame contract). Returns the events. */
  function sailStep(command) {
    let events = stepWorld(world, { rudder: command.rudder, trim: trimPulse }, STEP);
    trimPulse = 0;
    if (command.fireHeld && !world.over) requestFire(world);
    events |= updateCombat(world, STEP);
    return events;
  }

  function handleSailing(command, dt) {
    if (command.trimStep) trimPulse = command.trimStep;
    if (!fx.holdsWorld()) accumulator += dt; // hitstop: whole steps are skipped and the held time is not banked
    while (accumulator >= STEP && ui.screen === SCREEN_SAIL && !fx.holdsWorld()) {
      accumulator -= STEP;
      const events = sailStep(command);
      noteEvents(events);
      if (events & EVENT_SUNK || world.over) {
        finishVoyage('sunk', null);
        return;
      }
      const win = checkWin(world);
      if (win) {
        finishVoyage('victory', win);
        return;
      }
      if (events & EVENT_DOCKED) enterPort();
      messageLeft -= STEP;
    }
    if (messageLeft <= 0 && ui.screen === SCREEN_SAIL) ui.message = '';
  }

  // --- the market ---

  function tradeMessage(verb, result, name) {
    if (!result.ok) return result.reason ? result.reason[0].toUpperCase() + result.reason.slice(1) : 'Nothing done.';
    return `${verb} ${result.units} ${name} (${verb === 'Bought' ? '-' : '+'}${result.gold}g)`;
  }

  /** Coins ring only when gold actually changed hands. */
  function settled(result, direction = -1) {
    if (result.ok) {
      audio.play(SFX.trade);
      fx.trade(direction * result.gold);
    }
    return result;
  }

  function activateRow(portId, adjust) {
    const goods = TRADE.goods;
    const row = ui.menuIndex;
    if (row < goods.length) {
      const good = goods[row];
      if (adjust < 0) say(tradeMessage('Sold', settled(sell(world, portId, good, 1), 1), good.name), 60);
      else say(tradeMessage('Bought', settled(buy(world, portId, good, 1)), good.name), 60);
      return;
    }
    if (adjust < 0) return;
    const service = row - goods.length;
    if (service === 0) {
      const result = settled(repair(world));
      say(result.ok ? `Hull mended: +${Math.round(result.hull)} for ${result.gold}g` : `Repairs: ${result.reason}`, 60);
    } else if (service === 1) {
      const result = settled(hireCrew(world, 1));
      say(result.ok ? `Sailor hired (-${result.gold}g)` : `Crew: ${result.reason}`, 60);
    } else {
      const result = settled(buyGun(world));
      say(result.ok ? `Cannon fitted (-${result.gold}g)` : `Cannon: ${result.reason}`, 60);
    }
  }

  function handlePort(command) {
    const portId = world.player.dockedAt;
    if (!portId) {
      setScreen(SCREEN_SAIL);
      return;
    }
    if (command.menuMove) ui.menuIndex = (ui.menuIndex + command.menuMove + MENU_ROWS) % MENU_ROWS;
    if (command.adjust) activateRow(portId, command.adjust);
    else if (command.activatePressed) activateRow(portId, 1);
    const win = checkWin(world);
    if (win) finishVoyage('victory', win);
    else if (command.pausePressed) leavePort();
  }

  // --- the title ---

  function handleTitle(command, dt) {
    if (command.confirmPressed) {
      startVoyage();
      return;
    }
    accumulator += dt;
    while (accumulator >= STEP) {
      accumulator -= STEP;
      const sway = Math.sin((titleSteps * STEP * Math.PI * 2) / TITLE_RUDDER_PERIOD);
      const trim = TITLE_TRIM_STEPS.includes(titleSteps) ? 1 : 0;
      stepWorld(world, { rudder: TITLE_RUDDER + TITLE_RUDDER_SWAY * sway, trim }, STEP);
      titleSteps += 1;
    }
    // The title ship has no steering hand: if it ever gets hurt or docks (which stops it), start the scene over.
    if (world.over || world.player.dockedAt || world.player.hull < world.player.maxHull) world = createTitleWorld();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    const command = input.poll();

    switch (ui.screen) {
      case SCREEN_TITLE:
        handleTitle(command, dt);
        break;
      case SCREEN_SAIL:
        if (command.pausePressed) setScreen(SCREEN_PAUSE, 'Paused.');
        else if (command.activatePressed && world.player.dockedAt) enterPort();
        else handleSailing(command, dt);
        break;
      case SCREEN_PORT:
        handlePort(command);
        break;
      case SCREEN_PAUSE:
        if (command.pausePressed || command.confirmPressed) setScreen(SCREEN_SAIL, 'Playing.');
        break;
      case SCREEN_OVER:
        if (command.confirmPressed) {
          world = createTitleWorld();
          ui.over = null;
          ui.message = '';
          setScreen(SCREEN_TITLE, 'Tradewind Ledger. Press Enter to set sail.');
        }
        break;
      default:
        break;
    }
    if (ui.screen !== SCREEN_PAUSE) fx.update(dt);
    renderer.draw(world, ui, fx);
  }

  // Leaving the tab pauses a voyage rather than letting the sea play on unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && ui.screen === SCREEN_SAIL) setScreen(SCREEN_PAUSE, 'Paused.');
  });

  // Browsers keep audio silent until a gesture: the first key press or click builds the context.
  // M mutes and unmutes (read here, not in input.js, because it is not a game command).
  const unlockAudio = () => {
    audio.unlock(); // a failure is final (audio stays silent), so one attempt is all it gets
    window.removeEventListener('keydown', unlockAudio, true);
    window.removeEventListener('pointerdown', unlockAudio, true);
  };
  window.addEventListener('keydown', unlockAudio, true);
  window.addEventListener('pointerdown', unlockAudio, true);
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyM' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const muted = audio.toggleMute();
    say(muted ? 'Sound off (M)' : 'Sound on (M)', 2);
    announce(muted ? 'Sound off.' : 'Sound on.');
  });

  announce('Tradewind Ledger. Press Enter to set sail.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
