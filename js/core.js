'use strict';
// Shared state, math helpers, procedural textures and the audio engine.
// Everything here is generated at runtime so the game ships with no asset downloads.

// ---------------------------------------------------------------- shared state
let renderer, scene, camera, clock;
let composerTarget = null, postScene = null, postCam = null, postMat = null;

const GAME = {
  started: false,
  over: false,
  won: false,
  paused: false,
  time: 0,
  samples: 0,
  samplesNeeded: 6,
  battery: 1,          // flashlight charge, 0..1
  stamina: 1,
  heart: 60,           // bpm-ish, drives the heartbeat thump and the vignette
  fear: 0,             // 0..1, rises near monsters
  floor: 0,            // which storey the player is on
  inSafeZone: true,
  scare: null,         // active jump scare, if any
  seenScares: {},
};

const KEYS = Object.create(null);
const TMP = {
  v1: null, v2: null, v3: null, q1: null, m1: null, box1: null, ray: null,
};

// ---------------------------------------------------------------- math helpers
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const dampTo = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
const randRange = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// Small deterministic RNG so a seeded layout can be reproduced while debugging.
function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------- canvas noise
// Value noise with a few octaves. Used for every surface in the lab so the
// walls and floors never show a flat untextured colour.
function noiseField(w, h, scale, octaves, seed) {
  const rng = makeRng(seed);
  const grid = [];
  let gw = Math.ceil(w / scale) + 2, gh = Math.ceil(h / scale) + 2;
  for (let o = 0; o < octaves; o++) {
    const cells = new Float32Array((gw + 2) * (gh + 2));
    for (let i = 0; i < cells.length; i++) cells[i] = rng();
    grid.push({ cells, gw: gw + 2, gh: gh + 2, scale: scale / Math.pow(2, o) });
    gw = Math.ceil(w / (scale / Math.pow(2, o + 1))) + 2;
    gh = Math.ceil(h / (scale / Math.pow(2, o + 1))) + 2;
  }
  const out = new Float32Array(w * h);
  let amp, total;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      amp = 1; total = 0; let sum = 0;
      for (let o = 0; o < grid.length; o++) {
        const g = grid[o];
        const fx = x / g.scale, fy = y / g.scale;
        const x0 = fx | 0, y0 = fy | 0;
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const i00 = (y0 % g.gh) * g.gw + (x0 % g.gw);
        const i10 = (y0 % g.gh) * g.gw + ((x0 + 1) % g.gw);
        const i01 = ((y0 + 1) % g.gh) * g.gw + (x0 % g.gw);
        const i11 = ((y0 + 1) % g.gh) * g.gw + ((x0 + 1) % g.gw);
        const a = lerp(g.cells[i00], g.cells[i10], sx);
        const b = lerp(g.cells[i01], g.cells[i11], sx);
        sum += lerp(a, b, sy) * amp;
        total += amp;
        amp *= 0.5;
      }
      out[y * w + x] = sum / total;
    }
  }
  return out;
}

function newCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

