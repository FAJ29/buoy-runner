// The winter season's models: a small fishing harbor in snow (red cabins on stilts, fishing boats with
// lights up the mast, racks of drying fish, spruce islets), the lanterns at the rail and the scarf.
// Everything is built at load, before warm(), and nothing is made in a run.
import * as THREE from 'three';
import { blob, box, rbox, cyl, cone, hull, rock, strut, sheet, tube, merged, vcMaterial } from './geo.js';
import { WATER_Y } from './water.js';
import { LANTERN, lanternAt, lanternSide } from './season.js';

const SNOW = '#f3f8fc', hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// Snow on whatever faces up: works on any vertex-coloured model, adds no triangles.
const _snow = new THREE.Color(SNOW), _c = new THREE.Color();
export function snowed(geo, from = 0.55) {
  const n = geo.attributes.normal, c = geo.attributes.color;
  for (let i = 0; i < n.count; i++) {
    const k = Math.min(1, Math.max(0, (n.getY(i) - from) / 0.25));
    if (k > 0) { _c.fromBufferAttribute(c, i).lerp(_snow, k * 0.95); c.setXYZ(i, _c.r, _c.g, _c.b); }
  }
  return geo;
}

// One cabin on stilts: ridge along X, gables at both ends, snow on the roof. Windows look toward +Z.
const CABINS = [['#a8322b', -6.2, 0, 1], ['#c98a2b', 0, -1.4, 0.88], ['#a8322b', 5.8, 0.4, 0.95]];
function cabin(p, wall, x, z, s) {
  const W = '#eef1f0', D = '#4a3a30', w = 4.4 * s, d = 3.8 * s, h0 = 1.5, h1 = h0 + 2.5 * s, top = h1 + 1.75 * s;
  p.push(box(w, h1 - h0, d, wall, x, (h0 + h1) / 2, z));
  for (const e of [-1, 1]) {
    p.push(sheet([x + e * w / 2, h1, z - d / 2], [x + e * w / 2, h1, z + d / 2], [x + e * w / 2, top, z], [x + e * w / 2, top, z], wall, 0, [1, 0, 0], 1, 1));
    for (const q of [-1, 1]) p.push(box(0.16, h1 - h0, 0.16, W, x + e * w / 2, (h0 + h1) / 2, z + q * d / 2));      // white corner boards
  }
  // Roof: a dark slab each side with a thick, soft blanket of snow on it.
  const run = d / 2 + 0.35, rise = (top - h1) * run / (d / 2), len = Math.hypot(run, rise), a = Math.atan2(rise, run);
  for (const q of [-1, 1]) {
    p.push(box(w + 0.6, 0.12, len, D, x, top - rise / 2, z + q * run / 2, q * a));
    p.push(rbox(w + 0.7, 0.34, len + 0.05, SNOW, x, top - rise / 2 + 0.2, z + q * run / 2, q * a, 0, 0, 0.15));
  }
  p.push(box(0.5, 1.2, 0.5, '#7b5a4c', x + w * 0.25, top + 0.2, z - 0.4), rbox(0.6, 0.2, 0.6, SNOW, x + w * 0.25, top + 0.85, z - 0.4));
  for (const e of [-1, 1]) for (const q of [-1, 1]) p.push(cyl(0.13, 2.8, D, x + e * w * 0.42, 0.2, z + q * d * 0.4, 6));
  for (const e of [-0.27, 0.27]) p.push(box(0.98 * s, 0.98 * s, 0.06, W, x + e * w, h0 + 1.35 * s, z + d / 2 + 0.02));
}
function cabinsGeometry() {
  const D = '#6b5444', p = [];
  for (const [c, x, z, s] of CABINS) cabin(p, c, x, z, s);
  // The quay in front of them, with its snow swept to the edge, and the skerry behind.
  p.push(rbox(18.5, 0.3, 5.6, D, 0, 1.4, 1.4, 0, 0, 0, 0.1), rbox(18.3, 0.22, 0.9, SNOW, 0, 1.62, 3.6, 0, 0, 0, 0.1));
  for (let i = 0; i < 6; i++) p.push(cyl(0.15, 3, D, -8 + i * 3.2, 0, 3.7, 6));
  p.push(rock(12, 2.2, 6, '#66717c', 0, 0, -7, 21, 0.26, 14), rock(6, 3.4, 4, '#77828d', 3, 0.6, -9, 22, 0.3, 10));
  return snowed(merged(p), 0.6);
}
function cabinWindows() {
  const p = [];
  for (const [, x, z, s] of CABINS) for (const e of [-0.27, 0.27]) for (const a of [-1, 1]) for (const b of [-1, 1])
    p.push(box(0.36 * s, 0.36 * s, 0.06, '#ffffff', x + e * 4.4 * s + a * 0.21 * s, 1.5 + 1.35 * s + b * 0.21 * s, z + 1.9 * s + 0.05));
  return merged(p);
}

