// Things beside the walkway: floating solar islands, an offshore wind park, a pod of dolphins and
// the whale that breaches at each milestone. All of it is for show: nothing here can be hit, and
// none of it uses the course's seeded random numbers, so challenge courses stay the same.
import * as THREE from 'three';
import { box, cyl, merged, vcMaterial } from './geo.js';
import { WATER_Y } from './water.js';

// Which stretch of the route a distance is in. After the open sea at the start the biomes repeat.
const BIOMES = [['solar', 650], ['harbour', 600], ['oil', 650], ['wind', 600], ['ice', 650], ['sea', 250]];
const CYCLE = BIOMES.reduce((s, b) => s + b[1], 0);
export function zoneAt(d) {
  if (d < 250) return 'sea';
  let u = (d - 250) % CYCLE;
  for (const [name, len] of BIOMES) { if (u < len) return name; u -= len; }
  return 'sea';
}
export const ZONE_TEXT = { solar: '☀ Floating solar farm', wind: '🌬 Offshore wind park', harbour: '⚓ Container harbour', oil: '🛢 Oil field', ice: '🧊 Ice field' };

const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

function solarGeometry() {
  const R = 9, p = [];
  const ring = new THREE.TorusGeometry(R, 0.42, 6, 28).rotateX(Math.PI / 2);
  ring.deleteAttribute('uv');
  const c = new THREE.Color('#23272e'), n = ring.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  ring.setAttribute('color', new THREE.BufferAttribute(col, 3));
  p.push(ring);
  p.push(cyl(R - 0.3, 0.06, '#a9b6c2', 0, 0.02, 0, 28));                 // the membrane
  // Rows of panels across the circle, with service gaps.
  for (let z = -R + 1.6; z <= R - 1.6; z += 1.5) {
    const half = Math.sqrt(Math.max(0, (R - 1) ** 2 - z * z));
    for (const s of [-1, 1]) {
      const len = half - 0.45;
      if (len > 0.8) p.push(box(len, 0.07, 1.15, '#1d4f9e', s * (0.45 + len / 2), 0.09, z));
    }
  }
  return merged(p.map((g) => { g.deleteAttribute('uv'); return g; }));
}

function towerGeometry() {
  const t = new THREE.CylinderGeometry(0.45, 0.85, 26, 10).translate(0, 13, 0);
  const c = new THREE.Color('#eef1f4'), n = t.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  t.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return merged([t, cyl(1.3, 3.2, '#ffc928', 0, 0.6, 0, 10), box(1.3, 1.3, 3.2, '#eef1f4', 0, 26.4, 0.4)].map((g) => { g.deleteAttribute('uv'); return g; }));
}
function rotorGeometry() {
  const p = [cyl(0.55, 0.9, '#eef1f4', 0, 0, 0, 8, Math.PI / 2)];
  for (let i = 0; i < 3; i++) {
    const b = new THREE.BoxGeometry(0.95, 12, 0.22).translate(0, 6.3, 0).rotateZ((i * Math.PI * 2) / 3);
    const c = new THREE.Color('#f6f8fa'), n = b.attributes.position.count, col = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) col.set([c.r, c.g, c.b], k * 3);
    b.setAttribute('color', new THREE.BufferAttribute(col, 3));
    p.push(b);
  }
  return merged(p.map((g) => { g.deleteAttribute('uv'); return g; }));
}