// Turn a height field into a normal map texture. This is what sells the
// close-up detail: flat geometry still catches the flashlight like real grime.
function normalFromHeight(height, size, strength) {
  const c = newCanvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function texFromCanvas(canvas, repeat, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat, repeat);
  if (srgb) t.encoding = THREE.sRGBEncoding;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------- material set
const TEX = {};
const MAT = {};

function buildTextures() {
  // 256 is plenty: every surface tiles, and the normal maps carry the detail.
  const S = 256;

  // --- scuffed lab floor tiles -------------------------------------------
  {
    const c = newCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#9a9c98'; ctx.fillRect(0, 0, S, S);
    const grime = noiseField(S, S, 32, 4, 11);
    const img = ctx.getImageData(0, 0, S, S);
    for (let i = 0; i < S * S; i++) {
      const n = grime[i];
      const v = 150 + n * 55;
      img.data[i * 4] = v * 0.98;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v * 0.94;
    }
    ctx.putImageData(img, 0, 0);
    // grout lines
    const tiles = 2, step = S / tiles;
    ctx.strokeStyle = 'rgba(40,42,44,0.85)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= tiles; i++) {
      ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(S, i * step); ctx.stroke();
    }
    // scuff marks and stains
    for (let i = 0; i < 44; i++) {
      ctx.strokeStyle = `rgba(30,28,26,${randRange(0.04, 0.16)})`;
      ctx.lineWidth = randRange(1, 7);
      ctx.beginPath();
      const x = Math.random() * S, y = Math.random() * S, a = Math.random() * Math.PI * 2, l = randRange(14, 90);
      ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    TEX.floor = texFromCanvas(c, 1, true);

    const hField = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const onGrout = (x % step < 3) || (y % step < 3);
      hField[y * S + x] = (onGrout ? 0.15 : 0.85) + grime[y * S + x] * 0.15;
    }
    TEX.floorNormal = texFromCanvas(normalFromHeight(hField, S, 3.5), 1, false);
  }

  // --- painted concrete wall ---------------------------------------------
  {
    const c = newCanvas(S), ctx = c.getContext('2d');
    const base = noiseField(S, S, 48, 4, 23);
    const fine = noiseField(S, S, 5, 2, 77);
    const img = ctx.createImageData(S, S);
    for (let i = 0; i < S * S; i++) {
      const n = base[i] * 0.75 + fine[i] * 0.25;
      const v = 104 + n * 46;
      img.data[i * 4] = v * 0.97;
      img.data[i * 4 + 1] = v * 0.99;
      img.data[i * 4 + 2] = v * 0.93;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // water streaks running down from the ceiling
    for (let i = 0; i < 16; i++) {
      const x = Math.random() * S, w = randRange(2, 9);
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, `rgba(48,44,38,${randRange(0.18, 0.4)})`);
      g.addColorStop(randRange(0.4, 0.8), 'rgba(60,55,45,0.05)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, w, S);
    }
    TEX.wall = texFromCanvas(c, 1, true);
    const hField = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) hField[i] = fine[i] * 0.7 + base[i] * 0.3;
    TEX.wallNormal = texFromCanvas(normalFromHeight(hField, S, 2.2), 1, false);
  }

  // --- brushed / rusted metal --------------------------------------------
  {
    const c = newCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#6e7276'; ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 1100; i++) {
      ctx.strokeStyle = `rgba(255,255,255,${randRange(0.01, 0.06)})`;
      ctx.lineWidth = randRange(0.5, 2);
      const y = Math.random() * S;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y + randRange(-2, 2)); ctx.stroke();
    }
    const rust = noiseField(S, S, 24, 3, 91);
    const img = ctx.getImageData(0, 0, S, S);
    for (let i = 0; i < S * S; i++) {
      const r = smoothstep(0.58, 0.9, rust[i]);
      img.data[i * 4] = lerp(img.data[i * 4], 122, r);
      img.data[i * 4 + 1] = lerp(img.data[i * 4 + 1], 62, r);
      img.data[i * 4 + 2] = lerp(img.data[i * 4 + 2], 34, r);
    }
    ctx.putImageData(img, 0, 0);
    TEX.metal = texFromCanvas(c, 1, true);
    TEX.metalNormal = texFromCanvas(normalFromHeight(rust, S, 2.0), 1, false);
  }

  // --- ape fur -------------------------------------------------------------
  {
    const c = newCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#231d19'; ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 3800; i++) {
      const x = Math.random() * S, y = Math.random() * S;
      const a = -Math.PI / 2 + randRange(-0.5, 0.5);
      const l = randRange(6, 20);
      const sh = randRange(0.06, 0.3);
      ctx.strokeStyle = `rgba(${(60 * sh * 3) | 0},${(50 * sh * 3) | 0},${(44 * sh * 3) | 0},0.7)`;
      ctx.lineWidth = randRange(0.6, 1.8);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    TEX.fur = texFromCanvas(c, 1, true);
    const h = noiseField(S, S, 4, 2, 55);
    TEX.furNormal = texFromCanvas(normalFromHeight(h, S, 2.6), 1, false);
  }

  // --- bare ape skin (faces, palms, the legless ones) ---------------------
  {
    const c = newCanvas(S), ctx = c.getContext('2d');
    const n = noiseField(S, S, 20, 3, 131);
    const fine = noiseField(S, S, 3, 2, 17);
    const img = ctx.createImageData(S, S);
    for (let i = 0; i < S * S; i++) {
      const v = n[i] * 0.7 + fine[i] * 0.3;
      img.data[i * 4] = 68 + v * 54;
      img.data[i * 4 + 1] = 48 + v * 38;
      img.data[i * 4 + 2] = 44 + v * 34;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    TEX.skin = texFromCanvas(c, 1, true);
    TEX.skinNormal = texFromCanvas(normalFromHeight(fine, S, 2.2), 1, false);
  }
}

