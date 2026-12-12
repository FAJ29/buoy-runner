// Obstacles, coins and power-up pickups: spawning, pooling, collisions and
// near-miss detection. Meshes are pooled: hidden and reused, never re-created in play.
import * as THREE from 'three';
import { LANES, STAGES, POWERS, PHYS, speedAt } from './config.js';
import { rng, randomSeed } from './meta.js';
import { box, cyl, cone, merged, vcMaterial } from './geo.js';
import { bendObject } from './bend.js';

// Hitboxes relative to the obstacle's position (lane centre, deck level).
const HIT = {
  barrier: { hw: 0.95, y0: 0, y1: 0.65, hd: 0.2 },   // jump over
  gate: { hw: 0.95, y0: 1.0, y1: 2.6, hd: 0.12 },    // slide under
  block: { hw: 0.95, y0: 0, y1: 2.4, hd: 1.5 },      // change lane
  gap: { hw: 0.95, y0: -2, y1: 0.05, hd: 1.0 },      // jump the hole
  barrel: { hw: 0.5, y0: 0, y1: 0.9, hd: 0.45 },     // rolls toward you: jump or dodge
  crane: { hw: 0.65, y0: 0.9, y1: 2.2, hd: 0.3 },    // swinging net: slide under or time it
  ship: { hw: 1, y0: 0, y1: 1.2, hd: 1.3 },          // wreck across 1-2 lanes: dodge or jump
};

const BARREL_SPEED = 7;
const CRANE = { pivotY: 5.2, reach: 3.5, amp: 0.56, w: 2.6 };
const SHIP = { warn: 2.3, impact: 1.1, startOffset: 24 };

function obstacleGeometry(type) {
  const p = [];
  if (type === 'barrier') {
    for (const x of [-0.82, 0.82]) p.push(box(0.12, 0.65, 0.34, '#2a2e36', x, 0.325, 0));
    p.push(box(1.9, 0.42, 0.22, '#ff6a00', 0, 0.43, 0));
    for (const x of [-0.6, 0, 0.6]) p.push(box(0.26, 0.43, 0.24, '#f4f4ee', x, 0.43, 0));
  } else if (type === 'gate') {
    for (const x of [-1.0, 1.0]) p.push(box(0.14, 2.75, 0.14, '#2a2e36', x, 1.375, 0));
    p.push(box(1.86, 1.6, 0.18, '#f4f4ee', 0, 1.8, 0));
    for (const y of [1.15, 1.8, 2.45]) p.push(box(1.87, 0.2, 0.2, '#e8322e', 0, y, 0));
    p.push(box(2.1, 0.12, 0.24, '#ffc400', 0, 2.68, 0));
  } else if (type === 'block') {
    p.push(box(1.9, 2.4, 3.0, '#2d7dd2', 0, 1.2, 0));
    for (const z of [-1.3, -0.45, 0.45, 1.3]) p.push(box(1.96, 2.3, 0.1, '#235fa0', 0, 1.2, z));
    p.push(box(1.94, 0.12, 3.04, '#f4f4ee', 0, 2.1, 0));
    p.push(box(1.0, 0.5, 0.04, '#ffc400', 0, 1.3, 1.52));
  } else if (type === 'gap') {
    p.push(box(2.0, 0.03, 2.0, '#0b2c40', 0, 0.012, 0));          // dark hole over the water
    p.push(box(2.0, 0.02, 1.6, '#1a5f80', 0, 0.02, 0));           // glint of water below
    // Splintered plank ends sticking into the hole.
    for (const [x, l, s] of [[-0.75, 0.35, 1], [-0.25, 0.55, 1], [0.3, 0.25, 1], [0.75, 0.45, 1],
      [-0.6, 0.4, -1], [0, 0.3, -1], [0.55, 0.5, -1]]) {
      p.push(box(0.42, 0.06, l, '#a8743f', x, 0.035, s * (1.0 - l / 2)));
    }
    for (const s of [-1, 1]) p.push(box(2.0, 0.05, 0.08, '#ffc400', 0, 0.03, s * 1.05)); // hazard edge
  } else if (type === 'barrel') {
    p.push(cyl(0.45, 1.1, '#9a6431', 0, 0, 0, 12, 0, Math.PI / 2));
    for (const x of [-0.38, 0.38]) p.push(cyl(0.465, 0.08, '#3a2a1a', x, 0, 0, 12, 0, Math.PI / 2));
    p.push(cyl(0.3, 1.12, '#b47a42', 0, 0, 0, 12, 0, Math.PI / 2));
  }
  return merged(p);
}