// Barge with a stack of containers: white boxes, tinted per barge.
function bargeGeometry() {
  const p = [box(4.6, 1.0, 11, '#8a8f96', 0, 0.1, 0)];
  for (let i = 0; i < 3; i++) for (let j = 0; j < (i === 1 ? 3 : 2); j++) p.push(box(2.0, 1.5, 3.2, j % 2 ? '#ffffff' : '#e6e6e6', (j % 2 ? 1.05 : -1.05) * (j < 2 ? 1 : 0), 1.35 + (j < 2 ? 0 : 1.5), (i - 1) * 3.4));
  return merged(p);
}
// Gantry crane on a quay block.
function gantryGeometry() {
  const R = '#d8452f', D = '#2a2e36';
  return merged([
    box(9, 2.2, 9, '#9aa3ad', 0, 0.4, 0),
    box(0.7, 16, 0.7, R, -3, 9.5, -3), box(0.7, 16, 0.7, R, 3, 9.5, -3), box(0.7, 16, 0.7, R, -3, 9.5, 3), box(0.7, 16, 0.7, R, 3, 9.5, 3),
    box(7, 0.8, 7, R, 0, 17.6, 0), box(22, 1.0, 1.2, R, 5, 18.4, 0), box(1.6, 1.4, 1.6, D, 9, 17.3, 0), box(0.14, 7, 0.14, D, 9, 13.5, 0),
    box(2.2, 1.5, 3.2, '#2f7fd6', 9, 9.4, 0),
  ]);
}
// Oil platform: legs, deck, quarters, derrick and a flare boom.
function rigGeometry() {
  const Y = '#ffc928', G = '#7d858e', D = '#3d454e';
  const p = [box(16, 1.4, 12, G, 0, 9, 0), box(6, 4, 5, '#eef1f4', -4, 11.7, -2), box(5.2, 0.4, 4.4, '#d83a2e', -4, 13.9, -2), box(9, 0.5, 0.6, D, 10.5, 11.5, 4, 0, 0, 0.5)];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(box(1.5, 11, 1.5, Y, sx * 6.5, 3.5, sz * 4.5));
  for (let i = 0; i < 4; i++) p.push(box(3.2 - i * 0.6, 3.2, 3.2 - i * 0.6, i % 2 ? '#d83a2e' : '#eef1f4', 3.5, 11.3 + i * 3.2, 1));
  return merged(p);
}
function icebergGeometry() {
  const W = '#f4fbff', B = '#bfe4f5';
  return merged([
    box(6, 2.4, 5, B, 0, 0.3, 0, 0, 0.3), box(4.2, 3.2, 3.6, W, 0.4, 2.2, 0.2, 0, 0.7, 0.08), box(2.2, 2.8, 2.0, W, -0.3, 4.6, 0, 0.1, 0.2, -0.12),
    box(2.6, 1.4, 2.4, B, -2.6, 0.5, 1.4, 0, 0.9),
  ]);
}
// A flat floe with a penguin on it.
function floeGeometry() {
  const K = '#20242b', W = '#ffffff', O = '#ff9a2e';
  return merged([
    box(3.6, 0.5, 3.0, '#f4fbff', 0, 0.05, 0, 0, 0.4), box(2.2, 0.4, 2.4, '#d9f0fa', 1.6, 0, 1.2, 0, 1.1),
    box(0.5, 0.8, 0.42, K, 0, 0.75, 0), box(0.36, 0.56, 0.06, W, 0, 0.7, 0.22), box(0.4, 0.36, 0.38, K, 0, 1.3, 0),
    box(0.16, 0.08, 0.2, O, 0, 1.26, 0.26), box(0.1, 0.5, 0.3, K, -0.3, 0.8, 0, 0, 0, 0.25), box(0.1, 0.5, 0.3, K, 0.3, 0.8, 0, 0, 0, -0.25),
    box(0.18, 0.06, 0.3, O, -0.13, 0.33, 0.08), box(0.18, 0.06, 0.3, O, 0.13, 0.33, 0.08),
  ]);
}

// Blocky whale, nose toward +X, about 13 m long.
function whaleGeometry() {
  const D = '#44719f', L = '#eef4f8';
  return merged([
    box(7, 2.4, 2.4, D, 0, 0, 0), box(2.2, 2.1, 2.2, D, 4.4, -0.05, 0), box(2.8, 1.7, 1.7, D, -4.7, 0.1, 0),
    box(2.2, 1.0, 1.0, D, -6.9, 0.2, 0), box(1.3, 0.28, 4.4, D, -8.3, 0.3, 0),
    box(9.6, 0.5, 2.0, L, 0.9, -1.2, 0), box(1.0, 0.8, 0.22, D, -2, 1.5, 0),
    box(1.7, 0.26, 1.5, D, 1.6, -0.95, 1.8, 0.5), box(1.7, 0.26, 1.5, D, 1.6, -0.95, -1.8, -0.5),
    box(0.28, 0.28, 0.1, '#0c0f14', 4.6, 0.25, 1.12), box(0.28, 0.28, 0.1, '#0c0f14', 4.6, 0.25, -1.12),
  ]);
}
function dolphinGeometry() {
  const D = '#6f8da6';
  return merged([
    box(1.7, 0.5, 0.5, D, 0, 0, 0), box(0.6, 0.24, 0.24, D, 1.1, -0.05, 0), box(0.6, 0.3, 0.3, D, -1.1, 0.02, 0),
    box(0.4, 0.1, 0.8, D, -1.55, 0.05, 0), box(0.34, 0.32, 0.08, D, -0.05, 0.38, 0), box(1.5, 0.12, 0.4, '#e3ebf1', 0.1, -0.24, 0),
  ]);
}

