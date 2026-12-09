'use strict';
// You: an ape with no legs who walks on his arms.
// First person, with both arms visible swinging down and planting as you move.

const PLAYER = {
  pos: new THREE.Vector3(-24, 0, 14),
  vel: new THREE.Vector3(),
  yaw: Math.PI,            // facing out of the safe zone
  pitch: 0,
  onGround: true,
  floor: 0,
  health: 100,
  radius: 0.42,
  eye: 0.95,               // low, because he is walking on his hands
  eyeBob: 0,
  gait: 0,                 // arm-walk phase
  speed: 0,
  sprinting: false,
  lungeCooldown: 0,
  torch: null,
  torchOn: true,
  rig: null,
  armL: null, armR: null,
  lastPlant: 0,
  invuln: 0,
  dead: false,
};

const GRAVITY = 20;
const WALK = 3.1;
const SPRINT = 5.9;

// ---------------------------------------------------------------- view model
// Two long ape arms seen from inside the head. They reach down and forward,
// plant on the floor, and push the body along.
function buildArm(side) {
  const g = new THREE.Group();

  const upper = new THREE.Mesh(
    new THREE.CylinderGeometry(0.125, 0.15, 0.68, 12),
    MAT.fur
  );
  upper.position.y = -0.34;
  g.add(upper);

  const elbow = new THREE.Group();
  elbow.position.y = -0.68;
  g.add(elbow);

  const fore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.14, 0.66, 12),
    MAT.fur
  );
  fore.position.y = -0.33;
  elbow.add(fore);

  const wrist = new THREE.Group();
  wrist.position.y = -0.66;
  elbow.add(wrist);

  // a big flat knuckle-walking hand
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, 0.3), MAT.skin);
  palm.position.set(0, -0.06, 0.02);
  wrist.add(palm);
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.09, 0.16), MAT.skin);
    f.position.set(-0.09 + i * 0.06, -0.08, 0.2);
    f.rotation.x = -0.5;
    wrist.add(f);
  }
  const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.13), MAT.skin);
  thumb.position.set(side * 0.14, -0.07, 0.02);
  thumb.rotation.z = side * 0.6;
  wrist.add(thumb);

  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
  return { group: g, elbow, wrist, side };
}

function buildPlayerRig() {
  const rig = new THREE.Group();
  camera.add(rig);

  PLAYER.armL = buildArm(-1);
  PLAYER.armR = buildArm(1);
  PLAYER.armL.group.position.set(-0.40, -0.30, -0.46);
  PLAYER.armR.group.position.set(0.40, -0.30, -0.46);
  rig.add(PLAYER.armL.group);
  rig.add(PLAYER.armR.group);

  // the player's own chest and shoulders, just in view when looking down
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), MAT.fur);
  chest.position.set(0, -0.55, -0.12);
  chest.scale.set(1.2, 0.75, 0.9);
  rig.add(chest);

  // Short-range fill so your own arms are lit by the lamp's spill. The range
  // is small enough that it does not light the room for you.
  const fill = new THREE.PointLight(0xffe9c8, 0.8, 3.0, 2);
  fill.position.set(0, -0.1, -0.35);
  rig.add(fill);
  PLAYER.fill = fill;

  PLAYER.rig = rig;

  // flashlight, held in the head because both hands are busy
  const torch = new THREE.SpotLight(0xffeec8, 1.35, 30, Math.PI / 7.5, 0.5, 1.5);
  torch.position.set(0.12, -0.05, 0);
  torch.target.position.set(0, -0.08, -1);
  torch.castShadow = true;
  torch.shadow.mapSize.set(1024, 1024);
  torch.shadow.camera.near = 0.2;
  torch.shadow.camera.far = 34;
  torch.shadow.bias = -0.0015;
  camera.add(torch);
  camera.add(torch.target);
  PLAYER.torch = torch;
}

// ---------------------------------------------------------------- collision
function groundAt(pos, curY) {
  const s = PLAN.shaft;
  const inShaft = pos.x > s.x0 + 0.2 && pos.x < s.x1 - 0.2 && pos.z > s.z0 + 0.2 && pos.z < s.z1 - 0.2;
  if (inShaft) {
    const e = LAB.elevator;
    if (e && curY >= e.y - 0.35) return e.y;
    return 0;
  }
  // otherwise the nearest storey slab at or below the player
  let best = 0;
  for (const y of [0, LAB.STOREY]) {
    if (curY >= y - 0.35 && y > best) best = y;
  }
  return best;
}

