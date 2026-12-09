'use strict';
// The lab: two storeys, a working elevator between them, and the safe zone.
// Also builds the collision boxes and the waypoint graph the monsters path on.

const LAB = {
  root: null,
  colliders: [],      // { box: Box3, kind: 'wall'|'prop'|'door' }
  nodes: [],          // waypoints: { id, pos: Vector3, floor, room, edges: [id], safe: bool }
  rooms: [],
  lights: [],
  flickers: [],
  samples: [],        // the vials you have to collect
  elevator: null,
  doors: [],
  STOREY: 4.6,        // floor-to-floor height
  CEIL: 4.0,          // ceiling height within a storey
  WALL_T: 0.35,
};

function floorY(f) { return f * LAB.STOREY; }

// ---------------------------------------------------------------- primitives
function addCollider(box, kind) {
  LAB.colliders.push({ box, kind: kind || 'wall' });
}

function boxMesh(w, h, d, mat, x, y, z, collide) {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  LAB.root.add(m);
  if (collide !== false) {
    addCollider(new THREE.Box3(
      new THREE.Vector3(x - w / 2, y - h / 2, z - d / 2),
      new THREE.Vector3(x + w / 2, y + h / 2, z + d / 2)
    ), collide === 'prop' ? 'prop' : 'wall');
  }
  return m;
}

// Scale the wall texture to the surface so the tiling reads at a real size.
// Cloning a texture per surface would mean hundreds of uploads to the GPU, so
// repeats are rounded and the resulting material is shared between surfaces.
const TILE_CACHE = new Map();
function tileMat(base, w, h) {
  const rw = Math.max(1, Math.round(w / 4));
  const rh = Math.max(1, Math.round(h / 4));
  const key = base.uuid + ':' + rw + 'x' + rh;
  const hit = TILE_CACHE.get(key);
  if (hit) return hit;

  const m = base.clone();
  if (m.map) { m.map = m.map.clone(); m.map.needsUpdate = true; m.map.repeat.set(rw, rh); }
  if (m.normalMap) { m.normalMap = m.normalMap.clone(); m.normalMap.needsUpdate = true; m.normalMap.repeat.set(rw, rh); }
  TILE_CACHE.set(key, m);
  return m;
}

// A straight wall between two points, with an optional doorway gap in it.
function wall(x1, z1, x2, z2, f, opts) {
  opts = opts || {};
  const t = opts.thickness || LAB.WALL_T;
  const h = opts.height || LAB.CEIL;
  const y = floorY(f) + h / 2;
  const horiz = Math.abs(x2 - x1) > Math.abs(z2 - z1);
  const len = horiz ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;

  if (!opts.door) {
    const w = horiz ? len : t, d = horiz ? t : len;
    boxMesh(w, h, d, tileMat(MAT.wall, len, h), cx, y, cz);
    return;
  }

  // Split into two panels either side of the gap, plus a lintel over it.
  const gapC = opts.door.at;          // along the wall's axis
  const gapW = opts.door.width || 2.6;
  const doorH = opts.door.height || 2.5;
  const a0 = horiz ? Math.min(x1, x2) : Math.min(z1, z2);
  const a1 = horiz ? Math.max(x1, x2) : Math.max(z1, z2);
  const gA = gapC - gapW / 2, gB = gapC + gapW / 2;

  const panel = (p0, p1) => {
    if (p1 - p0 < 0.05) return;
    const c = (p0 + p1) / 2, l = p1 - p0;
    const w = horiz ? l : t, d = horiz ? t : l;
    boxMesh(w, h, d, tileMat(MAT.wall, l, h),
      horiz ? c : cx, y, horiz ? cz : c);
  };
  panel(a0, gA);
  panel(gB, a1);

  // lintel above the opening
  const lh = h - doorH;
  if (lh > 0.05) {
    const w = horiz ? gapW : t, d = horiz ? t : gapW;
    boxMesh(w, lh, d, tileMat(MAT.wall, gapW, lh),
      horiz ? gapC : cx, floorY(f) + doorH + lh / 2, horiz ? cz : gapC);
  }
  // doorframe trim
  const frameMat = MAT.darkMetal;
  const fy = floorY(f) + doorH / 2;
  for (const s of [-1, 1]) {
    const w = horiz ? 0.12 : t + 0.04, d = horiz ? t + 0.04 : 0.12;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, doorH, d), frameMat);
    m.position.set(horiz ? gapC + s * gapW / 2 : cx, fy, horiz ? cz : gapC + s * gapW / 2);
    m.castShadow = true; m.receiveShadow = true;
    LAB.root.add(m);
  }
}

// ---------------------------------------------------------------- floor plan
// Shared by both storeys so the elevator lines up and the nav graph is simple.
const PLAN = {
  minX: -30, maxX: 30, minZ: -22, maxZ: 22,
  corrZ: [-3, 3],          // central east-west corridor
  corrMaxX: 24,            // corridor ends at the elevator lobby
  shaft: { x0: 24, x1: 30, z0: -4, z1: 4 },
  bands: [                 // x ranges for the rooms off the corridor
    { x0: -30, x1: -18 },
    { x0: -18, x1: -6 },
    { x0: -6, x1: 6 },
    { x0: 6, x1: 18 },
    { x0: 18, x1: 30 },
  ],
};