const SOLAR_N = 14, SOLAR_GAP = 15, WIND_N = 6, WIND_GAP = 42;
const TINTS = ['#d8452f', '#2f7fd6', '#2fa35a', '#ff8a1f', '#f4f4ee', '#8a5ad6'].map((c) => new THREE.Color(c));

export class Scenery {
  // spray: a Particles pool for splashes. onSplash(big): sound and shake hook.
  constructor(scene, spray, onSplash) {
    this.spray = spray;
    this.onSplash = onSplash;
    const inst = (geo, mat, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      return m;
    };
    this.solar = inst(solarGeometry(), vcMaterial, SOLAR_N);
    this.solar.receiveShadow = true;
    this.towers = inst(towerGeometry(), vcMaterial, WIND_N);
    this.rotors = inst(rotorGeometry(), vcMaterial, WIND_N);
    this.lightMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    this.lights = inst(new THREE.SphereGeometry(0.4, 8, 6), this.lightMat, WIND_N);

    // Biome props. Each kind sits in numbered slots along the route and shows only inside its zone.
    this.flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a1f });
    this.props = [
      { zone: 'harbour', gap: 14, mesh: inst(bargeGeometry(), vcMaterial, 12), tint: true,
        at: (k, t, o) => { o.x = (k % 2 ? -1 : 1) * (11 + hash(k) * 7); o.y = WATER_Y + Math.sin(t * 1.2 + k) * 0.06; o.ry = (hash(k + 2) - 0.5) * 0.3; o.s = 1; } },
      { zone: 'harbour', gap: 75, mesh: inst(gantryGeometry(), vcMaterial, 4),
        at: (k, t, o) => { const side = k % 2 ? -1 : 1; o.x = side * 22; o.y = WATER_Y; o.ry = side > 0 ? Math.PI : 0; o.s = 1; } },
      { zone: 'oil', gap: 120, mesh: inst(rigGeometry(), vcMaterial, 3),
        at: (k, t, o) => { const side = k % 2 ? -1 : 1; o.x = side * (30 + hash(k) * 14); o.y = WATER_Y - 1; o.ry = side > 0 ? Math.PI : 0; o.s = 1.25; } },
      { zone: 'oil', gap: 120, mesh: inst(new THREE.ConeGeometry(1.1, 4.2, 6), this.flameMat, 3),
        at: (k, t, o) => { const side = k % 2 ? -1 : 1; o.x = side * (30 + hash(k) * 14) - side * 18; o.y = WATER_Y + 18.2 + Math.sin(t * 17 + k) * 0.2; o.z = -side * 5; o.ry = t * 3; o.s = 1 + Math.sin(t * 23 + k) * 0.12; } },
      { zone: 'ice', gap: 17, mesh: inst(icebergGeometry(), vcMaterial, 12),
        at: (k, t, o) => { o.x = (k % 2 ? -1 : 1) * (13 + hash(k) * 34); o.y = WATER_Y - 0.6 + Math.sin(t * 0.7 + k) * 0.1; o.ry = hash(k + 4) * 6; o.s = 0.8 + hash(k + 8) * 1.6; } },
      { zone: 'ice', gap: 23, mesh: inst(floeGeometry(), vcMaterial, 9),
        at: (k, t, o) => { const side = k % 2 ? -1 : 1; o.x = side * (6.3 + hash(k + 1) * 2.4); o.y = WATER_Y + 0.05 + Math.sin(t * 1.3 + k) * 0.05; o.ry = -side * (1.2 + Math.sin(t * 0.8 + k) * 0.25); o.s = 1; } },
    ];
    for (const p of this.props) {
      p.n = p.mesh.count;
      p.mesh.castShadow = false;
      if (p.tint) for (let i = 0; i < p.n; i++) p.mesh.setColorAt(i, TINTS[0]);
    }
    this._o = { x: 0, y: 0, z: 0, ry: 0, s: 1 };

    this.whale = new THREE.Group();
    this.whalePitch = new THREE.Group();
    const wm = new THREE.Mesh(whaleGeometry(), vcMaterial);
    wm.castShadow = true;
    wm.frustumCulled = false;
    this.whalePitch.add(wm);
    this.whale.add(this.whalePitch);
    this.whale.visible = false;
    scene.add(this.whale);
    this.w = null;

    this.dolphins = [];
    const dg = dolphinGeometry();
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group(), pitch = new THREE.Group(), m = new THREE.Mesh(dg, vcMaterial);
      m.frustumCulled = false;
      m.castShadow = true;
      pitch.add(m); g.add(pitch);
      g.rotation.y = Math.PI / 2;      // nose toward -Z, the way the bot runs
      g.visible = false;
      scene.add(g);
      this.dolphins.push({ g, pitch, wet: true });
    }
    this.pod = null;
    this.podIn = 8;

    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler();
    this._v = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._s2 = new THREE.Vector3();
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.zone = 'sea';
  }

  reset() {
    this.w = null;
    this.whale.visible = false;
    this.pod = null;
    this.podIn = 6 + Math.random() * 6;
    for (const d of this.dolphins) d.g.visible = false;
  }

  // mode 'cross': leaps right over the walkway at z. mode 'side': breaches alongside, ahead of the bot.
  breach(mode, z, speed) {
    const side = Math.random() < 0.5 ? -1 : 1;
    this.w = { mode, side, z: mode === 'cross' ? z : z - speed * 1.5 - 14, t: mode === 'cross' ? 0.2 : 0, dur: mode === 'cross' ? 1.9 : 2.8, in: false, out: false };
    this.whale.rotation.y = mode === 'cross' ? (side > 0 ? Math.PI : 0) : Math.PI / 2;
    this.whale.visible = true;
  }

  _splash(x, z, big) {
    const n = big ? 46 : 12;
    this.spray.burst(x, WATER_Y + 0.1, z, n, '#ffffff', { speed: big ? 6 : 2, up: big ? 11 : 4.5, size: big ? 0.3 : 0.12, life: big ? 1.3 : 0.6, spread: big ? 3.2 : 0.6 });
    this.spray.burst(x, WATER_Y + 0.1, z, n >> 1, '#bfe6f7', { speed: big ? 9 : 3, up: big ? 6 : 2.5, size: big ? 0.22 : 0.1, life: big ? 1.0 : 0.5, spread: big ? 2 : 0.5 });
    this.onSplash?.(big);
  }

  // c: { dt, rawDt, playerZ, distance, speed, t, night, playing }
  update(c) {
    const { dt, playerZ, distance, t } = c;
    this.zone = zoneAt(distance);

    // Solar islands and turbines sit in numbered slots along the route; a slot shows only inside its zone.
    let k0 = Math.floor((distance - 30) / SOLAR_GAP);
    for (let i = 0; i < SOLAR_N; i++) {
      const k = k0 + i, d = k * SOLAR_GAP;
      if (k < 0 || zoneAt(d) !== 'solar' || zoneAt(d + 12) !== 'solar' || zoneAt(d - 12) !== 'solar') { this.solar.setMatrixAt(i, this._zero); continue; }
      const side = k % 2 ? -1 : 1, x = side * (15.5 + hash(k) * 9 + (k % 4 < 2 ? 0 : 21));
      const ph = hash(k + 0.5) * 6;
      this._e.set(Math.sin(t * 0.9 + ph) * 0.012, hash(k + 9) * 3, Math.cos(t * 0.8 + ph) * 0.012);
      this._v.set(x, WATER_Y + 0.22 + Math.sin(t * 1.1 + ph) * 0.05, -d);
      this.solar.setMatrixAt(i, this._m.compose(this._v, this._q.setFromEuler(this._e), this._s));
    }
    this.solar.instanceMatrix.needsUpdate = true;

    k0 = Math.floor((distance - 30) / WIND_GAP);
    for (let i = 0; i < WIND_N; i++) {
      const k = k0 + i, d = k * WIND_GAP;
      if (k < 0 || zoneAt(d) !== 'wind') {
        for (const m of [this.towers, this.rotors, this.lights]) m.setMatrixAt(i, this._zero);
        continue;
      }
      const side = k % 2 ? -1 : 1, x = side * (24 + hash(k + 3) * 30);
      this._v.set(x, WATER_Y - 0.4, -d);
      this.towers.setMatrixAt(i, this._m.compose(this._v, this._q.identity(), this._s));
      this._v.set(x, WATER_Y + 26, -d + 2.3);
      this.rotors.setMatrixAt(i, this._m.compose(this._v, this._q.setFromEuler(this._e.set(0, 0, t * (0.9 + hash(k) * 0.5) + k)), this._s));
      this._v.set(x, WATER_Y + 27.4, -d);
      this.lights.setMatrixAt(i, this._m.compose(this._v, this._q.identity(), this._s));
    }
    for (const m of [this.towers, this.rotors, this.lights]) m.instanceMatrix.needsUpdate = true;
    const blink = Math.sin(t * 3.2) > 0.2 ? 1 : 0.12;
    this.lightMat.color.setRGB(1, 0.16, 0.1).multiplyScalar((0.6 + c.night * 5) * blink);

    for (const p of this.props) {
      const first = Math.floor((distance - 40) / p.gap), o = this._o;
      for (let i = 0; i < p.n; i++) {
        // Each slot keeps the same instance number as it comes closer, so tints stay put.
        const k = first + ((i - first) % p.n + p.n) % p.n, d = k * p.gap;
        if (k < 1 || zoneAt(d) !== p.zone || zoneAt(d + 14) !== p.zone || zoneAt(d - 14) !== p.zone) { p.mesh.setMatrixAt(i, this._zero); continue; }
        o.z = 0;
        p.at(k, t, o);
        this._v.set(o.x, o.y, -d + o.z);
        this._e.set(0, o.ry, 0);
        p.mesh.setMatrixAt(i, this._m.compose(this._v, this._q.setFromEuler(this._e), this._s2.setScalar(o.s)));
        if (p.tint) p.mesh.setColorAt(i, TINTS[Math.floor(hash(k + 5) * TINTS.length)]);
      }
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.tint && p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
    this.flameMat.color.setRGB(1, 0.5, 0.1).multiplyScalar(2.6 + c.night * 2.5 + Math.sin(t * 31) * 0.5);

    // Whale
    const w = this.w;
    if (w) {
      w.t += w.mode === 'cross' ? c.rawDt : dt;      // the leap over the walkway runs in real time through the slow-motion swoop
      const u = w.t / w.dur;
      if (u >= 1) { this.w = null; this.whale.visible = false; }
      else {
        const y = -3.4 + 8.4 * Math.sin(Math.PI * u), vy = 8.4 * Math.PI * Math.cos(Math.PI * u);
        let x, z, vh;
        if (w.mode === 'cross') { x = w.side * (13 - 26 * u); z = w.z; vh = 26; }
        else { x = w.side * 10.5; z = w.z - 16 * u; vh = 16; }
        this.whale.position.set(x, y, z);
        this.whalePitch.rotation.z = Math.atan2(vy, vh);
        this.whalePitch.rotation.x = u * 2.2;                 // a slow roll through the leap
        if (!w.out && y > WATER_Y - 1) { w.out = true; this._splash(x, z, true); }
        if (w.out && !w.in && u > 0.5 && y < WATER_Y + 0.6) { w.in = true; this._splash(x, z, true); }
      }
    }

    // Dolphins: now and then a pod leaps along beside the walkway for a few seconds.
    if (!this.pod) {
      if (c.playing && (this.podIn -= dt) <= 0) {
        this.pod = { t: 0, side: Math.random() < 0.5 ? -1 : 1, z: playerZ - 6 };
        for (const d of this.dolphins) { d.g.visible = true; d.wet = true; }
      }
    } else {
      const p = this.pod;
      p.t += dt;
      p.z -= (c.speed + 2.5) * dt;
      this.dolphins.forEach((d, i) => {
        const ph = p.t * 2.4 - i * 0.8;
        const y = WATER_Y - 0.55 + 1.75 * Math.sin(ph);
        d.g.position.set(p.side * (5.6 + i * 1.1), y, p.z - 4 - i * 2.4);
        d.pitch.rotation.z = Math.atan(Math.cos(ph) * 0.95);
        const wet = y < WATER_Y;
        if (wet !== d.wet && ph > 0) { d.wet = wet; this._splash(d.g.position.x, d.g.position.z, false); }
      });
      if (p.t > 7 || !c.playing) {
        this.pod = null;
        this.podIn = 12 + Math.random() * 16;
        for (const d of this.dolphins) d.g.visible = false;
      }
    }
  }
}
