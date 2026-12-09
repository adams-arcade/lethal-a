'use strict';
// HUD, menus, and the title screen.

const UI = {
  el: {},
  toasts: [],

  init() {
    const id = (s) => document.getElementById(s);
    this.el = {
      hud: id('hud'),
      title: id('title'),
      startBtn: id('startBtn'),
      death: id('death'),
      deathLine: id('deathLine'),
      retryBtn: id('retryBtn'),
      winScreen: id('win'),
      winBtn: id('winBtn'),
      pause: id('pause'),
      resumeBtn: id('resumeBtn'),
      samples: id('samples'),
      sampleMax: id('sampleMax'),
      healthBar: id('healthBar'),
      staminaBar: id('staminaBar'),
      batteryBar: id('batteryBar'),
      floorLabel: id('floorLabel'),
      objective: id('objective'),
      toastWrap: id('toasts'),
      flash: id('flash'),
      vignette: id('vignette'),
      safeTag: id('safeTag'),
      loading: id('loading'),
      loadingNote: id('loadingNote'),
    };

    this.el.startBtn.addEventListener('click', () => startGame());
    this.el.retryBtn.addEventListener('click', () => restartGame());
    this.el.winBtn.addEventListener('click', () => restartGame());
    this.el.resumeBtn.addEventListener('click', () => this.togglePause());
  },

  setLoading(text) {
    if (this.el.loadingNote) this.el.loadingNote.textContent = text;
  },

  hideLoading() {
    if (this.el.loading) this.el.loading.hidden = true;
  },

  showTitle() {
    this.el.title.hidden = false;
  },

  startedUI() {
    this.el.title.hidden = true;
    this.el.hud.hidden = false;
    this.setObjective(`Find ${GAME.samplesNeeded} samples`);
  },

  setObjective(text) {
    this.el.objective.textContent = text;
  },

  toast(text) {
    const d = document.createElement('div');
    d.className = 'toast';
    d.textContent = text;
    this.el.toastWrap.appendChild(d);
    setTimeout(() => d.classList.add('out'), 2200);
    setTimeout(() => d.remove(), 2900);
  },

  damageFlash() {
    const f = this.el.flash;
    f.classList.remove('hit');
    void f.offsetWidth;        // restart the animation
    f.classList.add('hit');
  },

  showDeath(source) {
    this.el.death.hidden = false;
    this.el.deathLine.textContent = source
      ? `The ${source} got you.`
      : 'The lab got you.';
    if (document.pointerLockElement) document.exitPointerLock();
  },

  showWin() {
    this.el.winScreen.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock();
  },

  togglePause() {
    if (!GAME.started || GAME.over) return;
    GAME.paused = !GAME.paused;
    this.el.pause.hidden = !GAME.paused;
    if (GAME.paused && document.pointerLockElement) document.exitPointerLock();
  },

  update() {
    this.el.samples.textContent = GAME.samples;
    this.el.sampleMax.textContent = GAME.samplesNeeded;
    this.el.healthBar.style.width = clamp(PLAYER.health, 0, 100) + '%';
    this.el.staminaBar.style.width = (GAME.stamina * 100) + '%';
    this.el.batteryBar.style.width = (GAME.battery * 100) + '%';
    this.el.floorLabel.textContent = GAME.floor === 0 ? 'FLOOR 1' : 'FLOOR 2';
    this.el.safeTag.hidden = !GAME.inSafeZone;

    // the screen closes in as the fear rises
    const f = GAME.fear;
    this.el.vignette.style.opacity = (0.35 + f * 0.5).toFixed(3);
    this.el.vignette.style.setProperty('--pulse', (1 + Math.sin(GAME.time * (GAME.heart / 30)) * f * 0.04).toFixed(4));
    document.body.classList.toggle('hurt', PLAYER.health < 35);
  },
};