const ROOM_KINDS = [
  // floor 0
  { f: 0, side: 'N', band: 0, kind: 'safe', name: 'SAFE ZONE' },
  { f: 0, side: 'N', band: 1, kind: 'specimen', name: 'Specimen Hold' },
  { f: 0, side: 'N', band: 2, kind: 'surgery', name: 'Surgery' },
  { f: 0, side: 'N', band: 3, kind: 'storage', name: 'Storage' },
  { f: 0, side: 'N', band: 4, kind: 'generator', name: 'Generator Room' },
  { f: 0, side: 'S', band: 0, kind: 'locker', name: 'Locker Room' },
  { f: 0, side: 'S', band: 1, kind: 'lab', name: 'Wet Lab' },
  { f: 0, side: 'S', band: 2, kind: 'server', name: 'Server Room' },
  { f: 0, side: 'S', band: 3, kind: 'specimen', name: 'Containment' },
  { f: 0, side: 'S', band: 4, kind: 'storage', name: 'Loading Bay' },
  // floor 1
  { f: 1, side: 'N', band: 0, kind: 'office', name: 'Records' },
  { f: 1, side: 'N', band: 1, kind: 'lab', name: 'Test Lab A' },
  { f: 1, side: 'N', band: 2, kind: 'specimen', name: 'Gene Vault' },
  { f: 1, side: 'N', band: 3, kind: 'surgery', name: 'Theatre 2' },
  { f: 1, side: 'N', band: 4, kind: 'server', name: 'Mainframe' },
  { f: 1, side: 'S', band: 0, kind: 'storage', name: 'Cold Store' },
  { f: 1, side: 'S', band: 1, kind: 'office', name: 'Observation' },
  { f: 1, side: 'S', band: 2, kind: 'lab', name: 'Test Lab B' },
  { f: 1, side: 'S', band: 3, kind: 'locker', name: 'Decon' },
  { f: 1, side: 'S', band: 4, kind: 'specimen', name: 'Hatchery' },
];

function roomRect(r) {
  const b = PLAN.bands[r.band];
  return r.side === 'N'
    ? { x0: b.x0, x1: b.x1, z0: PLAN.corrZ[1], z1: PLAN.maxZ }
    : { x0: b.x0, x1: b.x1, z0: PLAN.minZ, z1: PLAN.corrZ[0] };
}

// ---------------------------------------------------------------- slabs
function buildSlabs() {
  const W = PLAN.maxX - PLAN.minX, D = PLAN.maxZ - PLAN.minZ;
  const cx = (PLAN.minX + PLAN.maxX) / 2, cz = (PLAN.minZ + PLAN.maxZ) / 2;

  for (let f = 0; f < 2; f++) {
    const y = floorY(f);
    // Floor slab, cut around the elevator shaft on the upper storey.
    if (f === 0) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(W, 0.4, D), tileMat(MAT.floor, W, D));
      m.position.set(cx, y - 0.2, cz);
      m.receiveShadow = true;
      LAB.root.add(m);
    } else {
      const s = PLAN.shaft;
      // four strips around the shaft opening
      const pieces = [
        { x0: PLAN.minX, x1: s.x0, z0: PLAN.minZ, z1: PLAN.maxZ },
        { x0: s.x0, x1: PLAN.maxX, z0: PLAN.minZ, z1: s.z0 },
        { x0: s.x0, x1: PLAN.maxX, z0: s.z1, z1: PLAN.maxZ },
      ];
      for (const p of pieces) {
        const w = p.x1 - p.x0, d = p.z1 - p.z0;
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, d), tileMat(MAT.floor, w, d));
        m.position.set((p.x0 + p.x1) / 2, y - 0.2, (p.z0 + p.z1) / 2);
        m.receiveShadow = true;
        LAB.root.add(m);
        addCollider(new THREE.Box3(
          new THREE.Vector3(p.x0, y - 0.45, p.z0),
          new THREE.Vector3(p.x1, y - 0.0, p.z1)
        ), 'slab');
      }
    }
    // Ceiling for this storey.
    const ch = new THREE.Mesh(new THREE.BoxGeometry(W, 0.3, D), tileMat(MAT.ceiling, W, D));
    ch.position.set(cx, y + LAB.CEIL + 0.15, cz);
    ch.receiveShadow = true;
    LAB.root.add(ch);
  }
}