// A sjark: the small Norwegian coastal fishing boat. High bow, wheelhouse aft, bow toward -Z.
const MAST = [0, 6.4, 0.6], BOW = [0, 1.9, -4.2], STERN = [0, 2.1, 4.2];
function boatGeometry() {
  const W = '#f1f4f5', B = '#1f5c94', D = '#2a2e36';
  return snowed(merged([
    hull(8.6, 3.1, 1.5, W, 0, 1.15, 0, { bow: 0.5 }), rbox(2.9, 0.22, 7.0, B, 0, 1.12, 0.5, 0, 0, 0, 0.1),
    strut([0, 1.0, -3.4], BOW, 0.12, D, 6), rbox(2.0, 2.0, 2.2, W, 0, 2.2, 2.0, 0, 0, 0, 0.2), rbox(2.3, 0.18, 2.6, B, 0, 3.25, 1.95, 0, 0, 0, 0.08),
    rbox(1.7, 0.6, 0.08, D, 0, 2.65, 0.9, 0, 0, 0, 0.03), strut([0, 1.1, 0.6], MAST, 0.09, D, 6), strut([0, 2.6, 0.6], [0, 4.2, -2.4], 0.06, D, 5),
    cyl(0.45, 0.7, '#e07b28', 0.7, 1.5, -1.4, 10), rbox(1.0, 0.6, 1.2, '#3b7f5a', -0.6, 1.45, -1.2, 0, 0, 0, 0.1),
  ]), 0.7);
}
// Bulbs on a line from bow to mast top to stern.
const bulb = (x, y, z, r = 0.09) => { const g = new THREE.SphereGeometry(r, 7, 5).toNonIndexed().translate(x, y, z); g.deleteAttribute('uv'); return g; };
function boatLights() {
  const p = [];
  for (const end of [BOW, STERN]) for (let i = 0; i <= 8; i++) {
    const u = i / 8, sag = Math.sin(Math.PI * u) * 0.35;
    p.push(bulb(0, end[1] + (MAST[1] - end[1]) * u - sag, end[2] + (MAST[2] - end[2]) * u, 0.1));
  }
  for (const s of [-1, 1]) p.push(new THREE.BoxGeometry(0.05, 0.55, 1.1).toNonIndexed().translate(s * 1.0, 2.6, 2.0));
  p.forEach((g) => g.deleteAttribute('uv'));
  return merged(p);
}

// A hjell: the open timber rack where cod hangs to dry all winter, on a bare skerry.
function rackGeometry() {
  const T = '#8a7461', F = '#c9bda6', p = [rock(8.5, 1.5, 6.5, '#6b757f', 0, 0.1, 0, 31, 0.22, 14)];
  for (const z of [-3.6, 0, 3.6]) p.push(strut([-3, 1, z], [0.25, 6.2, z], 0.12, T, 6), strut([3, 1, z], [-0.25, 6.2, z], 0.12, T, 6));
  for (const [x, y] of [[0, 5.8], [-1.05, 4.2], [1.05, 4.2], [-2.0, 2.7], [2.0, 2.7]]) {
    p.push(strut([x, y, -4.2], [x, y, 4.2], 0.07, T, 5));
    for (let i = 0; i < 11; i++) p.push(cone(0.13, 0.85, F, x + (i % 2 ? 0.12 : -0.12), y - 0.45, -3.8 + i * 0.76, 4));
  }
  return snowed(merged(p), 0.5);
}

// Takes the place of the palm island.
function spruceIslet() {
  const p = [rock(9.5, 1.9, 9, '#69747e', 0, 0.1, 0, 41, 0.24, 14), rock(5, 2.1, 4.6, '#7a858f', 1, 0.9, -0.8, 42, 0.26, 12)];
  for (const [x, z, k] of [[0.6, -1, 1.25], [-2.6, 0.8, 0.95], [3.6, 0.6, 0.85], [-0.8, 2.8, 0.7], [2.4, -3.2, 1]]) {
    p.push(cyl(0.2 * k, 1.6 * k, '#5a4332', x, 2.4, z, 6));
    for (let i = 0; i < 4; i++) {
      const r = (1.75 - i * 0.4) * k, y = 3.3 + i * 1.15 * k;
      p.push(cone(r, 1.9 * k, '#24503f', x, y, z, 9), cone(r * 0.72, 1.25 * k, i % 2 ? SNOW : '#dfeaf2', x, y + 0.36 * k, z, 9));
    }
  }
  return snowed(merged(p), 0.62);
}

