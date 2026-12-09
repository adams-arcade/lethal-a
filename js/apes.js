'use strict';
// The monsters. Every one is an ape; what changes is whether it has legs and
// what is bolted to its arms.

const APE_TYPES = {
  runner: {
    name: 'RUNNER',
    legs: true, saw: 'none',
    fur: 0x3a2f26, skin: 0x5c4336,
    scale: 1.0, speed: 3.6, chaseSpeed: 5.4, damage: 18,
    sight: 20, pitch: 170, scare: 'runner',
    blurb: 'An ape with legs. It runs.',
  },
  crawler: {
    name: 'CRAWLER',
    legs: false, saw: 'none',
    fur: 0x241d19, skin: 0x4a3a33,
    scale: 1.05, speed: 2.4, chaseSpeed: 4.4, damage: 22,
    sight: 14, pitch: 120, scare: 'crawler',
    blurb: 'No legs. It drags itself on its arms, like you.',
  },
  butcher: {
    name: 'BUTCHER',
    legs: true, saw: 'held',
    fur: 0x45352a, skin: 0x6b4d3c,
    scale: 1.12, speed: 2.9, chaseSpeed: 4.6, damage: 34,
    sight: 18, pitch: 95, scare: 'butcher',
    blurb: 'Carries a chainsaw in one hand.',
  },
  armsaw: {
    name: 'ARMSAW',
    legs: true, saw: 'arm',
    fur: 0x2e2621, skin: 0x55403a,
    scale: 1.28, speed: 2.6, chaseSpeed: 4.2, damage: 42,
    sight: 17, pitch: 70, scare: 'armsaw',
    blurb: 'Chainsaws where its forearms should be.',
  },
  handsaw: {
    name: 'HANDSAW',
    legs: false, saw: 'hands',
    fur: 0x1f1a17, skin: 0x443730,
    scale: 1.0, speed: 3.0, chaseSpeed: 5.0, damage: 38,
    sight: 16, pitch: 135, scare: 'handsaw',
    blurb: 'No legs, and a chainsaw bolted through each hand.',
  },
};

const MONSTERS = {
  list: [],
  relocateTimer: 18,
};

// ---------------------------------------------------------------- chainsaw
function buildChainsaw(scale) {
  const g = new THREE.Group();
  const s = scale || 1;

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3 * s, 0.26 * s, 0.5 * s), MAT.sawBody);
  body.position.set(0, 0, -0.1 * s);
  g.add(body);

  const grip = new THREE.Mesh(new THREE.TorusGeometry(0.13 * s, 0.028 * s, 6, 12), MAT.darkMetal);
  grip.rotation.y = Math.PI / 2;
  grip.position.set(0, 0.04 * s, -0.08 * s);
  g.add(grip);

  // the bar
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07 * s, 0.2 * s, 1.15 * s), MAT.saw);
  bar.position.set(0, 0, 0.7 * s);
  g.add(bar);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * s, 0.07 * s, 0.09 * s, 10), MAT.saw);
  tip.rotation.z = Math.PI / 2;
  tip.position.set(0, 0, 1.26 * s);
  g.add(tip);

  // teeth that run around the bar
  const teeth = [];
  const TEETH = 16;
  for (let i = 0; i < TEETH; i++) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.045 * s, 0.06 * s, 0.09 * s), MAT.saw);
    g.add(t);
    teeth.push(t);
  }

  const smoke = new THREE.PointLight(0xff7733, 0, 3, 2);
  smoke.position.set(0, 0, 1.0 * s);
  g.add(smoke);

  g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });

  return {
    group: g, teeth, smoke, s,
    chain: 0,
    update(dt, rev) {
      this.chain += dt * (6 + rev * 34);
      const barLen = 1.15 * this.s, barStart = 0.13 * this.s;
      const perim = (barLen * 2) + 0.28 * this.s;
      for (let i = 0; i < this.teeth.length; i++) {
        let p = ((this.chain * 0.9) + (i / this.teeth.length) * perim) % perim;
        const t = this.teeth[i];
        if (p < barLen) {
          t.position.set(0, 0.11 * this.s, barStart + p);
        } else if (p < barLen + 0.14 * this.s) {
          const a = (p - barLen) / (0.14 * this.s) * Math.PI;
          t.position.set(0, 0.11 * this.s * Math.cos(a), barStart + barLen + 0.07 * this.s * Math.sin(a));
        } else if (p < barLen * 2 + 0.14 * this.s) {
          const q = p - barLen - 0.14 * this.s;
          t.position.set(0, -0.11 * this.s, barStart + barLen - q);
        } else {
          t.position.set(0, -0.11 * this.s, barStart);
        }
      }
      this.smoke.intensity = rev * 0.8;
    },
  };
}