// ---------------------------------------------------------------- walls
function buildWalls() {
  const P = PLAN;
  for (let f = 0; f < 2; f++) {
    // outer shell
    wall(P.minX, P.minZ, P.maxX, P.minZ, f, { thickness: 0.6 });
    wall(P.minX, P.maxZ, P.maxX, P.maxZ, f, { thickness: 0.6 });
    wall(P.minX, P.minZ, P.minX, P.maxZ, f, { thickness: 0.6 });
    wall(P.maxX, P.minZ, P.maxX, P.maxZ, f, { thickness: 0.6 });

    // corridor walls, with a doorway into each room
    for (const side of ['N', 'S']) {
      const z = side === 'N' ? P.corrZ[1] : P.corrZ[0];
      for (let b = 0; b < P.bands.length; b++) {
        const band = P.bands[b];
        const r = ROOM_KINDS.find(k => k.f === f && k.side === side && k.band === b);
        const doorAt = (band.x0 + band.x1) / 2;
        wall(band.x0, z, band.x1, z, f, {
          door: { at: doorAt, width: r && r.kind === 'safe' ? 3.0 : 2.6, height: 2.6 },
        });
      }
    }

    // partitions between rooms on each side
    for (const side of ['N', 'S']) {
      const z0 = side === 'N' ? P.corrZ[1] : P.minZ;
      const z1 = side === 'N' ? P.maxZ : P.corrZ[0];
      for (let b = 1; b < P.bands.length; b++) {
        const x = P.bands[b].x0;
        // the far third of each partition has a connecting doorway, except
        // around the safe zone which stays sealed off from the rest.
        const safeAdjacent = f === 0 && side === 'N' && b === 1;
        wall(x, z0, x, z1, f, safeAdjacent ? {} : {
          door: { at: lerp(z0, z1, side === 'N' ? 0.78 : 0.22), width: 2.4, height: 2.5 },
        });
      }
    }

    // elevator lobby walls (shaft is open to the corridor through its doors)
    const s = P.shaft;
    wall(s.x0, s.z0, s.x1, s.z0, f, {});
    wall(s.x0, s.z1, s.x1, s.z1, f, {});
    wall(s.x0, s.z0, s.x0, s.z1, f, { door: { at: 0, width: 3.0, height: 2.7 } });
  }
}

// ---------------------------------------------------------------- lights
function ceilingLamp(x, y, z, colour, intensity, flicker) {
  const housing = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.34), MAT.darkMetal);
  housing.position.set(x, y, z);
  housing.castShadow = true;
  LAB.root.add(housing);

  const tubeMat = MAT.lampOn.clone();
  const tube = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.06, 0.22), tubeMat);
  tube.position.set(x, y - 0.08, z);
  LAB.root.add(tube);

  const light = new THREE.PointLight(colour, intensity, 16, 2);
  light.position.set(x, y - 0.25, z);
  LAB.root.add(light);
  LAB.lights.push(light);

  const rec = { light, tube, tubeMat, base: intensity, phase: Math.random() * 10, broken: false };
  if (flicker) LAB.flickers.push(rec);
  return rec;
}

function buildLights() {
  for (let f = 0; f < 2; f++) {
    const y = floorY(f) + LAB.CEIL - 0.08;
    // corridor run
    for (let x = PLAN.minX + 5; x < PLAN.corrMaxX; x += 7) {
      const flick = Math.random() < 0.38;
      ceilingLamp(x, y, 0, 0xdfe8ff, flick ? 0.75 : 0.95, flick);
    }
    // one lamp per room, some dead
    for (const r of ROOM_KINDS.filter(k => k.f === f)) {
      const rect = roomRect(r);
      const cx = (rect.x0 + rect.x1) / 2, cz = (rect.z0 + rect.z1) / 2;
      if (r.kind === 'safe') {
        ceilingLamp(cx - 3, y, cz, 0xeafff6, 1.3, false);
        ceilingLamp(cx + 3, y, cz, 0xeafff6, 1.3, false);
      } else {
        const dead = Math.random() < 0.3;
        const rec = ceilingLamp(cx, y, cz - 4, 0xd8e4ff, dead ? 0 : 0.7, !dead && Math.random() < 0.5);
        if (dead) { rec.tube.material = MAT.lampOff; rec.light.intensity = 0; rec.broken = true; }
        ceilingLamp(cx, y, cz + 4, 0xd8e4ff, Math.random() < 0.35 ? 0 : 0.6, Math.random() < 0.45);
      }
    }
    // red emergency strips, always on, so the place is never pitch black
    for (let x = PLAN.minX + 3; x < PLAN.maxX; x += 9) {
      for (const z of [PLAN.corrZ[0] + 0.3, PLAN.corrZ[1] - 0.3]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.08), MAT.emergency);
        m.position.set(x, floorY(f) + 2.6, z);
        LAB.root.add(m);
        const l = new THREE.PointLight(0xff2a18, 0.35, 9, 2);
        l.position.set(x, floorY(f) + 2.5, z);
        LAB.root.add(l);
      }
    }
  }

  // soft fill so geometry is never fully black
  const hemi = new THREE.HemisphereLight(0x3a4452, 0x14100e, 0.22);
  LAB.root.add(hemi);
  scene.add(new THREE.AmbientLight(0x1a1f26, 0.5));
}

