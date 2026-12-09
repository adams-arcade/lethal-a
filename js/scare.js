'use strict';
// Jump scares.
//
// Each monster has its own scare. If Asher has dropped a video into videos/
// for that monster, the game cuts to his video full screen. If there is no
// video (or it will not play), it falls back to a built-in 3D scare so the
// game is never broken by a missing file.

const SCARES = {
  manifest: null,
  available: {},        // type -> url that actually loaded
  videoEl: null,
  scene: null,
  cam: null,
  heads: {},            // type -> prebuilt head for the fallback
  active: null,
};

// ---------------------------------------------------------------- loading
async function loadScares() {
  try {
    const res = await fetch('videos/manifest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('no manifest');
    SCARES.manifest = await res.json();
  } catch (e) {
    SCARES.manifest = null;
    console.info('[lethal-a] No videos/manifest.json — using the built-in scares.');
    return;
  }

  const entries = Object.entries(SCARES.manifest.scares || {});
  const missing = [];
  await Promise.all(entries.map(async ([type, file]) => {
    if (!file) return;
    const url = 'videos/' + file;
    try {
      const head = await fetch(url, { method: 'HEAD' });
      if (head.ok) SCARES.available[type] = url;
      else missing.push(file);
    } catch (e) { missing.push(file); }
  }));

  const n = Object.keys(SCARES.available).length;
  console.info(
    `[lethal-a] Scare videos: ${n} found` +
    (missing.length
      ? `, ${missing.length} not added yet (${missing.join(', ')}). ` +
        'Those 404s above are expected — each one falls back to the built-in 3D scare. ' +
        'See videos/README.md to add your own.'
      : '.')
  );
}

// ---------------------------------------------------------------- fallback
function buildScareScene() {
  SCARES.scene = new THREE.Scene();
  SCARES.cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 20);
  SCARES.cam.position.set(0, 0, 2.6);

  const key = new THREE.PointLight(0xffd9b0, 2.4, 14, 1.3);
  key.position.set(0.8, 0.9, 2.4);
  SCARES.scene.add(key);
  const rim = new THREE.PointLight(0xff2a1a, 1.6, 12, 1.3);
  rim.position.set(-1.7, 0.2, 0.9);
  SCARES.scene.add(rim);
  SCARES.scene.add(new THREE.AmbientLight(0x2a1c1c, 1.1));
}

function scareHeadFor(type) {
  if (SCARES.heads[type]) return SCARES.heads[type];
  const def = APE_TYPES[type];
  const model = buildApe(def);
  // Lift just the head and shoulders out of the full body.
  const head = model.head;
  model.group.remove(head);
  head.position.set(0, 0, 0);
  const holder = new THREE.Group();
  holder.add(head);
  holder.scale.setScalar(1.7 / def.scale);
  head.position.y = -0.04;
  holder.visible = false;
  SCARES.scene.add(holder);
  SCARES.heads[type] = { holder, head, jaw: model.jaw, eyes: model.eyes, def };
  return SCARES.heads[type];
}

// ---------------------------------------------------------------- trigger
function triggerJumpScare(monster) {
  if (GAME.scare) return;
  const type = monster.type;
  GAME.seenScares[type] = true;

  SFX.stinger();
  SFX.screech(monster.def.pitch, 0.9);
  shakeCamera(1.4);

  const url = SCARES.available[type] || SCARES.available.generic;
  if (url && SCARES.videoEl) {
    startVideoScare(url, monster);
  } else {
    startFallbackScare(monster);
  }
}

function startVideoScare(url, monster) {
  const v = SCARES.videoEl;
  GAME.scare = { kind: 'video', t: 0, monster, max: 8 };
  v.src = url;
  v.currentTime = 0;
  v.hidden = false;
  v.classList.add('on');
  const bail = () => {
    if (!GAME.scare || GAME.scare.kind !== 'video') return;
    console.warn(`[lethal-a] Could not play ${url}; using the built-in scare.`);
    endScare();
    startFallbackScare(monster);
  };
  v.onerror = bail;
  const p = v.play();
  if (p && p.catch) p.catch(bail);   // autoplay refused, or codec unsupported
}

function startFallbackScare(monster) {
  const rec = scareHeadFor(monster.type);
  rec.holder.visible = true;
  rec.holder.position.set(0, 0, -1.2);
  rec.holder.rotation.set(0, 0, 0);
  GAME.scare = { kind: 'fallback', t: 0, monster, rec, max: 1.9 };
}

function endScare() {
  const s = GAME.scare;
  if (!s) return;
  if (s.kind === 'video' && SCARES.videoEl) {
    SCARES.videoEl.pause();
    SCARES.videoEl.classList.remove('on');
    SCARES.videoEl.hidden = true;
    SCARES.videoEl.onerror = null;
    SCARES.videoEl.removeAttribute('src');
    SCARES.videoEl.load();
  }
  if (s.kind === 'fallback' && s.rec) s.rec.holder.visible = false;
  GAME.scare = null;
  if (PLAYER.health <= 0) killPlayer(s.monster ? s.monster.def.name : 'the lab');
}

function updateScare(dt) {
  const s = GAME.scare;
  if (!s) return;
  s.t += dt;

  if (s.kind === 'fallback') {
    const k = s.t / s.max;
    // rushes in, then holds and shakes
    const z = lerp(-5.0, 0.78, smoothstep(0, 0.42, k));
    s.rec.holder.position.set(
      Math.sin(s.t * 31) * 0.05 * k,
      0.2 + Math.sin(s.t * 27) * 0.05 * k,
      z
    );
    s.rec.holder.rotation.z = Math.sin(s.t * 23) * 0.08;
    s.rec.holder.rotation.y = Math.sin(s.t * 9) * 0.12;
    s.rec.jaw.rotation.x = 0.4 + Math.abs(Math.sin(s.t * 18)) * 0.5;
    for (const e of s.rec.eyes) e.material.color.setRGB(1, 0.15, 0.1);
    if (s.t >= s.max) endScare();
    return;
  }

  // video
  const v = SCARES.videoEl;
  if (!v || v.ended || s.t >= s.max) endScare();
}

function renderScare() {
  const s = GAME.scare;
  if (!s || s.kind !== 'fallback') return false;
  renderer.autoClear = true;
  renderer.setRenderTarget(null);
  renderer.render(SCARES.scene, SCARES.cam);
  return true;
}

function resizeScare() {
  if (!SCARES.cam) return;
  SCARES.cam.aspect = innerWidth / innerHeight;
  SCARES.cam.updateProjectionMatrix();
}
