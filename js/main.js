'use strict';
// Boots the renderer, builds the world, and runs the game loop.

const canvas = document.getElementById('game');

// ---------------------------------------------------------------- post pass
// A single full-screen shader over the rendered frame: lens vignette, grain,
// a little chromatic aberration, and a red pull when you are badly hurt.
// Written by hand so the game needs nothing but the core three.js build.
const POST_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const POST_FRAG = `
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uFear;
uniform float uHurt;
uniform float uScare;
uniform vec2 uRes;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);

  // barrel distortion, stronger as the fear rises
  float k = 0.06 + uFear * 0.10 + uScare * 0.25;
  vec2 duv = uv + c * r2 * k;

  // chromatic aberration splits the channels towards the edges
  float ab = (0.0016 + uFear * 0.004 + uHurt * 0.006 + uScare * 0.012);
  vec3 col;
  col.r = texture2D(tDiffuse, duv + c * ab).r;
  col.g = texture2D(tDiffuse, duv).g;
  col.b = texture2D(tDiffuse, duv - c * ab).b;

  // film grain
  float g = hash(uv * uRes + fract(uTime) * 571.0);
  col += (g - 0.5) * (0.045 + uFear * 0.05 + uScare * 0.12);

  // vignette
  float vig = smoothstep(0.95, 0.25, r2 * (1.6 - uFear * 0.35));
  col *= mix(0.25, 1.0, vig);

  // the walls go red and the colour drains when you are hurt
  float grey = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(grey * 1.15, grey * 0.32, grey * 0.28), uHurt * 0.7);

  // slight lift so true black still shows shape
  col = max(col, vec3(0.004));

  gl_FragColor = vec4(col, 1.0);
}`;

function setupPost() {
  const pr = renderer.getPixelRatio();
  composerTarget = new THREE.WebGLRenderTarget(
    Math.floor(innerWidth * pr), Math.floor(innerHeight * pr),
    { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat }
  );
  composerTarget.texture.encoding = THREE.sRGBEncoding;

  postScene = new THREE.Scene();
  postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  postMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: composerTarget.texture },
      uTime: { value: 0 },
      uFear: { value: 0 },
      uHurt: { value: 0 },
      uScare: { value: 0 },
      uRes: { value: new THREE.Vector2(innerWidth, innerHeight) },
    },
    vertexShader: POST_VERT,
    fragmentShader: POST_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
}

// ---------------------------------------------------------------- boot
async function init() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Classic (non-physical) light falloff: the intensity numbers used across
  // the lab are tuned for this, and it keeps the corridors readable.
  renderer.physicallyCorrectLights = false;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05060a);
  scene.fog = new THREE.FogExp2(0x060710, 0.030);

  camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.04, 240);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  clock = new THREE.Clock();

  UI.init();

  UI.setLoading('Mixing concrete and grime…');
  await nextFrame();
  const t0 = performance.now();
  buildTextures();
  buildMaterials();
  const t1 = performance.now();

  UI.setLoading('Building the lab…');
  await nextFrame();
  buildLab();
  const t2 = performance.now();
  console.info(`[lethal-a] textures ${(t1 - t0) | 0}ms, lab ${(t2 - t1) | 0}ms`);

  UI.setLoading('Waking the apes…');
  await nextFrame();
  buildPlayerRig();
  buildScareScene();
  spawnAll();

  UI.setLoading('Checking for your videos…');
  await loadScares();

  setupPost();
  setupInput(canvas);
  SCARES.videoEl = document.getElementById('scareVideo');

  respawnInSafeZone();

  UI.hideLoading();
  UI.showTitle();
  requestAnimationFrame(loop);
}

// Yield so the loading text can paint. A hidden tab throttles requestAnimationFrame
// to a crawl, so a timeout races it and loading still finishes in the background.
const nextFrame = () => new Promise(r => {
  let done = false;
  const fin = () => { if (!done) { done = true; r(); } };
  requestAnimationFrame(() => setTimeout(fin, 0));
  setTimeout(fin, 120);
});