function craneMeshes() {
  const frame = merged([
    ...[-1, 1].map((s) => box(0.3, CRANE.pivotY + 0.6, 0.3, '#ffc400', s * 4.2, (CRANE.pivotY + 0.6) / 2, 0)),
    box(8.8, 0.4, 0.45, '#ffc400', 0, CRANE.pivotY + 0.4, 0),
    box(8.8, 0.08, 0.5, '#2a2e36', 0, CRANE.pivotY + 0.62, 0),
    ...[-3, -1.5, 0, 1.5, 3].map((x) => box(0.08, 0.38, 0.47, '#2a2e36', x, CRANE.pivotY + 0.4, 0)),
  ]);
  const netH = CRANE.w / 2;
  const swing = merged([
    box(0.06, CRANE.reach - netH - 0.1, 0.06, '#3a3a3a', 0, -(CRANE.reach - netH) / 2, 0),
    box(0.25, 0.25, 0.25, '#2a2e36', 0, -(CRANE.reach - netH - 0.15), 0),
    box(1.3, 1.3, 0.4, '#8b6a3e', 0, -CRANE.reach, 0),
    ...[-0.4, 0, 0.4].map((x) => box(0.05, 1.34, 0.44, '#5a4426', x, -CRANE.reach, 0)),
    ...[-0.4, 0, 0.4].map((y) => box(1.34, 0.05, 0.44, '#5a4426', 0, -CRANE.reach + y, 0)),
  ]);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(frame, vcMaterial));
  const pivot = new THREE.Group();
  pivot.position.y = CRANE.pivotY;
  pivot.add(new THREE.Mesh(swing, vcMaterial));
  g.add(pivot);
  g.userData.pivot = pivot;
  return g;
}

function warningTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#e8322e';
  g.fillRect(0, 0, 64, 128);
  g.fillStyle = '#ffd400';
  for (let y = -64; y < 128; y += 32) {   // chevrons pointing at the runner
    g.beginPath(); g.moveTo(0, y); g.lineTo(32, y + 24); g.lineTo(64, y); g.lineTo(64, y + 12);
    g.lineTo(32, y + 36); g.lineTo(0, y + 12); g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BEACON_POLE = new THREE.MeshBasicMaterial({ color: '#2a2e36' });
const BEACON_LAMP = new THREE.MeshBasicMaterial({ color: '#ff2a1a' });

function shipMeshes(markerMat) {
  // Bow points to +X; the group is turned around for ships coming from the right.
  const boat = merged([
    box(5.2, 2.3, 2.6, '#c8322b', -2.6, -0.05, 0),
    box(5.25, 0.35, 2.64, '#f4f4ee', -2.6, 0.75, 0),
    box(1.9, 2.3, 1.9, '#c8322b', 0, -0.05, 0, 0, Math.PI / 4),
    box(1.95, 0.35, 1.95, '#f4f4ee', 0, 0.75, 0, 0, Math.PI / 4),
    box(5.4, 0.12, 2.5, '#6b4a2b', -2.4, 1.12, 0),                   // deck
    box(2.2, 1.6, 2.0, '#f4f4ee', -4.0, 1.95, 0),                    // cabin
    box(2.25, 0.35, 2.05, '#1b2a44', -4.0, 2.2, 0),                  // windows
    cyl(0.28, 1.2, '#2a2e36', -4.6, 3.2, 0, 8),                      // funnel
  ]);
  const g = new THREE.Group();
  const boatMesh = new THREE.Mesh(boat, vcMaterial);
  g.add(boatMesh);
  const markers = [];
  for (let i = 0; i < 2; i++) {
    // Each warned lane gets a long flashing strip on the deck and a tall sign
    // above it, so the warning reads from far down the walkway.
    const m = new THREE.Group();
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 9), markerMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.04, 2.5);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.4), markerMat);
    sign.position.set(0, 4.1, 0);
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.9, 0.1), BEACON_POLE);
    pole.position.set(0, 1.45, -0.05);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 8), BEACON_LAMP);
    lamp.position.set(0, 5.6, 0);
    m.add(strip, sign, pole, lamp);
    m.visible = false;
    markers.push(m);
  }
  return { boatMesh, markers };
}