// Push the player out of any wall or prop they have ended up inside.
// Axis-by-axis so sliding along a wall feels right.
function resolveCollisions(pos, radius, height) {
  const lo = new THREE.Vector3(), hi = new THREE.Vector3();
  for (let iter = 0; iter < 3; iter++) {
    let hit = false;
    lo.set(pos.x - radius, pos.y + 0.12, pos.z - radius);
    hi.set(pos.x + radius, pos.y + height, pos.z + radius);
    for (const c of LAB.colliders) {
      const b = c.box;
      if (hi.x <= b.min.x || lo.x >= b.max.x) continue;
      if (hi.y <= b.min.y || lo.y >= b.max.y) continue;
      if (hi.z <= b.min.z || lo.z >= b.max.z) continue;
      // overlap on each axis; resolve along the shallowest
      const ox = Math.min(hi.x - b.min.x, b.max.x - lo.x);
      const oz = Math.min(hi.z - b.min.z, b.max.z - lo.z);
      if (ox < oz) {
        pos.x += (pos.x < (b.min.x + b.max.x) / 2) ? -ox : ox;
      } else {
        pos.z += (pos.z < (b.min.z + b.max.z) / 2) ? -oz : oz;
      }
      hit = true;
      lo.set(pos.x - radius, pos.y + 0.12, pos.z - radius);
      hi.set(pos.x + radius, pos.y + height, pos.z + radius);
    }
    if (!hit) break;
  }
}