// Changes the scenery's list of kinds for winter: new pieces, and snow on the ones that stay.
export function dressScenery(kinds, glow) {
  const sd = (k, j = 0) => ((k + j) % 2 ? -1 : 1);
  const swap = { island: spruceIslet };
  for (const p of kinds) {
    if (swap[p.piece]) { p.geo.dispose(); p.geo = swap[p.piece](); }
    else if (['lighthouse', 'barges', 'crane'].includes(p.piece) || (p.piece === 'rig' && !p.mat)) snowed(p.geo);
  }
  const cabins = (k, j, t, o) => { const s = sd(k, j); o.x = s * (15.5 + hash(k * 2 + j) * 5 + j * 3); o.y = WATER_Y - 0.4; o.z = j * 21 - 9; o.ry = -s * (Math.PI / 2 - 0.22 + hash(k + j) * 0.25); };
  const boat = (k, j, t, o) => { const s = sd(k); o.x = s * (10 + hash(k + 71) * 7); o.y = WATER_Y - 0.25 + Math.sin(t * 1.2 + k) * 0.1; o.ry = (hash(k + 72) - 0.5) * 0.9; o.rz = Math.sin(t * 1.05 + k) * 0.045; };
  kinds.push(
    { piece: 'cabins', per: 2, geo: cabinsGeometry(), at: cabins },
    { piece: 'cabins', per: 2, geo: cabinWindows(), mat: glow, at: cabins },
    { piece: 'sjark', per: 1, geo: boatGeometry(), at: boat },
    { piece: 'sjark', per: 1, geo: boatLights(), mat: glow, at: boat },
    { piece: 'hjell', per: 1, geo: rackGeometry(), at: (k, j, t, o) => { o.x = sd(k) * (17 + hash(k + 81) * 9); o.y = WATER_Y - 0.4; o.ry = hash(k + 82) * 3; } },
  );
}

// ---------- the walkway ----------
// Snow swept off the lanes and banked against the rails. arches: poles with a string of bulbs across.
export function deckSnow(parts, TILE, arches) {
  for (const s of [-1, 1]) {
    const pts = [], r = [];
    // It runs a little past both ends of the tile, where the tube closes to a point, so tiles join up.
    for (let i = -1; i <= 13; i++) { const q = (i + 12) % 12; pts.push([s * (3.5 + (hash(q + s * 7) - 0.5) * 0.12), 0, -i * TILE / 12]); r.push(0.22 + hash(q + 20 + s) * 0.08); }
    const g = tube(pts, r, SNOW, { radial: 6, steps: 28 });
    g.deleteAttribute('uv'); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count * 2).fill(0), 2));
    parts.push(g);
    if (arches) for (const z of ARCH_Z) parts.push(cyl(0.06, ARCH_H, '#3a3f47', s * 3.62, ARCH_H / 2, -z, 6));
  }
}
const ARCH_Z = [7, 19], ARCH_H = 5.7;
export function archBulbs() {
  const p = [];
  for (const z of ARCH_Z) for (let i = 0; i <= 14; i++) { const u = i / 14; p.push(bulb((u - 0.5) * 7.2, ARCH_H - 0.05 - Math.sin(Math.PI * u) * 0.75, -z, 0.06)); }
  return p;
}