// Life ring: the rare one-run extra life.
function lifeMesh() {
  const g = new THREE.Group();
  const red = new THREE.MeshBasicMaterial({ color: '#ff3b2f' }), white = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  for (let i = 0; i < 4; i++) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.15, 8, 10, Math.PI / 2), i % 2 ? white : red);
    arc.rotation.z = (i * Math.PI) / 2;
    g.add(arc);
  }
  g.add(new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.04, 6, 28), new THREE.MeshBasicMaterial({ color: '#ffe14d' })));
  return g;
}

function pickupMesh(type) {
  const c = POWERS[type].color;
  const parts = [];
  if (type === 'speed') {
    parts.push(cone(0.3, 0.55, c, 0, 0.18, 0, 4), box(0.2, 0.45, 0.12, c, 0, -0.25, 0));
  } else if (type === 'shield') {
    parts.push(cyl(0.42, 0.12, c, 0, 0, 0, 6, Math.PI / 2), cyl(0.28, 0.14, '#cfefff', 0, 0, 0, 6, Math.PI / 2));
  } else if (type === 'magnet') {
    parts.push(box(0.16, 0.55, 0.16, c, -0.24, 0.05, 0), box(0.16, 0.55, 0.16, c, 0.24, 0.05, 0),
      box(0.64, 0.16, 0.16, c, 0, -0.26, 0),
      box(0.16, 0.14, 0.17, '#d9dde3', -0.24, 0.36, 0), box(0.16, 0.14, 0.17, '#d9dde3', 0.24, 0.36, 0));
  } else {
    parts.push(box(0.5, 0.5, 0.14, c, 0, 0, 0, 0, 0, Math.PI / 4), box(0.2, 0.2, 0.16, '#fff3c4', 0, 0, 0, 0, 0, Math.PI / 4));
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(merged(parts), vcMaterial));
  g.add(new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 6, 28), new THREE.MeshBasicMaterial({ color: c })));
  return g;
}

// Course randomness comes from a seeded generator, so a seed always builds the same course.
// Visual-only randomness (smashed pieces, particles) keeps Math.random and never touches it.
let R = Math.random;
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[(R() * a.length) | 0];

export function stageAt(d, diff) {
  let s = diff.startStage;
  STAGES.forEach((st, i) => { if (d >= st.at * diff.unlock) s = Math.max(s, i); });
  return s;
}

export class Spawner {
  constructor(scene, quality, particles) {
    this.scene = scene;
    this.quality = quality;
    this.particles = particles;
    this.geos = {};
    for (const t of ['barrier', 'gate', 'block', 'gap', 'barrel']) this.geos[t] = obstacleGeometry(t);
    this.obstacles = [];
    this.markerMat = new THREE.MeshBasicMaterial({ map: warningTexture(), transparent: true, opacity: 0.9, depthWrite: false });

    this.coinCap = 240;
    const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.08, 18).rotateX(Math.PI / 2);
    const coinMat = new THREE.MeshStandardMaterial({ color: '#ffc928', emissive: '#7a5200', metalness: 0.5, roughness: 0.35 });
    this.coinMesh = new THREE.InstancedMesh(coinGeo, coinMat, this.coinCap);
    this.coinMesh.frustumCulled = false;
    this.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    bendObject(this.coinMesh);
    scene.add(this.coinMesh);
    this.coins = Array.from({ length: this.coinCap }, () => ({ on: false, x: 0, y: 0, z: 0 }));