// ---------------------------------------------------------------- update
function updatePlayer(dt) {
  if (GAME.scare || PLAYER.dead) return;

  // --- look -------------------------------------------------------------
  PLAYER.yaw -= INPUT.lookX * dt;
  PLAYER.pitch -= INPUT.lookY * dt;
  PLAYER.pitch = clamp(PLAYER.pitch, -1.2, 1.1);
  INPUT.lookX = dampTo(INPUT.lookX, 0, 22, dt);
  INPUT.lookY = dampTo(INPUT.lookY, 0, 22, dt);

  // --- movement input ---------------------------------------------------
  let mx = INPUT.moveX, mz = INPUT.moveY;
  const mag = Math.hypot(mx, mz);
  if (mag > 1) { mx /= mag; mz /= mag; }

  const wantSprint = INPUT.sprint && mag > 0.1 && GAME.stamina > 0.03;
  PLAYER.sprinting = wantSprint;
  const target = (wantSprint ? SPRINT : WALK) * Math.min(1, mag);

  GAME.stamina = clamp(
    GAME.stamina + (wantSprint ? -dt * 0.26 : dt * 0.18),
    0, 1
  );

  const sin = Math.sin(PLAYER.yaw), cos = Math.cos(PLAYER.yaw);
  const dirX = mx * cos - mz * sin;
  const dirZ = mx * sin + mz * cos;

  const accel = PLAYER.onGround ? 14 : 3;
  PLAYER.vel.x = dampTo(PLAYER.vel.x, dirX * target, accel, dt);
  PLAYER.vel.z = dampTo(PLAYER.vel.z, dirZ * target, accel, dt);

  // --- gravity and ground ----------------------------------------------
  PLAYER.vel.y -= GRAVITY * dt;
  PLAYER.pos.x += PLAYER.vel.x * dt;
  PLAYER.pos.z += PLAYER.vel.z * dt;
  PLAYER.pos.y += PLAYER.vel.y * dt;

  const g = groundAt(PLAYER.pos, PLAYER.pos.y);
  if (PLAYER.pos.y <= g) {
    if (!PLAYER.onGround && PLAYER.vel.y < -7) {
      PLAYER.health -= clamp((-PLAYER.vel.y - 7) * 4, 0, 45);
      SFX.step(true);
      shakeCamera(0.5);
    }
    PLAYER.pos.y = g;
    PLAYER.vel.y = 0;
    PLAYER.onGround = true;
  } else {
    PLAYER.onGround = false;
  }

  resolveCollisions(PLAYER.pos, PLAYER.radius, 1.35);

  PLAYER.floor = PLAYER.pos.y > LAB.STOREY * 0.5 ? 1 : 0;
  GAME.floor = PLAYER.floor;
  GAME.inSafeZone = inSafeZone(PLAYER.pos);

  // --- the arm-walk gait -------------------------------------------------
  PLAYER.speed = Math.hypot(PLAYER.vel.x, PLAYER.vel.z);
  const gaitRate = PLAYER.speed * (PLAYER.sprinting ? 1.5 : 1.75);
  PLAYER.gait += gaitRate * dt;

  // each half-cycle is one hand hitting the floor
  const plantIdx = Math.floor(PLAYER.gait / Math.PI);
  if (plantIdx !== PLAYER.lastPlant && PLAYER.speed > 0.6 && PLAYER.onGround) {
    PLAYER.lastPlant = plantIdx;
    SFX.handPlant();
  }

  animateArms(dt);

  // --- camera ------------------------------------------------------------
  // The body rocks side to side: he is swinging between two arms, not walking.
  const bobAmt = clamp(PLAYER.speed / SPRINT, 0, 1);
  const bobY = Math.abs(Math.sin(PLAYER.gait)) * 0.075 * bobAmt;
  const bobX = Math.sin(PLAYER.gait) * 0.055 * bobAmt;
  PLAYER.eyeBob = dampTo(PLAYER.eyeBob, bobY, 18, dt);

  camera.position.set(
    PLAYER.pos.x + Math.cos(PLAYER.yaw) * bobX,
    PLAYER.pos.y + PLAYER.eye + PLAYER.eyeBob,
    PLAYER.pos.z + Math.sin(PLAYER.yaw) * bobX
  );
  const shake = consumeShake(dt);
  camera.rotation.set(0, 0, 0);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = PLAYER.yaw + shake.y;
  camera.rotation.x = PLAYER.pitch + shake.x;
  camera.rotation.z = Math.sin(PLAYER.gait) * 0.035 * bobAmt + shake.z;

  // --- flashlight ---------------------------------------------------------
  if (PLAYER.torchOn && GAME.battery > 0) {
    GAME.battery = clamp(GAME.battery - dt * 0.006, 0, 1);
    const dying = GAME.battery < 0.18 ? randRange(0.25, 1) : 1;
    PLAYER.torch.intensity = (1.35 + Math.sin(GAME.time * 3) * 0.05) * dying;
    if (PLAYER.fill) PLAYER.fill.intensity = 0.85 * dying;
  } else {
    PLAYER.torch.intensity = 0;
    if (PLAYER.fill) PLAYER.fill.intensity = 0.1;
  }

  // --- fear, heartbeat ----------------------------------------------------
  updateFear(dt);

  if (PLAYER.invuln > 0) PLAYER.invuln -= dt;
  if (PLAYER.health <= 0 && !PLAYER.dead) killPlayer('bled');
}

function animateArms(dt) {
  const amt = clamp(PLAYER.speed / WALK, 0, 1.4);
  const reach = PLAYER.sprinting ? 1.25 : 1;

  const setArm = (arm, phase) => {
    const s = Math.sin(phase), c = Math.cos(phase);
    // Positive X rotation swings the arm forward, into the lower third of the
    // frame. The range is tuned so the hand arcs up into view on the reach and
    // drops just out of frame as it plants and the body swings over it.
    arm.group.rotation.x = 1.02 + s * 0.26 * amt * reach;
    // splayed outwards, and lifting on the return stroke
    arm.group.rotation.z = arm.side * (0.16 + Math.max(0, c) * 0.14 * amt);
    arm.elbow.rotation.x = 0.1 + Math.max(0, s) * 0.22 * amt;
    arm.wrist.rotation.x = -0.25 + s * 0.2 * amt;
    // idle breathing when still
    if (amt < 0.08) {
      const b = Math.sin(GAME.time * 1.4 + arm.side) * 0.03;
      arm.group.rotation.x += b;
      arm.elbow.rotation.x += b * 0.5;
    }
  };
  setArm(PLAYER.armL, PLAYER.gait);
  setArm(PLAYER.armR, PLAYER.gait + Math.PI);
}