// ---------------------------------------------------------------- ape model
function buildApe(def) {
  const S = def.scale;
  const g = new THREE.Group();

  const furMat = MAT.fur.clone();
  furMat.color = new THREE.Color(def.fur);
  const skinMat = MAT.skin.clone();
  skinMat.color = new THREE.Color(def.skin);

  // torso
  const hipY = def.legs ? 0.95 * S : 0.42 * S;
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.52 * S, 18, 14), furMat);
  torso.position.y = hipY + 0.42 * S;
  torso.scale.set(1.05, 1.15, 0.85);
  g.add(torso);

  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.46 * S, 16, 12), furMat);
  shoulders.position.y = hipY + 0.86 * S;
  shoulders.scale.set(1.5, 0.75, 0.9);
  g.add(shoulders);

  // head
  const head = new THREE.Group();
  head.position.y = hipY + 1.22 * S;
  g.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.28 * S, 18, 14), furMat);
  skull.scale.set(1, 1.05, 0.95);
  head.add(skull);

  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.46 * S, 0.1 * S, 0.14 * S), furMat);
  brow.position.set(0, 0.145 * S, 0.225 * S);
  head.add(brow);

  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.3 * S, 0.24 * S, 0.26 * S), skinMat);
  muzzle.position.set(0, -0.11 * S, 0.28 * S);
  head.add(muzzle);

  // nostrils, so the muzzle is not a blank slab up close in a jump scare
  const nostrilMat = new THREE.MeshStandardMaterial({ color: 0x140d0b, roughness: 0.6 });
  for (const sx of [-1, 1]) {
    const n = new THREE.Mesh(new THREE.BoxGeometry(0.045 * S, 0.055 * S, 0.03 * S), nostrilMat);
    n.position.set(sx * 0.055 * S, -0.055 * S, 0.415 * S);
    head.add(n);
  }

  const jaw = new THREE.Group();
  jaw.position.set(0, -0.14 * S, 0.18 * S);
  head.add(jaw);
  const jawMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28 * S, 0.1 * S, 0.24 * S), skinMat);
  jawMesh.position.set(0, -0.04 * S, 0.1 * S);
  jaw.add(jawMesh);

  // teeth, upper and lower
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xe8e2cf, roughness: 0.35 });
  for (let i = 0; i < 6; i++) {
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.022 * S, 0.075 * S, 5), toothMat);
    t.position.set(-0.1 * S + i * 0.04 * S, -0.205 * S, 0.33 * S);
    t.rotation.x = Math.PI;
    head.add(t);
    const b = new THREE.Mesh(new THREE.ConeGeometry(0.02 * S, 0.06 * S, 5), toothMat);
    b.position.set(-0.1 * S + i * 0.04 * S, 0.02 * S, 0.2 * S);
    jaw.add(b);
  }

  // eyes that catch the flashlight
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffdd55 });
  const eyes = [];
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.055 * S, 10, 8), eyeMat);
    e.position.set(sx * 0.12 * S, 0.075 * S, 0.265 * S);
    head.add(e);
    eyes.push(e);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.026 * S, 8, 6), new THREE.MeshBasicMaterial({ color: 0x120800 }));
    pupil.position.set(sx * 0.12 * S, 0.075 * S, 0.30 * S);
    head.add(pupil);
  }

  // --- arms --------------------------------------------------------------
  const arms = [];
  const saws = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.44 * S, hipY + 0.86 * S, 0);
    g.add(shoulder);

    const upperLen = 0.62 * S;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * S, 0.16 * S, upperLen, 10), furMat);
    upper.position.y = -upperLen / 2;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -upperLen;
    shoulder.add(elbow);

    const isArmSaw = def.saw === 'arm';
    const foreLen = 0.58 * S;
    if (!isArmSaw) {
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.125 * S, 0.145 * S, foreLen, 10), furMat);
      fore.position.y = -foreLen / 2;
      elbow.add(fore);
    } else {
      // the forearm itself is machinery
      const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * S, 0.12 * S, 0.2 * S, 10), furMat);
      stump.position.y = -0.1 * S;
      elbow.add(stump);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * S, 0.13 * S, 0.09 * S, 12), MAT.darkMetal);
      collar.position.y = -0.21 * S;
      elbow.add(collar);
      // bloody join
      const join = new THREE.Mesh(new THREE.TorusGeometry(0.13 * S, 0.03 * S, 6, 12),
        new THREE.MeshStandardMaterial({ color: 0x5a0d09, roughness: 0.4 }));
      join.rotation.x = Math.PI / 2;
      join.position.y = -0.17 * S;
      elbow.add(join);
    }

    const wrist = new THREE.Group();
    wrist.position.y = isArmSaw ? -0.26 * S : -foreLen;
    elbow.add(wrist);

    if (def.saw !== 'arm') {
      // a hand
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.26 * S, 0.12 * S, 0.3 * S), skinMat);
      palm.position.set(0, -0.07 * S, 0.02 * S);
      wrist.add(palm);
      for (let i = 0; i < 4; i++) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.05 * S, 0.09 * S, 0.17 * S), skinMat);
        f.position.set(-0.09 * S + i * 0.06 * S, -0.09 * S, 0.21 * S);
        f.rotation.x = -0.45;
        wrist.add(f);
      }
    }

    // --- what is attached ------------------------------------------------
    let saw = null;
    // The saw is modelled pointing along +Z. Rotating +90 degrees about X turns
    // that into -Y, which carries on down the arm, away from the body.
    if (def.saw === 'arm') {
      saw = buildChainsaw(S * 0.95);
      saw.group.rotation.x = Math.PI / 2;
      saw.group.position.set(0, -0.06 * S, 0);
      wrist.add(saw.group);
    } else if (def.saw === 'hands') {
      saw = buildChainsaw(S * 0.8);
      // driven straight through the palm, angled a little forward
      saw.group.rotation.x = Math.PI / 2 - 0.35;
      saw.group.position.set(0, -0.12 * S, 0.04 * S);
      wrist.add(saw.group);
      const spike = new THREE.Mesh(new THREE.CylinderGeometry(0.02 * S, 0.02 * S, 0.3 * S, 6), MAT.saw);
      spike.position.set(0, -0.08 * S, 0.02 * S);
      wrist.add(spike);
    } else if (def.saw === 'held' && side === 1) {
      // gripped in the hand, bar pointing forwards past the fingers
      saw = buildChainsaw(S * 0.95);
      saw.group.rotation.x = 0.35;
      saw.group.position.set(0, -0.12 * S, 0.1 * S);
      wrist.add(saw.group);
    }
    if (saw) saws.push(saw);

    arms.push({ shoulder, elbow, wrist, side, saw });
  }

  // --- legs, or the lack of them -----------------------------------------
  const legs = [];
  if (def.legs) {
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.22 * S, hipY, 0);
      g.add(hip);
      const thighLen = 0.5 * S;
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * S, 0.14 * S, thighLen, 10), furMat);
      thigh.position.y = -thighLen / 2;
      hip.add(thigh);
      const knee = new THREE.Group();
      knee.position.y = -thighLen;
      hip.add(knee);
      const shinLen = 0.42 * S;
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * S, 0.1 * S, shinLen, 10), furMat);
      shin.position.y = -shinLen / 2;
      knee.add(shin);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2 * S, 0.09 * S, 0.34 * S), skinMat);
      foot.position.set(0, -shinLen - 0.04 * S, 0.07 * S);
      knee.add(foot);
      legs.push({ hip, knee, side });
    }
  } else {
    // a torn-off stump that drags behind
    const stump = new THREE.Mesh(new THREE.SphereGeometry(0.34 * S, 14, 10), furMat);
    stump.position.set(0, hipY - 0.05 * S, -0.22 * S);
    stump.scale.set(1, 0.7, 1.3);
    g.add(stump);
    const wound = new THREE.Mesh(new THREE.SphereGeometry(0.2 * S, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0x4e0b08, roughness: 0.35 }));
    wound.position.set(0, hipY - 0.1 * S, -0.5 * S);
    wound.scale.set(1, 0.6, 0.5);
    g.add(wound);
  }

  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  return { group: g, head, jaw, eyes, arms, legs, saws, torso, hipY, furMat, skinMat };
}