function updateLights(dt, t) {
  for (const rec of LAB.flickers) {
    if (rec.broken) continue;
    const n = Math.sin(t * 23 + rec.phase) * Math.sin(t * 7.3 + rec.phase * 2.1);
    const dip = n > 0.72 ? randRange(0.05, 0.35) : 1;
    rec.light.intensity = rec.base * dip;
    rec.tubeMat.color.setScalar(clamp(dip, 0.08, 1));
    if (dip < 0.4 && Math.random() < 0.08) noiseBurst(0.04, 2600, 0.03, 'highpass');
  }
}

// ---------------------------------------------------------------- props
function makeTank(x, y, z) {
  // A specimen tank: glass cylinder, green fluid, something floating in it.
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.35, 24), MAT.darkMetal);
  base.position.y = 0.17; g.add(base);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.4, 28, 1, true), MAT.glass);
  glass.position.y = 1.55; g.add(glass);
  const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 2.1, 24), MAT.fluid);
  fluid.position.y = 1.45; g.add(fluid);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.95, 0.3, 24), MAT.darkMetal);
  cap.position.y = 2.9; g.add(cap);

  // a curled-up shape suspended inside
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), MAT.skin);
  body.position.y = 1.5; body.scale.set(1, 0.85, 0.9);
  g.add(body);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 8), MAT.skin);
  arm.position.set(0.3, 1.25, 0.1); arm.rotation.z = 0.8;
  g.add(arm);

  const glow = new THREE.PointLight(0x39d39a, 0.5, 5, 2);
  glow.position.y = 1.5;
  g.add(glow);

  g.position.set(x, y, z);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  LAB.root.add(g);
  addCollider(new THREE.Box3(
    new THREE.Vector3(x - 1.05, y, z - 1.05),
    new THREE.Vector3(x + 1.05, y + 3.1, z + 1.05)
  ), 'prop');
  return { group: g, body, phase: Math.random() * 7 };
}

const TANKS = [];

function makeTable(x, y, z, rot) {
  const g = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 1.1), MAT.metal);
  top.position.y = 0.92; g.add(top);
  for (const sx of [-1.15, 1.15]) for (const sz of [-0.45, 0.45]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), MAT.darkMetal);
    leg.position.set(sx, 0.45, sz); g.add(leg);
  }
  g.position.set(x, y, z); g.rotation.y = rot || 0;
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  LAB.root.add(g);
  const hw = Math.abs(Math.cos(rot || 0)) * 1.3 + Math.abs(Math.sin(rot || 0)) * 0.55;
  const hd = Math.abs(Math.sin(rot || 0)) * 1.3 + Math.abs(Math.cos(rot || 0)) * 0.55;
  addCollider(new THREE.Box3(
    new THREE.Vector3(x - hw, y, z - hd), new THREE.Vector3(x + hw, y + 1.0, z + hd)
  ), 'prop');
  return g;
}

function makeLocker(x, y, z, rot) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.0, 0.5), MAT.metal);
  body.position.y = 1.0; g.add(body);
  for (const sx of [-0.24, 0.24]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.9, 0.04), MAT.darkMetal);
    door.position.set(sx, 1.0, 0.27); g.add(door);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.04), MAT.saw);
    handle.position.set(sx + 0.17, 1.1, 0.31); g.add(handle);
  }
  g.position.set(x, y, z); g.rotation.y = rot || 0;
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  LAB.root.add(g);
  addCollider(new THREE.Box3(
    new THREE.Vector3(x - 0.6, y, z - 0.6), new THREE.Vector3(x + 0.6, y + 2.0, z + 0.6)
  ), 'prop');
}

function makeServerRack(x, y, z, rot) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.1, 0.8), MAT.darkMetal);
  body.position.y = 1.05; g.add(body);
  for (let i = 0; i < 11; i++) {
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.02, 0.02),
      new THREE.MeshBasicMaterial({ color: Math.random() < 0.25 ? 0xff5533 : 0x44ff88 })
    );
    led.position.set(0, 0.25 + i * 0.16, 0.41);
    g.add(led);
  }
  const glow = new THREE.PointLight(0x33ff99, 0.25, 4, 2);
  glow.position.set(0, 1.2, 0.6); g.add(glow);
  g.position.set(x, y, z); g.rotation.y = rot || 0;
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  LAB.root.add(g);
  addCollider(new THREE.Box3(
    new THREE.Vector3(x - 0.55, y, z - 0.55), new THREE.Vector3(x + 0.55, y + 2.1, z + 0.55)
  ), 'prop');
}

function makeCrate(x, y, z, s) {
  s = s || 1;
  const m = new THREE.Mesh(new THREE.BoxGeometry(1.1 * s, 0.9 * s, 1.1 * s), MAT.metal);
  m.position.set(x, y + 0.45 * s, z);
  m.rotation.y = Math.random() * 0.6;
  m.castShadow = true; m.receiveShadow = true;
  LAB.root.add(m);
  addCollider(new THREE.Box3(
    new THREE.Vector3(x - 0.6 * s, y, z - 0.6 * s),
    new THREE.Vector3(x + 0.6 * s, y + 0.9 * s, z + 0.6 * s)
  ), 'prop');
}