function buildMaterials() {
  MAT.floor = new THREE.MeshStandardMaterial({
    map: TEX.floor, normalMap: TEX.floorNormal, roughness: 0.62, metalness: 0.04,
    color: 0x8d9095,
  });
  MAT.floor.normalScale = new THREE.Vector2(0.9, 0.9);

  MAT.wall = new THREE.MeshStandardMaterial({
    map: TEX.wall, normalMap: TEX.wallNormal, roughness: 0.94, metalness: 0.0,
    color: 0x7f8288,
  });

  MAT.ceiling = new THREE.MeshStandardMaterial({
    map: TEX.wall, normalMap: TEX.wallNormal, roughness: 0.96, metalness: 0.0, color: 0x74746f,
  });

  MAT.metal = new THREE.MeshStandardMaterial({
    map: TEX.metal, normalMap: TEX.metalNormal, roughness: 0.42, metalness: 0.85,
  });

  MAT.darkMetal = new THREE.MeshStandardMaterial({
    map: TEX.metal, normalMap: TEX.metalNormal, color: 0x4a4e52, roughness: 0.55, metalness: 0.9,
  });

  MAT.glass = new THREE.MeshStandardMaterial({
    color: 0x9fd4dd, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.22,
    side: THREE.DoubleSide,
  });

  MAT.fluid = new THREE.MeshStandardMaterial({
    color: 0x2f6b56, roughness: 0.15, metalness: 0.0, transparent: true, opacity: 0.55,
  });

  MAT.fur = new THREE.MeshStandardMaterial({
    map: TEX.fur, normalMap: TEX.furNormal, roughness: 0.95, metalness: 0.0,
  });
  MAT.fur.normalScale = new THREE.Vector2(1.4, 1.4);

  MAT.skin = new THREE.MeshStandardMaterial({
    map: TEX.skin, normalMap: TEX.skinNormal, roughness: 0.74, metalness: 0.0,
  });

  MAT.saw = new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: 0.3, metalness: 0.95 });
  MAT.sawBody = new THREE.MeshStandardMaterial({ color: 0xc23a18, roughness: 0.55, metalness: 0.2 });

  MAT.emergency = new THREE.MeshBasicMaterial({ color: 0xff3326 });
  MAT.lampOn = new THREE.MeshBasicMaterial({ color: 0xfff3dd });
  MAT.lampOff = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.6 });
  MAT.safeGlow = new THREE.MeshBasicMaterial({ color: 0x66ffcc });
}

// ---------------------------------------------------------------- audio engine
// Everything is synthesised. No audio files to load, and it means each monster
// can have a voice built from its own parameters.
const AUDIO = {
  ctx: null, master: null, music: null, ready: false,
  _chainsaws: new Set(),
};

function audioInit() {
  if (AUDIO.ready) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  AUDIO.ctx = new Ctx();
  AUDIO.master = AUDIO.ctx.createGain();
  AUDIO.master.gain.value = 0.9;
  AUDIO.master.connect(AUDIO.ctx.destination);
  AUDIO.ready = true;
  ambientBed();
}

function audioResume() {
  if (AUDIO.ctx && AUDIO.ctx.state === 'suspended') AUDIO.ctx.resume();
}

