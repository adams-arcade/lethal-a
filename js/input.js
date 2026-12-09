'use strict';
// Keyboard + mouse on a computer, touch on a tablet or phone.

const INPUT = {
  moveX: 0, moveY: 0,
  lookX: 0, lookY: 0,
  sprint: false,
  sensitivity: 0.0022,
  touchSensitivity: 0.0042,
  pointerLocked: false,
  isTouch: false,
};

const KEYMAP = {
  KeyW: 'fwd', ArrowUp: 'fwd',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};

function setupInput(canvas) {
  // ---------------------------------------------------------------- keyboard
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    KEYS[e.code] = true;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') INPUT.sprint = true;
    if (e.code === 'KeyE' || e.code === 'Space') { e.preventDefault(); tryInteract(); }
    if (e.code === 'KeyF') toggleTorch();
    if (e.code === 'Escape' && GAME.started && !GAME.over) UI.togglePause();
    if (e.code === 'KeyR' && GAME.over) restartGame();
  });
  addEventListener('keyup', (e) => {
    KEYS[e.code] = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') INPUT.sprint = false;
  });
  addEventListener('blur', () => {
    for (const k in KEYS) KEYS[k] = false;
    INPUT.sprint = false;
  });

  // ---------------------------------------------------------------- mouse
  canvas.addEventListener('click', () => {
    if (!GAME.started || GAME.over || GAME.paused) return;
    if (!INPUT.isTouch && !INPUT.pointerLocked) canvas.requestPointerLock();
  });
  document.addEventListener('pointerlockchange', () => {
    INPUT.pointerLocked = document.pointerLockElement === canvas;
    document.body.classList.toggle('locked', INPUT.pointerLocked);
  });
  addEventListener('mousemove', (e) => {
    if (!INPUT.pointerLocked) return;
    INPUT.lookX += e.movementX * INPUT.sensitivity * 60;
    INPUT.lookY += e.movementY * INPUT.sensitivity * 60;
  });
  addEventListener('mousedown', (e) => {
    if (INPUT.pointerLocked && e.button === 0) tryInteract();
  });

  // ---------------------------------------------------------------- touch
  const stick = document.getElementById('stick');
  const knob = document.getElementById('knob');
  let stickId = null, lookId = null;
  let stickOrigin = { x: 0, y: 0 };
  let lookPrev = { x: 0, y: 0 };

  const markTouch = () => {
    if (INPUT.isTouch) return;
    INPUT.isTouch = true;
    document.body.classList.add('touch');
  };

  canvas.addEventListener('touchstart', (e) => {
    markTouch();
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.45 && stickId === null) {
        stickId = t.identifier;
        stickOrigin = { x: t.clientX, y: t.clientY };
        stick.style.left = t.clientX + 'px';
        stick.style.top = t.clientY + 'px';
        stick.classList.add('on');
      } else if (lookId === null) {
        lookId = t.identifier;
        lookPrev = { x: t.clientX, y: t.clientY };
      }
    }
    e.preventDefault();
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) {
        const dx = t.clientX - stickOrigin.x;
        const dy = t.clientY - stickOrigin.y;
        const max = 54;
        const d = Math.min(max, Math.hypot(dx, dy));
        const a = Math.atan2(dy, dx);
        const kx = Math.cos(a) * d, ky = Math.sin(a) * d;
        knob.style.transform = `translate(${kx}px, ${ky}px)`;
        INPUT.moveX = (kx / max);
        INPUT.moveY = (ky / max);
        INPUT.sprint = d > max * 0.86;
      } else if (t.identifier === lookId) {
        INPUT.lookX += (t.clientX - lookPrev.x) * INPUT.touchSensitivity * 60;
        INPUT.lookY += (t.clientY - lookPrev.y) * INPUT.touchSensitivity * 60;
        lookPrev = { x: t.clientX, y: t.clientY };
      }
    }
    e.preventDefault();
  }, { passive: false });

  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) {
        stickId = null;
        INPUT.moveX = INPUT.moveY = 0;
        INPUT.sprint = false;
        knob.style.transform = 'translate(0,0)';
        stick.classList.remove('on');
      } else if (t.identifier === lookId) {
        lookId = null;
      }
    }
  };
  canvas.addEventListener('touchend', endTouch);
  canvas.addEventListener('touchcancel', endTouch);

  // on-screen buttons
  const bind = (id, fn) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('touchstart', (ev) => { ev.preventDefault(); ev.stopPropagation(); markTouch(); fn(); }, { passive: false });
    el.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(); });
  };
  bind('btnUse', () => tryInteract());
  bind('btnTorch', () => toggleTorch());
  bind('btnMenu', () => UI.togglePause());

  if (matchMedia('(pointer: coarse)').matches) markTouch();
}

function toggleTorch() {
  PLAYER.torchOn = !PLAYER.torchOn;
  tone(PLAYER.torchOn ? 900 : 500, 0.06, 'square', 0.1);
  UI.toast(PLAYER.torchOn ? 'LIGHT ON' : 'LIGHT OFF');
}

// Fold the keyboard state into the same axes the touch stick writes to.
function pollKeyboard() {
  if (INPUT.isTouch) return;
  let x = 0, y = 0;
  for (const code in KEYMAP) {
    if (!KEYS[code]) continue;
    const a = KEYMAP[code];
    if (a === 'fwd') y -= 1;
    if (a === 'back') y += 1;
    if (a === 'left') x -= 1;
    if (a === 'right') x += 1;
  }
  INPUT.moveX = clamp(x, -1, 1);
  INPUT.moveY = clamp(y, -1, 1);
}