function makeGurney(x, y, z, rot) {
  const g = new THREE.Group();
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 0.9), MAT.metal);
  bed.position.y = 0.85; g.add(bed);
  for (const sx of [-0.85, 0.85]) for (const sz of [-0.35, 0.35]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 6), MAT.darkMetal);
    leg.position.set(sx, 0.4, sz); g.add(leg);
  }
  // restraint straps, undone
  for (const sx of [-0.5, 0.4]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.5), new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 0.9 }));
    strap.position.set(sx, 0.92, 0.2); strap.rotation.x = 0.3; g.add(strap);
  }
  g.position.set(x, y, z); g.rotation.y = rot || 0;
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  LAB.root.add(g);
  addCollider(new THREE.Box3(
    new THREE.Vector3(x - 1.05, y, z - 1.05), new THREE.Vector3(x + 1.05, y + 0.95, z + 1.05)
  ), 'prop');
}

// Ceiling pipework and cable trays, for depth overhead.
function buildPipes(f) {
  const y = floorY(f) + LAB.CEIL - 0.35;
  for (let i = 0; i < 3; i++) {
    const z = -2 + i * 2;
    const len = PLAN.corrMaxX - PLAN.minX;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.11 + i * 0.03, 0.11 + i * 0.03, len, 10), MAT.metal);
    p.rotation.z = Math.PI / 2;
    p.position.set((PLAN.minX + PLAN.corrMaxX) / 2, y - i * 0.18, z);
    p.castShadow = true;
    LAB.root.add(p);
  }
  for (let x = PLAN.minX + 4; x < PLAN.corrMaxX; x += 6) {
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 4.4), MAT.darkMetal);
    br.position.set(x, y + 0.1, 0);
    LAB.root.add(br);
  }
}

// Blood smears on the floor. Decals as thin planes just above the slab.
function bloodDecal(x, y, z, size) {
  const c = newCanvas(256), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  const blobs = 7 + ((Math.random() * 6) | 0);
  for (let i = 0; i < blobs; i++) {
    const bx = 128 + randRange(-70, 70), bz = 128 + randRange(-70, 70);
    const r = randRange(14, 54);
    const g = ctx.createRadialGradient(bx, bz, 0, bx, bz, r);
    g.addColorStop(0, 'rgba(84,8,6,0.92)');
    g.addColorStop(0.6, 'rgba(62,6,5,0.7)');
    g.addColorStop(1, 'rgba(40,4,3,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(bx, bz, r, 0, Math.PI * 2); ctx.fill();
  }
  const t = texFromCanvas(c, 0, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({
      map: t, transparent: true, roughness: 0.3, metalness: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    })
  );
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = Math.random() * Math.PI * 2;
  m.position.set(x, y + 0.012, z);
  m.receiveShadow = false;
  LAB.root.add(m);
}

function furnishRoom(r) {
  const rect = roomRect(r);
  const y = floorY(r.f);
  const cx = (rect.x0 + rect.x1) / 2, cz = (rect.z0 + rect.z1) / 2;
  const inset = 2.2;
  const rx = () => randRange(rect.x0 + inset, rect.x1 - inset);
  const rz = () => randRange(rect.z0 + inset, rect.z1 - inset);

  switch (r.kind) {
    case 'safe':
      makeTable(cx - 2, y, cz + 3, 0);
      makeLocker(rect.x0 + 1.2, y, cz - 2, Math.PI / 2);
      makeLocker(rect.x0 + 1.2, y, cz, Math.PI / 2);
      makeCrate(cx + 3, y, cz + 4);
      break;
    case 'specimen':
      for (let i = 0; i < 4; i++) TANKS.push(makeTank(rx(), y, rz()));
      makeTable(cx, y, cz, 0);
      bloodDecal(rx(), y, rz(), 3);
      break;
    case 'surgery':
      makeGurney(cx, y, cz, 0.2);
      makeGurney(cx + 3.5, y, cz - 4, -0.4);
      makeTable(cx - 3.5, y, cz + 3, 0.1);
      bloodDecal(cx, y, cz, 4.5);
      bloodDecal(cx + 3.5, y, cz - 4, 3.5);
      break;
    case 'storage':
      for (let i = 0; i < 9; i++) makeCrate(rx(), y, rz(), randRange(0.8, 1.5));
      break;
    case 'locker':
      for (let i = 0; i < 6; i++) makeLocker(rect.x0 + 1.2, y, rect.z0 + 3 + i * 2.2, Math.PI / 2);
      for (let i = 0; i < 4; i++) makeLocker(rect.x1 - 1.2, y, rect.z0 + 4 + i * 2.2, -Math.PI / 2);
      makeTable(cx, y, cz, 0);
      break;
    case 'lab':
      makeTable(cx - 2.5, y, cz + 2, 0);
      makeTable(cx + 2.5, y, cz + 2, 0);
      makeTable(cx, y, cz - 3, Math.PI / 2);
      TANKS.push(makeTank(rect.x1 - 2, y, cz - 5));
      bloodDecal(rx(), y, rz(), 2.5);
      break;
    case 'server':
      for (let i = 0; i < 5; i++) makeServerRack(rect.x0 + 2.5 + i * 1.3, y, cz - 2, 0);
      for (let i = 0; i < 5; i++) makeServerRack(rect.x0 + 2.5 + i * 1.3, y, cz + 2, Math.PI);
      break;
    case 'generator':
      makeCrate(cx, y, cz, 2.4);
      makeCrate(cx + 3, y, cz + 2, 1.6);
      for (let i = 0; i < 3; i++) makeServerRack(rect.x0 + 2 + i * 1.4, y, rect.z1 - 3, 0);
      break;
    case 'office':
      for (let i = 0; i < 4; i++) makeTable(rx(), y, rz(), Math.random() * Math.PI);
      for (let i = 0; i < 3; i++) makeLocker(rx(), y, rect.z0 + 1.2, 0);
      break;
  }
  if (r.kind !== 'safe' && Math.random() < 0.6) bloodDecal(rx(), y, rz(), randRange(2, 4));
}

// ---------------------------------------------------------------- safe zone
function buildSafeZone() {
  const r = ROOM_KINDS.find(k => k.kind === 'safe');
  const rect = roomRect(r);
  LAB.safeRect = rect;
  const y = floorY(0);
  const cx = (rect.x0 + rect.x1) / 2;

  // a glowing threshold strip across the doorway so it reads as "safe"
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.5), MAT.safeGlow);
  strip.rotation.x = -Math.PI / 2;
  strip.position.set(cx, y + 0.02, PLAN.corrZ[1]);
  LAB.root.add(strip);
  const l = new THREE.PointLight(0x55ffcc, 0.8, 7, 2);
  l.position.set(cx, y + 1.2, PLAN.corrZ[1]);
  LAB.root.add(l);

  // sign over the door
  const c = newCanvas(256), ctx = c.getContext('2d');
  ctx.fillStyle = '#071a16'; ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#66ffcc';
  ctx.font = 'bold 44px monospace'; ctx.textAlign = 'center';
  ctx.fillText('SAFE', 128, 110);
  ctx.fillText('ZONE', 128, 160);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 1.6),
    new THREE.MeshBasicMaterial({ map: texFromCanvas(c, 0, true) })
  );
  sign.position.set(cx, y + 3.1, PLAN.corrZ[1] + 0.21);
  LAB.root.add(sign);
}