// ---------------------------------------------------------------- line of sight
function segmentHitsBox(ox, oy, oz, dx, dy, dz, len, box) {
  // slab test along the segment
  let tmin = 0, tmax = len;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  const mn = [box.min.x, box.min.y, box.min.z];
  const mx = [box.max.x, box.max.y, box.max.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-8) {
      if (o[i] < mn[i] || o[i] > mx[i]) return false;
    } else {
      let t1 = (mn[i] - o[i]) / d[i];
      let t2 = (mx[i] - o[i]) / d[i];
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }
  }
  return true;
}

function clearLineOfSight(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.001) return true;
  const nx = dx / len, ny = dy / len, nz = dz / len;
  for (const c of LAB.colliders) {
    if (c.kind === 'prop') continue;       // you cannot hide behind a crate forever
    if (segmentHitsBox(from.x, from.y, from.z, nx, ny, nz, len, c.box)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- spawning
function spawnMonster(typeKey, floor, nodeId) {
  const def = APE_TYPES[typeKey];
  const model = buildApe(def);
  scene.add(model.group);

  // start them well away from the safe zone so the first step out is quiet
  const safeC = LAB.safeRect
    ? new THREE.Vector3((LAB.safeRect.x0 + LAB.safeRect.x1) / 2, 0, (LAB.safeRect.z0 + LAB.safeRect.z1) / 2)
    : new THREE.Vector3();
  const far = LAB.nodes.filter(n =>
    n.floor === floor && !n.safe &&
    (floor !== 0 || Math.hypot(n.pos.x - safeC.x, n.pos.z - safeC.z) > 26));
  const node = nodeId != null
    ? LAB.nodes[nodeId]
    : pick(far.length ? far : LAB.nodes.filter(n => n.floor === floor && !n.safe));
  const m = {
    type: typeKey, def, model,
    pos: node.pos.clone(),
    vel: new THREE.Vector3(),
    yaw: Math.random() * Math.PI * 2,
    floor,
    state: 'patrol',       // patrol | hunt | chase | attack | stunned
    path: null, pathIdx: 0,
    repathIn: 0,
    alive: true,
    gait: Math.random() * 10,
    rev: 0,
    alertness: 0,
    scareCooldown: 4,
    attackCooldown: 0,
    lostTimer: 0,
    lastSeen: new THREE.Vector3(),
    chainsaw: model.saws.length ? makeChainsaw(def.pitch * 0.55) : null,
    speakTimer: randRange(3, 12),
  };
  m.model.group.position.copy(m.pos);
  MONSTERS.list.push(m);
  return m;
}

function spawnAll() {
  // one of each type, plus two extras, split across both floors
  spawnMonster('runner', 0);
  spawnMonster('crawler', 0);
  spawnMonster('butcher', 1);
  spawnMonster('armsaw', 1);
  spawnMonster('handsaw', 0);
  spawnMonster('runner', 1);
}

// ---------------------------------------------------------------- AI
function monsterSense(m, dt) {
  const toPlayer = PLAYER.pos.clone().sub(m.pos);
  const dist = toPlayer.length();
  m.distToPlayer = dist;

  if (GAME.inSafeZone) { m.alertness = dampTo(m.alertness, 0, 1.5, dt); return false; }
  if (PLAYER.floor !== m.floor) { m.alertness = dampTo(m.alertness, 0, 1.0, dt); return false; }

  let detect = 0;

  // sight
  if (dist < m.def.sight) {
    const eye = m.pos.clone(); eye.y += m.model.hipY + 1.2 * m.def.scale;
    const head = PLAYER.pos.clone(); head.y += PLAYER.eye;
    if (clearLineOfSight(eye, head)) {
      const facing = new THREE.Vector3(Math.sin(m.yaw), 0, Math.cos(m.yaw));
      const dir = toPlayer.clone().setY(0).normalize();
      const dot = facing.dot(dir);
      if (dot > 0.1 || dist < 5) {
        detect += (1 - dist / m.def.sight) * (0.5 + dot * 0.5) * 2.4;
        // your flashlight gives you away
        if (PLAYER.torchOn && GAME.battery > 0) detect += 0.9;
      }
    }
  }

  // hearing
  const noise = PLAYER.sprinting ? 11 : (PLAYER.speed > 0.4 ? 5.5 : 1.5);
  if (dist < noise) detect += (1 - dist / noise) * 1.6;

  m.alertness = clamp(m.alertness + (detect > 0 ? detect * dt * 1.6 : -dt * 0.5), 0, 1.6);
  if (detect > 0) m.lastSeen.copy(PLAYER.pos);
  return m.alertness > 0.85;
}

function monsterRepath(m, targetPos) {
  const from = nearestNode(m.pos, m.floor, true);
  const to = nearestNode(targetPos, m.floor, true) || from;
  if (!from || !to) { m.path = null; return; }
  const ids = findPath(from.id, to.id, true);
  m.path = ids;
  m.pathIdx = 0;
}

function monsterSteer(m, dt, speed) {
  if (!m.path || m.pathIdx >= m.path.length) return;
  const node = LAB.nodes[m.path[m.pathIdx]];
  const to = node.pos.clone().sub(m.pos);
  to.y = 0;
  const d = to.length();
  if (d < 1.1) { m.pathIdx++; return; }
  to.normalize();

  m.vel.x = dampTo(m.vel.x, to.x * speed, 7, dt);
  m.vel.z = dampTo(m.vel.z, to.z * speed, 7, dt);

  const wantYaw = Math.atan2(to.x, to.z);
  let diff = wantYaw - m.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  m.yaw += clamp(diff, -4 * dt, 4 * dt);
}

function updateMonster(m, dt) {
  if (!m.alive) return;

  const sees = monsterSense(m, dt);
  m.repathIn -= dt;
  m.attackCooldown -= dt;
  m.scareCooldown -= dt;

  let speed = m.def.speed;

  switch (m.state) {
    case 'patrol': {
      if (sees) {
        m.state = 'chase';
        m.repathIn = 0;
        SFX.screech(m.def.pitch, 0.6);
        UI.toast(`${m.def.name} HAS SEEN YOU`);
      } else if (!m.path || m.pathIdx >= m.path.length) {
        const target = pick(LAB.nodes.filter(n => n.floor === m.floor && !n.safe));
        monsterRepath(m, target.pos);
      }
      break;
    }
    case 'chase': {
      speed = m.def.chaseSpeed;
      if (sees) {
        m.lostTimer = 0;
        if (m.repathIn <= 0) { monsterRepath(m, PLAYER.pos); m.repathIn = 0.45; }
      } else {
        m.lostTimer += dt;
        if (m.lostTimer > 6) { m.state = 'patrol'; m.path = null; }
        else if (m.repathIn <= 0) { monsterRepath(m, m.lastSeen); m.repathIn = 1.2; }
      }
      // close enough to swing
      if (m.distToPlayer < 2.0 && PLAYER.floor === m.floor && !GAME.inSafeZone) {
        if (m.attackCooldown <= 0) {
          m.attackCooldown = 1.4;
          m.swing = 0.001;
          if (m.scareCooldown <= 0 && !GAME.scare) {
            m.scareCooldown = 14;
            triggerJumpScare(m);
          }
          hurtPlayer(m.def.damage, m.def.name);
        }
      }
      break;
    }
  }

  // chasing straight at you when very close, ignoring the waypoints
  if (m.state === 'chase' && sees && m.distToPlayer < 6) {
    const to = PLAYER.pos.clone().sub(m.pos); to.y = 0; to.normalize();
    m.vel.x = dampTo(m.vel.x, to.x * speed, 9, dt);
    m.vel.z = dampTo(m.vel.z, to.z * speed, 9, dt);
    const wantYaw = Math.atan2(to.x, to.z);
    let diff = wantYaw - m.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    m.yaw += clamp(diff, -6 * dt, 6 * dt);
  } else {
    monsterSteer(m, dt, speed);
  }

  // move and collide
  m.pos.x += m.vel.x * dt;
  m.pos.z += m.vel.z * dt;
  m.pos.y = floorY(m.floor);
  resolveCollisions(m.pos, 0.55 * m.def.scale, 1.6);
  // never into the safe zone
  if (inSafeZone(m.pos)) {
    const r = LAB.safeRect;
    m.pos.z = r.z0 - 1.0;
    m.state = 'patrol';
    m.path = null;
  }

  m.model.group.position.copy(m.pos);
  m.model.group.rotation.y = m.yaw;

  animateApe(m, dt);
  updateMonsterAudio(m, dt);
}

function animateApe(m, dt) {
  const spd = Math.hypot(m.vel.x, m.vel.z);
  const amt = clamp(spd / m.def.chaseSpeed, 0, 1);
  m.gait += dt * (m.def.legs ? 5 + amt * 7 : 4 + amt * 8);

  const md = m.model;

  if (md.legs.length) {
    for (const leg of md.legs) {
      const ph = m.gait + (leg.side > 0 ? Math.PI : 0);
      leg.hip.rotation.x = Math.sin(ph) * 0.75 * amt;
      leg.knee.rotation.x = Math.max(0, -Math.cos(ph)) * 0.9 * amt;
    }
    for (const arm of md.arms) {
      const ph = m.gait + (arm.side > 0 ? 0 : Math.PI);
      arm.shoulder.rotation.x = -0.15 + Math.sin(ph) * 0.55 * amt;
      arm.shoulder.rotation.z = arm.side * 0.18;
      arm.elbow.rotation.x = 0.3 + Math.max(0, Math.sin(ph)) * 0.4;
    }
  } else {
    // legless: both arms reach forward and haul the body along
    for (const arm of md.arms) {
      const ph = m.gait + (arm.side > 0 ? 0 : Math.PI);
      arm.shoulder.rotation.x = -0.9 + Math.sin(ph) * 0.8 * (0.3 + amt);
      arm.shoulder.rotation.z = arm.side * (0.5 + Math.max(0, Math.cos(ph)) * 0.2);
      arm.elbow.rotation.x = 0.7 - Math.max(0, Math.sin(ph)) * 0.5;
    }
    // the body lurches with each haul
    md.group.position.y = m.pos.y + Math.abs(Math.sin(m.gait)) * 0.1 * amt;
    md.group.rotation.z = Math.sin(m.gait) * 0.08 * amt;
  }

  // attack swing
  if (m.swing != null) {
    m.swing += dt * 4;
    if (m.swing > 1) { m.swing = null; }
    else {
      const s = Math.sin(m.swing * Math.PI);
      const arm = md.arms[md.arms.length - 1];
      arm.shoulder.rotation.x = -1.6 * s;
      arm.elbow.rotation.x = 0.2;
    }
  }

  // jaw and eyes react to the hunt
  const rage = m.state === 'chase' ? 1 : 0.15;
  md.jaw.rotation.x = 0.1 + Math.abs(Math.sin(m.gait * 0.6)) * 0.45 * rage;
  const glow = m.state === 'chase' ? 1 : 0.45;
  for (const e of md.eyes) e.material.color.setRGB(glow, glow * 0.82, glow * 0.25);

  // head tracks you once it is hunting
  if (m.state === 'chase' && m.distToPlayer < 14) {
    const to = PLAYER.pos.clone().sub(m.pos);
    const want = Math.atan2(to.x, to.z) - m.yaw;
    md.head.rotation.y = clamp(want, -0.9, 0.9);
    md.head.rotation.x = clamp(-Math.atan2(PLAYER.pos.y + 1 - (m.pos.y + md.hipY + 1.2), m.distToPlayer), -0.5, 0.5);
  } else {
    md.head.rotation.y = Math.sin(GAME.time * 0.6 + m.gait * 0.1) * 0.35;
    md.head.rotation.x = dampTo(md.head.rotation.x, 0, 3, dt);
  }

  // chainsaws
  const rev = m.state === 'chase' ? clamp(1 - m.distToPlayer / 16, 0.3, 1) : 0.22;
  m.rev = dampTo(m.rev, rev, 3, dt);
  for (const saw of md.saws) saw.update(dt, m.rev);
}

function updateMonsterAudio(m, dt) {
  if (!AUDIO.ready) return;
  const d = m.floor === PLAYER.floor ? m.distToPlayer : m.distToPlayer + 25;
  const falloff = clamp(1 - d / 28, 0, 1);

  if (m.chainsaw) {
    m.chainsaw.set(falloff * falloff * 0.34 * (0.4 + m.rev * 0.6), m.rev);
  }
  // occasional breathing or growl so you can hear one in the dark
  m.speakTimer -= dt;
  if (m.speakTimer <= 0) {
    m.speakTimer = m.state === 'chase' ? randRange(1.2, 3) : randRange(6, 16);
    if (falloff > 0.08) {
      if (m.state === 'chase') SFX.screech(m.def.pitch, 0.4);
      else noiseBurst(0.5, m.def.pitch * 1.8, 0.08 * falloff, 'bandpass');
    }
  }
}

// Every so often one of them takes the elevator to your floor.
function updateMonsters(dt) {
  for (const m of MONSTERS.list) updateMonster(m, dt);

  MONSTERS.relocateTimer -= dt;
  if (MONSTERS.relocateTimer <= 0) {
    MONSTERS.relocateTimer = randRange(22, 40);
    const wrongFloor = MONSTERS.list.filter(m => m.alive && m.floor !== PLAYER.floor);
    if (wrongFloor.length && !GAME.inSafeZone) {
      const m = pick(wrongFloor);
      // move it to a node on the player's floor, well away from them
      const far = LAB.nodes
        .filter(n => n.floor === PLAYER.floor && !n.safe && n.pos.distanceTo(PLAYER.pos) > 22);
      if (far.length) {
        m.pos.copy(pick(far).pos);
        m.floor = PLAYER.floor;
        m.path = null;
        m.state = 'patrol';
        SFX.elevatorDing();
        UI.toast('THE ELEVATOR MOVED ON ITS OWN');
      }
    }
  }
}