    this.pickups = [];
    for (const t of Object.keys(POWERS)) {
      for (let i = 0; i < 2; i++) {
        const m = pickupMesh(t);
        m.visible = false;
        bendObject(m);
        scene.add(m);
        this.pickups.push({ type: t, mesh: m, on: false });
      }
    }
    this.life = { type: 'life', mesh: lifeMesh(), on: false };
    this.life.mesh.visible = false;
    bendObject(this.life.mesh);
    scene.add(this.life.mesh);
    this.pickups.push(this.life);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._up = new THREE.Vector3(0, 1, 0);
  }

  reset(diff, quiet, seed) {
    R = rng(seed || randomSeed());
    this.diff = diff;
    this.quiet = quiet;   // quiet(d) -> true where no obstacles may spawn (milestone swoops)
    for (const o of this.obstacles) this._release(o);
    for (const p of this.pickups) { p.on = false; p.mesh.visible = false; }
    for (let i = 0; i < this.coinCap; i++) { this.coins[i].on = false; this.coinMesh.setMatrixAt(i, this._zero); }
    this.coinMesh.instanceMatrix.needsUpdate = true;
    this.nextZ = -45;
    this.nextPickup = 260 + R() * 150;
    this.lifeSpawned = false;
    this.life.on = false; this.life.mesh.visible = false;
    this.lastSpecial = 0;
  }

  _release(o) {
    o.on = false;
    o.mesh.visible = false;
    if (o.markers) o.markers.forEach((m) => { m.visible = false; });
  }

  _get(type) {
    let o = this.obstacles.find((x) => !x.on && x.type === type);
    if (!o) {
      let mesh;
      o = { type };
      if (type === 'crane') {
        mesh = craneMeshes();
      } else if (type === 'ship') {
        const s = shipMeshes(this.markerMat);
        mesh = s.boatMesh;
        o.markers = s.markers;
        s.markers.forEach((m) => { this.scene.add(m); bendObject(m); });
      } else {
        mesh = new THREE.Mesh(this.geos[type], vcMaterial);
      }
      mesh.traverse((m) => { if (m.isMesh) m.castShadow = this.quality.shadows && type !== 'gap'; });
      bendObject(mesh);
      this.scene.add(mesh);
      o.mesh = mesh;
      this.obstacles.push(o);
    }
    o.hit = { ...HIT[type] };
    return o;
  }

  _obstacle(type, lane, z) {
    const o = this._get(type);
    Object.assign(o, { on: true, flying: false, passed: false, lane, x: LANES[lane], cx: LANES[lane], z,
      vx: 0, vy: 0, spin: 0, live: true });
    o.mesh.visible = true;
    o.mesh.position.set(o.x, type === 'barrel' ? 0.45 : 0, z);
    o.mesh.rotation.set(0, 0, 0);
    return o;
  }

  _coin(x, y, z) {
    const c = this.coins.find((k) => !k.on);
    if (c) Object.assign(c, { on: true, x, y, z, pulled: false });
  }

  _coinLine(lane, z, n = 6, y = 0.9) {
    for (let k = 0; k < n; k++) this._coin(LANES[lane], y, z + 3 + k * 2.1);
  }

  _pickup(lane, z) {
    // Drawn from all types, so the course does not depend on what is still on screen.
    // About 1 in 20 power-up spots becomes a Life ring instead, at most one per run.
    const rare = R() < 0.05;
    const p = pick(this.pickups.filter((x) => x !== this.life));
    if (rare && !this.lifeSpawned) { this.lifeSpawned = true; this._place(this.life, lane, z); return; }
    if (p.on) return;
    this._place(p, lane, z);
  }

  _place(p, lane, z) {
    Object.assign(p, { on: true, x: LANES[lane], y: 1.0, z });
    p.mesh.visible = true;
  }

  // ---------- rows ----------
  // Returns extra spacing to add after this row.
  _row(z, d) {
    if (this.quiet(d)) {
      this._coinLine(1, z, 8);
      return 0;
    }
    const st = stageAt(d, this.diff);
    const F = new Set(STAGES.slice(0, st + 1).map((s) => s.feature));
    const special = d - this.lastSpecial > 70;
    const r = R();
    if (special && F.has('ship') && r < 0.14) return this._shipRow(z, d);
    if (special && F.has('crane') && r < 0.26) return this._craneRow(z, d);
    if (special && F.has('barrel') && r < 0.4) return this._barrelRow(z, d);

    const types = ['barrier', 'block'];
    if (F.has('gate')) types.push('gate');
    if (F.has('gap')) types.push('gap');
    let count = 1;
    if (F.has('triple')) count = R() < 0.45 ? 3 : 2;
    else if (F.has('double')) count = R() < 0.6 ? 2 : 1;
    const row = [null, null, null];
    shuffle([0, 1, 2]).slice(0, count).forEach((l) => { row[l] = pick(types); });
    // Fairness: never three blocks; one lane must always be passable.
    if (row.filter((t) => t === 'block').length === 3) row[pick([0, 1, 2])] = pick(F.has('gate') ? ['barrier', 'gate'] : ['barrier']);
    row.forEach((t, l) => { if (t) this._obstacle(t, l, z); });

    // Coins: a line, an arc over a barrier or gap, or a low line through a gate.
    const lanes = shuffle([0, 1, 2]).filter((l) => row[l] !== 'block');
    const cl = lanes[0];
    if (cl !== undefined && R() < 0.85) {
      const x = LANES[cl];
      if (row[cl] === 'barrier' || row[cl] === 'gap') {
        for (let k = -3; k <= 3; k++) this._coin(x, 0.9 + 1.0 * (1 - (k / 3.6) ** 2), z + k * 1.7);
      } else if (row[cl] === 'gate') {
        for (let k = -2; k <= 2; k++) this._coin(x, 0.55, z + k * 1.8);
      } else {
        this._coinLine(cl, z);
      }
    }

    if (d > this.nextPickup) {
      const free = [0, 1, 2].filter((l) => row[l] === null && l !== cl);
      if (free.length) {
        this._pickup(pick(free), z);
        this.nextPickup = d + 300 + R() * 250;
      }
    }

    // Tight combo: a second, single obstacle shortly after, in a lane that was open.
    if (F.has('tight') && R() < 0.35) {
      const open = [0, 1, 2].filter((l) => row[l] === null);
      if (open.length) this._obstacle(pick(['barrier', 'gate']), pick(open), z - 9);
      return 9;
    }
    return 0;
  }

  _barrelRow(z, d) {
    // The barrel rolls back toward the runner, so leave 22 m clear in front of it.
    const lane = pick([0, 1, 2]);
    const o = this._obstacle('barrel', lane, z - 22);
    o.rolling = false;
    this._coinLine((lane + 1 + (R() < 0.5 ? 1 : 0)) % 3, z - 22);
    this.lastSpecial = d;
    return 22;
  }

  _craneRow(z, d) {
    const o = this._obstacle('crane', 1, z - 6);
    o.mesh.position.x = 0;
    o.phase = R() * Math.PI * 2;
    o.omega = 2.6 + R() * 0.6;
    // Half the time the net swings over two lanes only (between the middle lane
    // and one side), so changing lane works as well as sliding.
    const side = R() < 0.5 ? 0 : (R() < 0.5 ? -1 : 1);
    o.pivotX = side * 1.1;
    o.amp = side ? 0.32 : CRANE.amp;
    o.mesh.userData.pivot.position.x = o.pivotX;
    if (side) this._coinLine(side < 0 ? 2 : 0, z - 6, 6);
    else for (let k = -2; k <= 2; k++) this._coin(0, 0.55, z - 6 + k * 1.8);
    this.lastSpecial = d;
    return 12;
  }

  _shipRow(z, d) {
    const side = R() < 0.5 ? -1 : 1;           // -1: comes from the left
    const lanesHit = R() < 0.5 ? 1 : 2;
    const oz = z - 14;
    const o = this._obstacle('ship', side < 0 ? 0 : 2, oz);
    // Tip of the bow ends at a lane edge, so either 1 or 2 lanes are blocked, never 3.
    const tip = side * (lanesHit === 1 ? 1.1 : -1.1);
    Object.assign(o, { side, lanesHit, tip, state: 'wait', bob: R() * 6 });
    o.finalX = tip + side * 1.3;                         // boat origin so the bow tip lands at `tip`
    o.mesh.rotation.set(0, side < 0 ? 0 : Math.PI, 0);
    o.mesh.position.set(o.finalX + side * SHIP.startOffset, -0.2, oz);
    o.cx = (tip + side * 3.7) / 2;                      // from the jetty edge to the bow tip
    o.hit.hw = Math.abs(tip - side * 3.7) / 2;
    o.live = false;                                       // no collision until it hits the jetty
    const hitLanes = side < 0 ? [0, 1].slice(0, lanesHit) : [2, 1].slice(0, lanesHit);
    o.markers.forEach((m, i) => {
      if (i < hitLanes.length) m.position.set(LANES[hitLanes[i]], 0.04, oz + 1.2);
      m.visible = false;
    });
    o.hitLanes = hitLanes;
    const safe = [0, 1, 2].filter((l) => !hitLanes.includes(l));
    this._coinLine(pick(safe), oz, 7);
    this.lastSpecial = d;
    return 28;
  }

  gapFor(d, speed) {
    return (Math.max(13, 27 - d / 150) + speed * 0.35) * this.diff.gap;
  }

  // Build one of every obstacle and compile its shaders up front, so the first
  // ship or crane of a run does not stall a frame.
  warm(renderer, camera, extra = []) {
    const made = ['barrier', 'gate', 'block', 'gap', 'barrel', 'crane', 'ship'].map((t) => this._obstacle(t, 1, -20));
    made.forEach((o) => o.markers?.forEach((m) => { m.visible = true; }));
    for (const p of this.pickups) p.mesh.visible = true;
    const hidden = extra.filter((o) => !o.visible);
    hidden.forEach((o) => { o.visible = true; });
    renderer.compile(this.scene, camera);
    hidden.forEach((o) => { o.visible = false; });
    for (const p of this.pickups) p.mesh.visible = false;
    made.forEach((o) => this._release(o));
  }

  // Game over: clear obstacles right around the bot so the front camera can see it.
  clearNear(pz, ahead) {
    for (const o of this.obstacles) {
      if (!o.on || o.z < pz - ahead || o.z > pz + 4) continue;
      const x = o.type === 'ship' ? o.tip : o.cx;
      this.particles?.burst(x, 0.8, o.z, 8, '#dfe7ee', { speed: 5, up: 4, size: 0.1, life: 0.45 });
      this._release(o);
    }
    for (let i = 0; i < this.coinCap; i++) {
      const c = this.coins[i];
      if (c.on && c.z > pz - ahead && c.z < pz + 4) { c.on = false; this.coinMesh.setMatrixAt(i, this._zero); }
    }
    this.coinMesh.instanceMatrix.needsUpdate = true;
    for (const p of this.pickups) if (p.on && p.z > pz - ahead) { p.on = false; p.mesh.visible = false; }
  }

  // Any live obstacle within `secs` seconds ahead of the runner?
  clearAhead(pz, speed, secs) {
    return !this.obstacles.some((o) => o.on && !o.flying && o.z < pz + 2 && o.z > pz - speed * secs - 4);
  }

  update(ctx, on) {
    const { player, dt, t, speed } = ctx;
    const pz = player.z;

    while (this.nextZ > pz - 120) {
      const d = -this.nextZ;
      const extra = this._row(this.nextZ, d);
      // Spacing uses the base speed at that distance (not a Speed boost), so a seed always gives the same course.
      this.nextZ -= this.gapFor(d, speedAt(this.diff, d)) + extra;
    }

    const pb = player.box;
    const protectedRun = ctx.powers.shield > 0 || ctx.powers.speed > 0;
    for (const o of this.obstacles) {
      if (!o.on) continue;
      if (o.flying) {
        o.vy -= 30 * dt;
        o.mesh.position.x += o.vx * dt;
        o.mesh.position.y += o.vy * dt;
        o.mesh.position.z += -speed * 0.6 * dt;
        o.mesh.rotation.x += o.spin * dt;
        o.mesh.rotation.z += o.spin * 0.6 * dt;
        if (o.mesh.position.y < -6) this._release(o);
        continue;
      }
      if (o.z - 6 > pz) { this._release(o); continue; }
      this._animateObstacle(o, ctx, on, pz, speed, t, dt);

      const h = o.hit;
      if (o.live && pb.maxX > o.cx - h.hw && pb.minX < o.cx + h.hw &&
          pb.maxZ > o.z - h.hd && pb.minZ < o.z + h.hd &&
          pb.maxY > h.y0 && pb.minY < h.y1) {
        if (protectedRun && o.type !== 'gap') {
          o.flying = true;
          o.vx = (o.cx - player.x || (Math.random() - 0.5)) * 6;
          o.vy = 9;
          o.spin = 8;
          if (o.markers) o.markers.forEach((m) => { m.visible = false; });
          on.smash(o);
        } else if (protectedRun) {
          // Shield or speed carries you over a gap.
          o.live = false;
        } else {
          on.hit(o);
          return;
        }
      }

      // Near miss: passed close beside it, or cleared it with little room to spare.
      if (o.live && !o.passed && o.z - h.hd > pb.maxZ) {
        o.passed = true;
        const lateral = Math.abs(o.cx - player.x) - (h.hw + PHYS.halfW);
        const sameLane = lateral < 0;
        const tight = sameLane
          ? (h.y0 <= 0.05 && pb.minY - h.y1 < 0.45 && pb.minY > h.y1 - 0.01)
          : lateral < 0.4;
        if (tight && o.type !== 'crane') on.near(o, Math.sign(o.cx - player.x) || 1);
      }
    }

    this._updateCoins(ctx, on, pb, pz, t, dt);
    this._updatePickups(ctx, on, pb, pz, t);
  }

  _animateObstacle(o, ctx, on, pz, speed, t, dt) {
    if (o.type === 'barrel') {
      if (!o.rolling && pz - o.z < 75) o.rolling = true;
      if (o.rolling) {
        o.z += BARREL_SPEED * dt;
        o.mesh.position.z = o.z;
        o.mesh.rotation.x += (BARREL_SPEED / 0.45) * dt;
      }
    } else if (o.type === 'crane') {
      const a = (o.amp ?? CRANE.amp) * Math.sin(t * o.omega + o.phase);
      o.mesh.userData.pivot.rotation.z = a;
      o.cx = (o.pivotX || 0) + Math.sin(a) * CRANE.reach;
      const cy = CRANE.pivotY - Math.cos(a) * CRANE.reach;
      o.hit.y0 = cy - 0.65;
      o.hit.y1 = cy + 0.65;
    } else if (o.type === 'ship') {
      const ttr = (pz - o.z) / Math.max(speed, 1);
      if (o.state === 'wait' && ttr <= SHIP.warn) { o.state = 'warn'; on.shipWarn(o); }
      if (o.state === 'warn') {
        const p = Math.min(1, (SHIP.warn - ttr) / (SHIP.warn - SHIP.impact));
        const e = p * p * p;                              // slow start, rams in fast
        o.mesh.position.x = o.finalX + o.side * SHIP.startOffset * (1 - e);
        const blink = Math.sin(t * 18) > -0.2;
        o.markers.forEach((m, i) => { m.visible = i < o.hitLanes.length && blink; });
        if (p >= 1) {
          o.state = 'wreck';
          o.live = true;
          o.markers.forEach((m) => { m.visible = false; });
          o.mesh.rotation.z = o.side * -0.08;
          on.shipImpact(o);
        }
      }
      o.mesh.position.y = -0.2 + Math.sin(t * 1.5 + o.bob) * (o.state === 'wreck' ? 0.02 : 0.12);
    }
  }

  _updateCoins(ctx, on, pb, pz, t, dt) {
    const { player } = ctx;
    const magnet = ctx.powers.magnet > 0;
    const R2 = POWERS.magnet.radius ** 2;
    const cy = player.y + 0.75;
    this._q.setFromAxisAngle(this._up, t * 3);
    for (let i = 0; i < this.coinCap; i++) {
      const c = this.coins[i];
      if (!c.on) continue;
      if (c.z - 3 > pz) { c.on = false; this.coinMesh.setMatrixAt(i, this._zero); continue; }
      if (magnet && !c.pulled) {
        const dx = c.x - player.x, dz = c.z - pz;
        if (dx * dx + dz * dz < R2) c.pulled = true;
      }
      if (c.pulled) {
        const k = Math.min(1, dt * 12);
        c.x += (player.x - c.x) * k;
        c.y += (cy - c.y) * k;
        c.z += (pz - c.z) * k;
      }
      if (Math.abs(c.x - player.x) < 0.8 && Math.abs(c.z - pz) < 0.8 &&
          c.y > pb.minY - 0.3 && c.y < pb.maxY + 0.35) {
        c.on = false;
        this.coinMesh.setMatrixAt(i, this._zero);
        on.coin(c);
        continue;
      }
      this.coinMesh.setMatrixAt(i, this._m.compose(this._v.set(c.x, c.y, c.z), this._q, this._s));
    }
    this.coinMesh.instanceMatrix.needsUpdate = true;
  }

  _updatePickups(ctx, on, pb, pz, t) {
    const { player } = ctx;
    for (const p of this.pickups) {
      if (!p.on) continue;
      if (p.z - 3 > pz) { p.on = false; p.mesh.visible = false; continue; }
      p.mesh.position.set(p.x, p.y + Math.sin(t * 3 + p.z) * 0.15, p.z);
      p.mesh.rotation.y = t * 2.2;
      if (Math.abs(p.x - player.x) < 0.95 && Math.abs(p.z - pz) < 0.9 &&
          p.y > pb.minY - 0.4 && p.y < pb.maxY + 0.5) {
        p.on = false;
        p.mesh.visible = false;
        on.power(p.type);
      }
    }
  }
}