// ---------- lanterns at the rail ----------
const N = 5;           // drawn at once: one behind the bot and four ahead
export class Lanterns {
  // hooks: { blocked(d), lit(x, y, z) }
  constructor(scene, hooks) {
    this.hooks = hooks;
    const D = '#2a2e36';
    const inst = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, N); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; };
    // An iron post with a hook, the lantern hanging over the deck side.
    this.post = inst(snowed(merged([
      cyl(0.075, 3.1, D, 0, 1.55, 0, 8), strut([0, 3.02, 0], [-0.55, 3.02, 0], 0.05, D, 6),
      cone(0.46, 0.34, D, -0.55, 2.78, 0, 10), cyl(0.36, 0.09, D, -0.55, 1.72, 0, 10),
      ...[0, 1, 2, 3].map((i) => cyl(0.028, 0.95, D, -0.55 + Math.cos(i * 1.571 + 0.785) * 0.33, 2.2, Math.sin(i * 1.571 + 0.785) * 0.33, 4)),
    ])), vcMaterial);
    this.flame = inst(new THREE.SphereGeometry(0.28, 12, 10).scale(1, 1.35, 1).translate(-0.55, 2.2, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
    this._up = new THREE.Vector3(0, 1, 0);
    this.cold = new THREE.Color(0.35, 0.75, 1.5); this.warm = new THREE.Color(5, 2.3, 0.6);
    for (let i = 0; i < N; i++) this.flame.setColorAt(i, this.cold);
    this.lit = new Float32Array(16);      // by lantern number modulo 16: 0 cold, else the time it was lit
    this.reset();
  }

  reset() { this.n = 0; this.first = -1; this.lit.fill(0); this.count = 0; }

  // d: distance; on: lanterns stand (not in the tutorial); play: a run is going.
  update(d, player, on, play, t) {
    this.post.visible = this.flame.visible = on;
    if (!on) return;
    // It lights a few metres early, so you see it catch before it is behind you.
    while (lanternAt(this.n) <= d + LANTERN.lead) {
      const n = this.n++, side = lanternSide(n);
      this.lit[(n + 8) % 16] = 0;        // clear a slot well before it is used again
      if (play && !this.hooks.blocked(lanternAt(n)) && player.y > -1 && Math.abs(player.x - side * 2.2) < LANTERN.reach) {
        this.lit[n % 16] = t || 1e-3;
        this.count++;
        this.hooks.lit(side * 2.91, 2.2, -lanternAt(n));
      }
    }
    const first = Math.max(0, this.n - 1);        // the one just lit stays in view until the next is reached
    for (let i = 0; i < N; i++) {
      const n = first + i, at = lanternAt(n), side = lanternSide(n), hide = this.hooks.blocked(at), lit = this.lit[n % 16];
      this._q.setFromAxisAngle(this._up, side > 0 ? 0 : Math.PI);
      this._p.set(side * 3.46, 0, -at);
      this._s.setScalar(hide ? 0 : 1);
      this.post.setMatrixAt(i, this._m.compose(this._p, this._q, this._s));
      this.flame.setMatrixAt(i, this._m);
      this.flame.setColorAt(i, lit ? this.warm : this.cold);
    }
    this.post.instanceMatrix.needsUpdate = this.flame.instanceMatrix.needsUpdate = true;
    this.flame.instanceColor.needsUpdate = true;
  }
}

// ---------- the scarf ----------
// Sits under the visor; two ends trail behind. Hang it on the bot's model (face toward +Z).
export class Scarf {
  constructor(model) {
    const R = new THREE.Color('#c23a34'), W = new THREE.Color('#f1ece0');
    const stripe = (g, f) => {
      const n = g.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) (f(i) ? W : R).toArray(c, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return g;
    };
    this.root = new THREE.Group();
    const rg = new THREE.TorusGeometry(0.515, 0.085, 10, 48).toNonIndexed();
    // Whole segments get one colour, so the stripes have clean edges.
    const ring = new THREE.Mesh(stripe(rg, (i) => { const seg = Math.floor(i / 6) % 48; return seg % 6 < 2; }), vcMaterial);
    ring.rotation.x = Math.PI / 2; ring.scale.set(1, 0.92, 1.15); ring.position.y = 0.9;
    this.root.add(ring);
    this.tails = [];
    for (const [x, len] of [[0.2, 0.72], [0.34, 0.56]]) {
      const g = new THREE.BoxGeometry(0.15, len, 0.05, 1, 8, 1).toNonIndexed().translate(0, -len / 2, 0), q = g.attributes.position;
      const m = new THREE.Mesh(stripe(g, (i) => { const f = i - (i % 3), y = (q.getY(f) + q.getY(f + 1) + q.getY(f + 2)) / 3; return Math.floor((-y / len) * 8) % 3 === 1; }), vcMaterial);
      m.position.set(x, 0.9, -0.52);
      this.root.add(m);
      this.tails.push(m);
    }
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.root.visible = false;
    model.add(this.root);
  }

  // The faster the run, the higher the ends fly.
  update(speed, t) {
    if (!this.root.visible) return;
    const lift = Math.min(1.25, 0.12 + speed * 0.045);
    this.tails.forEach((m, i) => { m.rotation.x = lift + Math.sin(t * (6 + speed * 0.3) + i * 1.4) * (0.06 + speed * 0.006); m.rotation.z = Math.sin(t * 3.1 + i) * 0.1; });
  }
}
