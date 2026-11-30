// Keyboard (and one canvas click) input. Held keys are read as levels; presses are queued and
// handed over once by poll(), so a press between two frames is never lost and never counted twice.
// The same physical key means different things per screen (Up/Down trims the sail at sea and moves
// the menu cursor in port); this file only reports the presses, main.js decides what they mean.
//
//   poll() -> {
//     rudder          -1 | 0 | 1   held: Left/A = -1 (to port), Right/D = +1 (to starboard)
//     fireHeld        boolean      held: Space
//     trimStep        -1 | 0 | 1   queued: Up/W = +1 (more sail), Down/S = -1 (less sail)
//     menuMove        -1 | 0 | 1   queued: Up/W = -1 (cursor up), Down/S = +1 (cursor down)
//     adjust          -1 | 0 | 1   queued: Left/A = -1 (sell), Right/D = +1 (buy)
//     confirmPressed  boolean      queued: Enter, or a click on the canvas (title / score screens)
//     activatePressed boolean      queued: Enter only (port menu rows, open the market)
//     pausePressed    boolean      queued: P or Escape (pause, or leave port)
//   }
// The returned object is reused: read it before the next poll().

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function createInput(target) {
  const held = { left: false, right: false, fire: false };
  const queued = { trim: 0, menu: 0, adjust: 0, confirm: false, activate: false, pause: false };
  const reading = { rudder: 0, fireHeld: false, trimStep: 0, menuMove: 0, adjust: 0, confirmPressed: false, activatePressed: false, pausePressed: false };

  function press(code, repeat) {
    switch (code) {
      case 'ArrowLeft':
      case 'KeyA':
        held.left = true;
        queued.adjust -= 1;
        return true;
      case 'ArrowRight':
      case 'KeyD':
        held.right = true;
        queued.adjust += 1;
        return true;
      case 'ArrowUp':
      case 'KeyW':
        if (!repeat) queued.trim += 1;
        queued.menu -= 1;
        return true;
      case 'ArrowDown':
      case 'KeyS':
        if (!repeat) queued.trim -= 1;
        queued.menu += 1;
        return true;
      case 'Space':
        held.fire = true;
        return true;
      case 'Enter':
        if (!repeat) {
          queued.confirm = true;
          queued.activate = true;
        }
        return true;
      case 'KeyP':
      case 'Escape':
        if (!repeat) queued.pause = true;
        return true;
      default:
        return false;
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (press(event.code, event.repeat)) event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') held.left = false;
    else if (event.code === 'ArrowRight' || event.code === 'KeyD') held.right = false;
    else if (event.code === 'Space') held.fire = false;
    else return;
    event.preventDefault();
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    held.left = false;
    held.right = false;
    held.fire = false;
  });
  target.addEventListener('pointerdown', () => {
    queued.confirm = true;
  });

  return {
    poll() {
      reading.rudder = (held.right ? 1 : 0) - (held.left ? 1 : 0);
      reading.fireHeld = held.fire;
      reading.trimStep = clamp(queued.trim, -1, 1);
      reading.menuMove = clamp(queued.menu, -1, 1);
      reading.adjust = clamp(queued.adjust, -1, 1);
      reading.confirmPressed = queued.confirm;
      reading.activatePressed = queued.activate;
      reading.pausePressed = queued.pause;
      queued.trim = 0;
      queued.menu = 0;
      queued.adjust = 0;
      queued.confirm = false;
      queued.activate = false;
      queued.pause = false;
      return reading;
    },
  };
}