function inSafeZone(pos) {
  const r = LAB.safeRect;
  if (!r) return false;
  return pos.y < LAB.STOREY * 0.5 &&
    pos.x > r.x0 + 0.4 && pos.x < r.x1 - 0.4 &&
    pos.z > r.z0 + 0.4 && pos.z < r.z1 - 0.4;
}

// ---------------------------------------------------------------- elevator
function buildElevator() {
  const s = PLAN.shaft;
  const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
  const carW = 3.4, carD = 3.4, carH = 3.0;

  const group = new THREE.Group();
  // car floor
  const fl = new THREE.Mesh(new THREE.BoxGeometry(carW, 0.2, carD), MAT.metal);
  fl.position.y = -0.1; group.add(fl);
  // car ceiling + lamp
  const ce = new THREE.Mesh(new THREE.BoxGeometry(carW, 0.14, carD), MAT.darkMetal);
  ce.position.y = carH; group.add(ce);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 1.2), MAT.lampOn);
  lamp.position.y = carH - 0.1; group.add(lamp);
  const carLight = new THREE.PointLight(0xfff0d8, 1.1, 8, 2);
  carLight.position.y = carH - 0.3; group.add(carLight);
  // three solid sides
  const back = new THREE.Mesh(new THREE.BoxGeometry(carW, carH, 0.12), MAT.metal);
  back.position.set(0, carH / 2, -carD / 2); group.add(back);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.12, carH, carD), MAT.metal);
    side.position.set(sx * carW / 2, carH / 2, 0); group.add(side);
  }
  // front doors (two leaves that slide apart)
  const leafL = new THREE.Mesh(new THREE.BoxGeometry(carW / 2, carH - 0.1, 0.1), MAT.darkMetal);
  const leafR = leafL.clone();
  leafL.position.set(-carW / 4, (carH - 0.1) / 2, carD / 2);
  leafR.position.set(carW / 4, (carH - 0.1) / 2, carD / 2);
  group.add(leafL); group.add(leafR);

  // call panel inside
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.7, 0.06), MAT.darkMetal);
  panel.position.set(carW / 2 - 0.35, 1.3, carD / 2 - 0.2);
  panel.rotation.y = -Math.PI / 2;
  group.add(panel);
  const btn0 = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 12), new THREE.MeshBasicMaterial({ color: 0xffcc44 }));
  btn0.rotation.z = Math.PI / 2;
  btn0.position.set(carW / 2 - 0.4, 1.45, carD / 2 - 0.2);
  group.add(btn0);
  const btn1 = btn0.clone();
  btn1.position.y = 1.15;
  group.add(btn1);

  group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  group.position.set(cx, 0, cz);
  LAB.root.add(group);

  // shaft walls so you cannot see out into the void
  for (let f = 0; f < 2; f++) {
    // nothing extra needed: the lobby walls already enclose it
  }

  LAB.elevator = {
    group, carLight, leafL, leafR,
    cx, cz, carW, carD, carH,
    y: 0, targetFloor: 0, state: 'open', // open | closing | moving | opening
    doorT: 1,          // 1 = fully open
    timer: 0,
    inside(pos) {
      return Math.abs(pos.x - cx) < carW / 2 - 0.25 &&
        Math.abs(pos.z - cz) < carD / 2 - 0.25 &&
        pos.y > LAB.elevator.y - 0.6 && pos.y < LAB.elevator.y + carH;
    },
    call(f) {
      const e = LAB.elevator;
      if (e.state === 'moving') return false;
      if (f === e.targetFloor && e.state === 'open') return false;
      e.targetFloor = f;
      e.state = 'closing';
      SFX.elevatorDing();
      return true;
    },
  };
}