function noiseBuffer(seconds) {
  const ctx = AUDIO.ctx;
  const len = (ctx.sampleRate * seconds) | 0;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// Low rumbling air-handling hum that runs the whole game.
function ambientBed() {
  const ctx = AUDIO.ctx;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(4);
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 160; lp.Q.value = 0.7;
  const g = ctx.createGain(); g.gain.value = 0.055;
  src.connect(lp); lp.connect(g); g.connect(AUDIO.master);
  src.start();

  const drone = ctx.createOscillator();
  drone.type = 'sine'; drone.frequency.value = 42;
  const dg = ctx.createGain(); dg.gain.value = 0.03;
  drone.connect(dg); dg.connect(AUDIO.master);
  drone.start();
  AUDIO.music = { g, dg };
}

function tone(freq, dur, type, vol, slideTo) {
  if (!AUDIO.ready) return;
  const ctx = AUDIO.ctx, t = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol == null ? 0.2 : vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(AUDIO.master);
  o.start(t); o.stop(t + dur + 0.05);
}

function noiseBurst(dur, freq, vol, type) {
  if (!AUDIO.ready) return;
  const ctx = AUDIO.ctx, t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(Math.max(0.2, dur));
  const f = ctx.createBiquadFilter();
  f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = 1.1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol == null ? 0.2 : vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(AUDIO.master);
  src.start(t); src.stop(t + dur + 0.02);
}

// A chainsaw voice: engine pulse + blade whine, pitched per monster so you can
// hear which one is coming down the corridor.
function makeChainsaw(basePitch) {
  if (!AUDIO.ready) return null;
  const ctx = AUDIO.ctx;
  const out = ctx.createGain(); out.gain.value = 0;
  out.connect(AUDIO.master);

  const engine = ctx.createOscillator();
  engine.type = 'sawtooth'; engine.frequency.value = basePitch;
  const eg = ctx.createGain(); eg.gain.value = 0.5;

  const lfo = ctx.createOscillator();
  lfo.type = 'square'; lfo.frequency.value = basePitch * 0.11;
  const lfoG = ctx.createGain(); lfoG.gain.value = basePitch * 0.22;
  lfo.connect(lfoG); lfoG.connect(engine.frequency);

  const whine = ctx.createOscillator();
  whine.type = 'sawtooth'; whine.frequency.value = basePitch * 7.2;
  const wg = ctx.createGain(); wg.gain.value = 0.1;

  const grit = ctx.createBufferSource();
  grit.buffer = noiseBuffer(2); grit.loop = true;
  const gf = ctx.createBiquadFilter();
  gf.type = 'bandpass'; gf.frequency.value = basePitch * 4; gf.Q.value = 0.8;
  const gg = ctx.createGain(); gg.gain.value = 0.25;

  engine.connect(eg); eg.connect(out);
  whine.connect(wg); wg.connect(out);
  grit.connect(gf); gf.connect(gg); gg.connect(out);
  engine.start(); lfo.start(); whine.start(); grit.start();

  const saw = {
    out, engine, lfo, whine,
    set(vol, rev) {
      const t = ctx.currentTime;
      out.gain.setTargetAtTime(vol, t, 0.08);
      engine.frequency.setTargetAtTime(basePitch * (1 + rev * 0.8), t, 0.1);
      whine.frequency.setTargetAtTime(basePitch * 7.2 * (1 + rev * 0.8), t, 0.1);
    },
    stop() {
      try { engine.stop(); lfo.stop(); whine.stop(); grit.stop(); } catch (e) {}
      AUDIO._chainsaws.delete(saw);
    },
  };
  AUDIO._chainsaws.add(saw);
  return saw;
}

const SFX = {
  step(hard) {
    noiseBurst(0.09, hard ? 320 : 180, hard ? 0.1 : 0.06, 'lowpass');
  },
  handPlant() { noiseBurst(0.12, 240, 0.09, 'lowpass'); },
  pickup() { tone(660, 0.1, 'sine', 0.18); setTimeout(() => tone(990, 0.14, 'sine', 0.15), 80); },
  deny() { tone(150, 0.16, 'square', 0.14, 90); },
  elevatorDing() { tone(880, 0.5, 'sine', 0.2); setTimeout(() => tone(660, 0.7, 'sine', 0.16), 140); },
  elevatorHum(on) {
    if (!AUDIO.ready) return;
    if (on && !SFX._hum) {
      const ctx = AUDIO.ctx;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 58;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
      const g = ctx.createGain(); g.gain.value = 0.0;
      o.connect(f); f.connect(g); g.connect(AUDIO.master); o.start();
      g.gain.setTargetAtTime(0.12, ctx.currentTime, 0.2);
      SFX._hum = { o, g };
    } else if (!on && SFX._hum) {
      const { o, g } = SFX._hum;
      g.gain.setTargetAtTime(0, AUDIO.ctx.currentTime, 0.2);
      setTimeout(() => { try { o.stop(); } catch (e) {} }, 600);
      SFX._hum = null;
    }
  },
  doorRattle() { noiseBurst(0.3, 420, 0.12, 'bandpass'); },
  heartbeat(intensity) {
    tone(54, 0.14, 'sine', 0.1 + intensity * 0.22, 36);
    setTimeout(() => tone(48, 0.12, 'sine', 0.07 + intensity * 0.16, 32), 150);
  },
  // Each monster screams with its own formant so they are distinguishable.
  screech(pitch, len) {
    if (!AUDIO.ready) return;
    const ctx = AUDIO.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(pitch * 2.4, t);
    o.frequency.exponentialRampToValueAtTime(pitch * 0.6, t + len);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = pitch * 3; f.Q.value = 3.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.45, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(f); f.connect(g); g.connect(AUDIO.master);
    o.start(t); o.stop(t + len + 0.05);
    noiseBurst(len * 0.8, pitch * 4, 0.28, 'bandpass');
  },
  stinger() {
    // The orchestral-hit style sting that lands with a jump scare.
    if (!AUDIO.ready) return;
    const ctx = AUDIO.ctx, t = ctx.currentTime;
    [55, 82.5, 110, 164].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i > 1 ? 'sawtooth' : 'square';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(g); g.connect(AUDIO.master);
      o.start(t); o.stop(t + 1.7);
    });
    noiseBurst(0.9, 1800, 0.4, 'highpass');
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.2), i * 140));
  },
};