// ---------------------------------------------------------------- fear
function updateFear(dt) {
  let nearest = Infinity;
  for (const m of MONSTERS.list) {
    if (!m.alive) continue;
    if (m.floor !== PLAYER.floor) continue;
    const d = m.pos.distanceTo(PLAYER.pos);
    if (d < nearest) nearest = d;
  }
  const proximity = GAME.inSafeZone ? 0 : clamp(1 - (nearest - 3) / 20, 0, 1);
  GAME.fear = dampTo(GAME.fear, proximity, 2.2, dt);
  GAME.heart = lerp(58, 150, GAME.fear);

  PLAYER._beat = (PLAYER._beat || 0) + dt;
  const interval = 60 / GAME.heart;
  if (PLAYER._beat >= interval) {
    PLAYER._beat = 0;
    if (GAME.fear > 0.12) SFX.heartbeat(GAME.fear);
  }
}

// ---------------------------------------------------------------- camera shake
let SHAKE = 0;
function shakeCamera(amount) { SHAKE = Math.min(1.4, SHAKE + amount); }
function consumeShake(dt) {
  if (SHAKE <= 0.0001) return { x: 0, y: 0, z: 0 };
  const t = GAME.time * 47;
  const s = SHAKE;
  SHAKE = Math.max(0, SHAKE - dt * 2.4);
  return {
    x: Math.sin(t * 1.1) * 0.045 * s,
    y: Math.sin(t * 0.83) * 0.05 * s,
    z: Math.sin(t * 1.7) * 0.06 * s,
  };
}

// ---------------------------------------------------------------- damage
function hurtPlayer(amount, source) {
  if (PLAYER.invuln > 0 || PLAYER.dead || GAME.inSafeZone) return;
  PLAYER.health -= amount;
  PLAYER.invuln = 0.6;
  shakeCamera(0.8);
  UI.damageFlash();
  noiseBurst(0.25, 300, 0.3, 'lowpass');
  if (PLAYER.health <= 0) killPlayer(source);
}

function killPlayer(source) {
  if (PLAYER.dead) return;
  PLAYER.dead = true;
  GAME.over = true;
  SFX.elevatorHum(false);
  for (const s of AUDIO._chainsaws) s.set(0, 0);
  UI.showDeath(source);
}

// ---------------------------------------------------------------- interaction
function interactRay() {
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const origin = camera.position.clone();
  return { origin, dir };
}

function tryInteract() {
  const { origin, dir } = interactRay();

  // pick up a sample
  for (const s of LAB.samples) {
    if (s.taken) continue;
    const to = s.group.position.clone().sub(origin);
    const dist = to.length();
    if (dist > 3.2) continue;
    if (to.normalize().dot(dir) < 0.75) continue;
    s.taken = true;
    LAB.root.remove(s.group);
    GAME.samples++;
    SFX.pickup();
    UI.toast(`SAMPLE ${GAME.samples}/${GAME.samplesNeeded}`);
    if (GAME.samples >= GAME.samplesNeeded) {
      UI.toast('ALL SAMPLES — GET BACK TO THE SAFE ZONE');
      UI.setObjective('Return to the SAFE ZONE');
    }
    return true;
  }

  // elevator: call it, or send it to the other floor from inside
  const e = LAB.elevator;
  if (e) {
    const carCentre = new THREE.Vector3(e.cx, e.y + 1.2, e.cz);
    if (origin.distanceTo(carCentre) < 5.5) {
      if (e.inside(PLAYER.pos)) {
        const dest = PLAYER.floor === 0 ? 1 : 0;
        if (e.call(dest)) { UI.toast(dest === 1 ? 'GOING UP' : 'GOING DOWN'); return true; }
      } else {
        if (e.call(PLAYER.floor)) { UI.toast('ELEVATOR CALLED'); return true; }
      }
      SFX.deny();
      return false;
    }
  }
  return false;
}

// Riding the elevator: the car carries the player with it.
function carryWithElevator(dt, prevCarY) {
  const e = LAB.elevator;
  if (!e) return;
  if (e.inside(PLAYER.pos) && PLAYER.onGround) {
    PLAYER.pos.y += (e.y - prevCarY);
  }
}

function respawnInSafeZone() {
  const r = LAB.safeRect;
  PLAYER.pos.set((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2 + 3);
  PLAYER.vel.set(0, 0, 0);
  PLAYER.health = 100;
  PLAYER.dead = false;
  PLAYER.invuln = 2;
  GAME.over = false;
  GAME.fear = 0;
}