function updateElevator(dt) {
  const e = LAB.elevator;
  if (!e) return;
  const targetY = floorY(e.targetFloor);

  if (e.state === 'closing') {
    e.doorT = Math.max(0, e.doorT - dt * 1.2);
    if (e.doorT <= 0) {
      if (Math.abs(e.y - targetY) < 0.01) { e.state = 'opening'; }
      else { e.state = 'moving'; SFX.elevatorHum(true); }
    }
  } else if (e.state === 'moving') {
    const dir = Math.sign(targetY - e.y);
    e.y += dir * dt * 1.5;
    if ((dir > 0 && e.y >= targetY) || (dir < 0 && e.y <= targetY)) {
      e.y = targetY;
      e.state = 'opening';
      SFX.elevatorHum(false);
      SFX.elevatorDing();
    }
  } else if (e.state === 'opening') {
    e.doorT = Math.min(1, e.doorT + dt * 1.2);
    if (e.doorT >= 1) e.state = 'open';
  }

  e.group.position.y = e.y;
  const slide = e.doorT * (e.carW / 2 - 0.1);
  e.leafL.position.x = -e.carW / 4 - slide;
  e.leafR.position.x = e.carW / 4 + slide;
  e.carLight.intensity = 1.1 + Math.sin(GAME.time * 11) * (e.state === 'moving' ? 0.25 : 0.03);
}

// ---------------------------------------------------------------- samples
function makeSample(x, y, z) {
  const g = new THREE.Group();
  const vial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 0.32, 14),
    new THREE.MeshStandardMaterial({ color: 0x8fe6ff, emissive: 0x2a9fd6, emissiveIntensity: 1.6, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 })
  );
  g.add(vial);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 14), MAT.darkMetal);
  cap.position.y = 0.19; g.add(cap);
  const light = new THREE.PointLight(0x5fd8ff, 0.7, 4.5, 2);
  g.add(light);
  g.position.set(x, y + 1.1, z);
  LAB.root.add(g);
  const rec = { group: g, taken: false, base: y + 1.05, phase: Math.random() * 7 };
  LAB.samples.push(rec);
  return rec;
}

function placeSamples() {
  // Spread them across both storeys, never in the safe zone.
  const candidates = ROOM_KINDS.filter(k => k.kind !== 'safe');
  const shuffled = candidates.slice().sort(() => Math.random() - 0.5);
  const chosen = [];
  // make sure at least two are upstairs so the elevator has to be used
  const upstairs = shuffled.filter(r => r.f === 1).slice(0, 3);
  const downstairs = shuffled.filter(r => r.f === 0).slice(0, 3);
  chosen.push(...upstairs, ...downstairs);
  for (const r of chosen) {
    const rect = roomRect(r);
    makeSample(
      randRange(rect.x0 + 2.5, rect.x1 - 2.5),
      floorY(r.f),
      randRange(rect.z0 + 2.5, rect.z1 - 2.5)
    );
  }
  GAME.samplesNeeded = LAB.samples.length;
}

function updateSamples(dt, t) {
  for (const s of LAB.samples) {
    if (s.taken) continue;
    s.group.position.y = s.base + Math.sin(t * 1.6 + s.phase) * 0.09;
    s.group.rotation.y += dt * 1.1;
  }
}

function updateTanks(t) {
  for (const k of TANKS) {
    k.body.position.y = 1.5 + Math.sin(t * 0.7 + k.phase) * 0.07;
    k.body.rotation.y = Math.sin(t * 0.3 + k.phase) * 0.4;
  }
}