// ---------------------------------------------------------------- game flow
function startGame() {
  audioInit();
  audioResume();
  GAME.started = true;
  GAME.over = false;
  GAME.paused = false;
  UI.startedUI();
  if (!INPUT.isTouch) canvas.requestPointerLock();
  UI.toast('GET THE SAMPLES. GET BACK HERE.');
}

function restartGame() {
  // put everything back without rebuilding the lab
  for (const s of LAB.samples) {
    if (s.taken) { s.taken = false; LAB.root.add(s.group); }
  }
  GAME.samples = 0;
  GAME.battery = 1;
  GAME.stamina = 1;
  GAME.fear = 0;
  GAME.over = false;
  GAME.won = false;
  GAME.paused = false;
  endScare();

  for (const m of MONSTERS.list) {
    const far = LAB.nodes.filter(n => n.floor === m.floor && !n.safe);
    if (far.length) m.pos.copy(pick(far).pos);
    m.state = 'patrol';
    m.path = null;
    m.alertness = 0;
    m.scareCooldown = 6;
  }
  MONSTERS.relocateTimer = 25;

  const e = LAB.elevator;
  if (e) { e.y = 0; e.targetFloor = 0; e.state = 'open'; e.doorT = 1; }

  respawnInSafeZone();
  UI.el.death.hidden = true;
  UI.el.winScreen.hidden = true;
  UI.setObjective(`Find ${GAME.samplesNeeded} samples`);
  GAME.started = true;
  if (!INPUT.isTouch) canvas.requestPointerLock();
}

function checkWin() {
  if (GAME.won || GAME.over) return;
  if (GAME.samples >= GAME.samplesNeeded && GAME.inSafeZone) {
    GAME.won = true;
    GAME.over = true;
    SFX.win();
    SFX.elevatorHum(false);
    for (const s of AUDIO._chainsaws) s.set(0, 0);
    UI.showWin();
  }
}

// ---------------------------------------------------------------- loop
let lastCarY = 0;

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, clock.getDelta());
  GAME.time += dt;

  if (GAME.started && !GAME.paused) {
    if (GAME.scare) {
      updateScare(dt);
    } else if (!GAME.over) {
      pollKeyboard();
      const prevCarY = lastCarY;
      updateLab(dt, GAME.time);
      carryWithElevator(dt, prevCarY);
      lastCarY = LAB.elevator ? LAB.elevator.y : 0;
      updatePlayer(dt);
      updateMonsters(dt);
      checkWin();
    } else {
      updateLab(dt, GAME.time);
    }
    UI.update();
  } else if (!GAME.started) {
    // slow drift on the title screen so it is not a still image
    updateLab(dt, GAME.time);
    camera.position.set(-24, 1.6, 16);
    camera.rotation.set(0, GAME.time * 0.08 + Math.PI, 0);
  }

  // --- render ------------------------------------------------------------
  if (GAME.scare && GAME.scare.kind === 'fallback') {
    renderScare();
    return;
  }

  postMat.uniforms.uTime.value = GAME.time;
  postMat.uniforms.uFear.value = GAME.fear;
  postMat.uniforms.uHurt.value = clamp(1 - PLAYER.health / 45, 0, 1);
  postMat.uniforms.uScare.value = GAME.scare ? 1 : 0;

  renderer.setRenderTarget(composerTarget);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
}

// ---------------------------------------------------------------- resize
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio();
  if (composerTarget) composerTarget.setSize(Math.floor(innerWidth * pr), Math.floor(innerHeight * pr));
  if (postMat) postMat.uniforms.uRes.value.set(innerWidth, innerHeight);
  resizeScare();
});

addEventListener('visibilitychange', () => {
  if (document.hidden && GAME.started && !GAME.over) {
    GAME.paused = true;
    UI.el.pause.hidden = false;
  }
});

init().catch((err) => {
  console.error(err);
  UI.setLoading('Something went wrong: ' + err.message);
});