// ---------------------------------------------------------------- nav graph
function buildNav() {
  let id = 0;
  const add = (x, y, z, f, room, safe) => {
    const n = { id: id++, pos: new THREE.Vector3(x, y, z), floor: f, room, edges: [], safe: !!safe };
    LAB.nodes.push(n);
    return n;
  };
  const link = (a, b) => { if (a && b) { a.edges.push(b.id); b.edges.push(a.id); } };

  for (let f = 0; f < 2; f++) {
    const y = floorY(f);
    const corr = [];
    // corridor spine
    for (let b = 0; b < PLAN.bands.length; b++) {
      const band = PLAN.bands[b];
      corr.push(add((band.x0 + band.x1) / 2, y, 0, f, null));
    }
    for (let i = 1; i < corr.length; i++) link(corr[i - 1], corr[i]);

    // lobby node by the elevator
    const lobby = add(PLAN.shaft.x0 - 1.5, y, 0, f, null);
    link(corr[corr.length - 1], lobby);
    const carNode = add((PLAN.shaft.x0 + PLAN.shaft.x1) / 2, y, 0, f, 'elevator');
    link(lobby, carNode);
    LAB['car' + f] = carNode;

    // room nodes: a doorway node and a couple inside each room
    for (const r of ROOM_KINDS.filter(k => k.f === f)) {
      const rect = roomRect(r);
      const cx = (rect.x0 + rect.x1) / 2;
      const doorZ = r.side === 'N' ? PLAN.corrZ[1] : PLAN.corrZ[0];
      const safe = r.kind === 'safe';
      const door = add(cx, y, doorZ + (r.side === 'N' ? 1.2 : -1.2), f, r.name, safe);
      link(corr[r.band], door);
      const inner = add(cx, y, (rect.z0 + rect.z1) / 2, f, r.name, safe);
      link(door, inner);
      const far = add(cx, y, r.side === 'N' ? rect.z1 - 3 : rect.z0 + 3, f, r.name, safe);
      link(inner, far);
      // corner nodes so monsters do not hug the middle line
      const c1 = add(rect.x0 + 3, y, (rect.z0 + rect.z1) / 2, f, r.name, safe);
      const c2 = add(rect.x1 - 3, y, (rect.z0 + rect.z1) / 2, f, r.name, safe);
      link(inner, c1); link(inner, c2);
    }
  }
  // the elevator car is the only link between storeys
  link(LAB.car0, LAB.car1);

  relaxNodes();
}

// Rooms are furnished at random, so a waypoint can end up inside a crate or a
// specimen tank. Push each one back out into open floor before the monsters
// ever try to walk to it.
function relaxNodes() {
  for (const n of LAB.nodes) {
    if (n.room === 'elevator') continue;
    const p = n.pos.clone();
    resolveCollisions(p, 0.7, 1.6);
    if (p.distanceTo(n.pos) < 0.05) continue;

    // keep the pushed-out spot if it is genuinely clear, otherwise try a ring
    // of nearby positions and take the first that is
    const test = p.clone();
    resolveCollisions(test, 0.7, 1.6);
    if (test.distanceTo(p) < 0.05) { n.pos.copy(p); continue; }

    let placed = false;
    for (let r = 1.5; r <= 4.5 && !placed; r += 1.5) {
      for (let a = 0; a < 8; a++) {
        const cand = new THREE.Vector3(
          n.pos.x + Math.cos(a * Math.PI / 4) * r, n.pos.y,
          n.pos.z + Math.sin(a * Math.PI / 4) * r
        );
        const chk = cand.clone();
        resolveCollisions(chk, 0.7, 1.6);
        if (chk.distanceTo(cand) < 0.05) { n.pos.copy(cand); placed = true; break; }
      }
    }
    if (!placed) n.pos.copy(p);
  }
}

function nearestNode(pos, floorHint, avoidSafe) {
  let best = null, bd = Infinity;
  for (const n of LAB.nodes) {
    if (avoidSafe && n.safe) continue;
    if (floorHint != null && n.floor !== floorHint) continue;
    const d = n.pos.distanceToSquared(pos);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

// Breadth-first path between two nodes. The graph is tiny, so this is plenty.
function findPath(fromId, toId, avoidSafe) {
  if (fromId === toId) return [fromId];
  const prev = new Map();
  const seen = new Set([fromId]);
  const q = [fromId];
  while (q.length) {
    const cur = q.shift();
    const node = LAB.nodes[cur];
    for (const e of node.edges) {
      if (seen.has(e)) continue;
      const en = LAB.nodes[e];
      if (avoidSafe && en.safe) continue;
      seen.add(e);
      prev.set(e, cur);
      if (e === toId) {
        const path = [e];
        let p = cur;
        while (p !== fromId) { path.push(p); p = prev.get(p); }
        path.push(fromId);
        return path.reverse();
      }
      q.push(e);
    }
  }
  return null;
}

// ---------------------------------------------------------------- build it
function buildLab() {
  LAB.root = new THREE.Group();
  scene.add(LAB.root);
  buildSlabs();
  buildWalls();
  buildLights();
  buildPipes(0);
  buildPipes(1);
  for (const r of ROOM_KINDS) furnishRoom(r);
  buildSafeZone();
  buildElevator();
  buildNav();
  placeSamples();
}

function updateLab(dt, t) {
  updateLights(dt, t);
  updateElevator(dt);
  updateSamples(dt, t);
  updateTanks(t);
}
