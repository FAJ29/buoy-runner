// Things beside the walkway: islands, surfers, floating solar, wind turbines, oil rigs, a kraken, a pod
// of dolphins and the whale that breaches at each milestone. All of it is for show: nothing here can be hit, and
// none of it uses the course's seeded random numbers, so challenge courses stay the same.
import * as THREE from 'three';
import { diveAt, gutAt } from './ride.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { blob, dome, tube, rock, rbox, hull, sheet, strut, box, cyl, cone, merged, vcMaterial } from './geo.js';
import { WATER_Y, WAVES, seaUniforms, seaMaterial } from './water.js';
import { bendUniforms } from './bend.js';
import { SEASON } from './season.js';
import { dressScenery } from './winter.js';

// Which stretch of the route a distance is in. The farther from shore, the stranger the sea: first the
// coast, then floating solar, offshore wind, a shipping lane and the oil field. Past those the ice
// field and the deep (kraken water) take turns for as long as the run lasts. A short stretch of open
// sea separates every two themed stretches.
const ROUTE = [['coast', 200], ['solar', 500], ['sea', 100], ['wind', 550], ['sea', 100], ['harbour', 250], ['sea', 100], ['oil', 650], ['sea', 100]];
const FAR = [['ice', 450], ['sea', 100], ['deep', 700], ['sea', 100]];
const ROUTE_LEN = ROUTE.reduce((s, b) => s + b[1], 0), FAR_LEN = FAR.reduce((s, b) => s + b[1], 0);
export function zoneAt(d) {
  if (gutAt(d) >= 0) return 'gut';
  if (diveAt(d) >= 0) return 'dive';
  let u = Math.max(0, d), list = ROUTE;
  if (u >= ROUTE_LEN) { u = (u - ROUTE_LEN) % FAR_LEN; list = FAR; }
  for (const [name, len] of list) { if (u < len) return name; u -= len; }
  return 'sea';
}
export const ZONE_TEXT = { solar: '☀ Floating solar farm', wind: '🌬 Offshore wind park', harbour: '⚓ Shipping lane', oil: '🛢 Oil field', ice: '🧊 Ice field', deep: '🐙 The deep', dive: '🌀 Whirlpool! Going under…', gut: '🐙 Swallowed! Jump, slide and dodge what it ate' };

// What stands beside the walkway. The route is cut into beats of BEAT metres and each beat holds one
// piece or nothing ('open' is empty water). ODDS gives each zone's mix in percent. The pieces are
// dealt, not rolled: every piece earns its share each beat and the one that is owed the most comes
// next, with a little noise. So the mix holds over any short stretch, the pieces come evenly spaced,
// and no piece comes twice in a row. The first piece named in a zone is its theme and opens the zone.
export const BEAT = 40;
export const ODDS = {
  coast:   { island: 22, open: 34, surfer: 22, sailboat: 14, lighthouse: 8 },
  sea:     { open: 50, sailboat: 16, island: 14, surfer: 12, lighthouse: 8 },
  solar:   { solar: 34, open: 38, turbine: 9, sailboat: 7, island: 6, surfer: 6 },
  wind:    { turbine: 38, open: 36, solar: 9, sailboat: 9, island: 8 },
  harbour: { barges: 40, open: 28, crane: 22, sailboat: 10 },
  oil:     { rig: 32, open: 38, barges: 12, turbine: 9, sailboat: 9 },
  ice:     { icebergs: 38, open: 30, floes: 26, sailboat: 6 },
  deep:    { kraken: 19, open: 36, serpent: 15, ghost: 15, jelly: 15 },
  dive:    { jelly: 34, open: 30, ghost: 18, kraken: 18 },      // under the sea: wrecks, jellyfish, arms
  gut:     { open: 100 },                                       // inside the kraken: its own walls, nothing outside
};
const pickHash = (k) => { let x = Math.imul(k ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; };
const plan = ['open'];
let planZone = '', owed = {};
export function pieceAt(k) {
  if (k < 1) return 'open';
  while (plan.length <= k) {
    const n = plan.length, zone = zoneAt((n + 0.5) * BEAT), table = SEASON?.odds[zone] || ODDS[zone], last = plan[n - 1];
    if (zone !== planZone) {
      planZone = zone; owed = {};
      let first = true;
      for (const name in table) { owed[name] = first && zone !== 'sea' ? 0.7 : pickHash(n * 31 + name.length * 7 + name.charCodeAt(0)) * 0.5; first = false; }
    }
    let best = 'open', top = -1e9, i = 0;
    for (const name in table) {
      owed[name] += table[name] / 100;
      const v = owed[name] + pickHash(n * 13 + ++i) * 0.3;
      if (name !== last && v > top) { top = v; best = name; }
    }
    owed[best] -= 1;
    plan.push(best);
  }
  return plan[k];
}

const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// A floating solar island in the hydroelastic style: a thin round membrane held by a floater ring,
// with the panels lying on the membrane. The mesh is fine enough to bend, and seaMaterial(true) moves
// every vertex with the sea, so the island rides the swell and flexes with it.
function solarGeometry() {
  const R = 9, p = [];
  const paint = (g, color) => {
    g.deleteAttribute('uv');
    const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g.index ? g.toNonIndexed() : g;
  };
  p.push(paint(new THREE.TorusGeometry(R, 0.42, 6, 36).rotateX(Math.PI / 2), '#23272e'));
  p.push(paint(new THREE.RingGeometry(0.01, R - 0.2, 36, 6).rotateX(-Math.PI / 2).translate(0, 0.05, 0), '#a9b6c2'));   // the membrane
  // Rows of separate panels across the circle, with service gaps.
  for (let z = -R + 1.6; z <= R - 1.6; z += 1.5) {
    const half = Math.sqrt(Math.max(0, (R - 1) ** 2 - z * z));
    const n = Math.floor((half - 0.45) / 1.9);
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) p.push(paint(new THREE.BoxGeometry(1.75, 0.07, 1.15).translate(s * (0.45 + 0.95 + i * 1.9), 0.11, z), '#1d4f9e'));
  }
  const g = mergeGeometries(p, false);
  p.forEach((q) => q.dispose());
  g.computeBoundingSphere();
  return g;
}
function towerGeometry() {
  const t = new THREE.CylinderGeometry(0.45, 0.85, 26, 12).translate(0, 13, 0);
  const c = new THREE.Color('#eef1f4'), n = t.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  t.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Yellow transition piece with a railing, and a streamlined nacelle.
  return merged([t, cyl(1.3, 3.2, '#ffc928', 0, 0.6, 0, 14), cyl(1.9, 0.25, '#9aa3ad', 0, 2.3, 0, 14),
    blob(0.75, 0.78, 2.1, '#eef1f4', 0, 26.4, 0.5, 0, 0, 0, 12)].map((g) => { g.deleteAttribute('uv'); return g; }));
}
function rotorGeometry() {
  // Spinner and three blades with a twisted, tapering profile; the rotor turns about Z.
  const p = [blob(0.6, 0.6, 0.85, '#eef1f4', 0, 0, -0.1, 0, 0, 0, 10)];
  for (let i = 0; i < 3; i++) {
    const b = tube([[0, 0.3, 0], [0.18, 2.2, 0], [0.12, 7, 0], [0, 12.6, 0]], [0.34, 0.62, 0.36, 0.06], '#f6f8fa', { radial: 6, steps: 6, flat: 0.28, side: [0, 0, 1] });
    b.rotateZ((i * Math.PI * 2) / 3);
    p.push(b);
  }
  return merged(p.map((g) => { g.deleteAttribute('uv'); return g; }));
}

// Barge with a stack of containers: white boxes, tinted per barge.
function bargeGeometry() {
  const p = [hull(11.5, 4.8, 1.2, '#8a8f96', 0, 0.75, 0, { bow: 0.8 }), rbox(4.4, 0.3, 10, '#6f757d', 0, 0.72, 0, 0, 0, 0, 0.12)];
  for (let i = 0; i < 3; i++) for (let j = 0; j < (i === 1 ? 3 : 2); j++) p.push(rbox(2.0, 1.5, 3.2, j % 2 ? '#ffffff' : '#e6e6e6', (j % 2 ? 1.05 : -1.05) * (j < 2 ? 1 : 0), 1.62 + (j < 2 ? 0 : 1.5), (i - 1) * 3.4, 0, 0, 0, 0.12));
  return merged(p);
}
// Gantry crane on a quay block: four legs braced in pairs, a boom, a trolley and a box on the hook.
function gantryGeometry() {
  const R = '#d8452f', D = '#2a2e36';
  const p = [rbox(9, 2.2, 9, '#9aa3ad', 0, 0.4, 0, 0, 0, 0, 0.5)];
  for (const sx of [-3, 3]) for (const sz of [-3, 3]) p.push(strut([sx * 1.05, 1.5, sz * 1.05], [sx, 17.4, sz], 0.42, R, 10, 0.32));
  for (const sx of [-3, 3]) p.push(strut([sx, 4, -3], [sx, 14, 3], 0.14, R, 6), strut([sx, 4, 3], [sx, 14, -3], 0.14, R, 6));
  p.push(rbox(7, 0.8, 7, R, 0, 17.6, 0, 0, 0, 0, 0.3), rbox(22, 1.0, 1.2, R, 5, 18.4, 0, 0, 0, 0, 0.3), strut([-3, 18.2, 0], [0, 22, 0], 0.12, D, 6), strut([0, 22, 0], [15, 18.9, 0], 0.08, D, 6),
    rbox(1.6, 1.4, 1.6, D, 9, 17.3, 0, 0, 0, 0, 0.3), cyl(0.07, 7, D, 9, 13.5, 0, 6), rbox(2.2, 1.5, 3.2, '#2f7fd6', 9, 9.4, 0, 0, 0, 0, 0.12));
  return merged(p);
}
// Oil platform: four braced tubular legs, a deck with rounded modules, a lattice derrick, a helideck
// and a flare boom.
function rigGeometry() {
  const Y = '#ffc928', G = '#7d858e', D = '#3d454e', W = '#eef1f4', RD = '#d83a2e';
  const p = [rbox(16, 1.4, 12, G, 0, 9, 0, 0, 0, 0, 0.45), rbox(6, 4, 5, W, -4, 11.7, -2, 0, 0, 0, 0.5),
    cyl(3.1, 0.35, RD, -4, 13.9, -2, 16), cyl(2.6, 0.38, '#f4f4ee', -4, 13.92, -2, 16),
    rbox(3.4, 2.4, 3.2, '#c7ccd2', 4.6, 10.9, -3.4, 0, 0, 0, 0.4), cyl(1.0, 3.4, '#9aa3ad', -6.2, 11.4, 3.8, 12), cyl(1.0, 3.4, '#9aa3ad', -3.8, 11.4, 3.8, 12)];
  // Legs lean in toward the deck, with X braces between them.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(strut([sx * 7.6, -2, sz * 5.4], [sx * 6.5, 8.6, sz * 4.5], 0.85, Y, 12, 0.7));
  for (const sz of [-1, 1]) p.push(strut([-7.2, 0.5, sz * 5.1], [6.8, 6.5, sz * 4.7], 0.22, Y, 6), strut([7.2, 0.5, sz * 5.1], [-6.8, 6.5, sz * 4.7], 0.22, Y, 6));
  for (const sx of [-1, 1]) p.push(strut([sx * 7.3, 1, -5.1], [sx * 6.9, 6, 4.7], 0.22, Y, 6));
  // Derrick: four legs to a crown, with rings.
  const dx = 3.5, dz = 1, h = 12.8;
  for (const a of [-1, 1]) for (const b of [-1, 1]) p.push(strut([dx + a * 1.7, 9.7, dz + b * 1.7], [dx + a * 0.35, 9.7 + h, dz + b * 0.35], 0.13, W, 5));
  for (let i = 1; i < 5; i++) { const f = i / 5, w = 1.7 - 1.35 * f, y = 9.7 + h * f;
    p.push(strut([dx - w, y, dz - w], [dx + w, y, dz + w], 0.09, i % 2 ? RD : W, 4), strut([dx + w, y, dz - w], [dx - w, y, dz + w], 0.09, i % 2 ? RD : W, 4)); }
  p.push(cyl(0.6, 0.6, RD, dx, 9.7 + h + 0.2, dz, 8));
  // Flare boom: a lattice arm reaching out from the deck edge.
  p.push(strut([6.5, 10.5, 4], [14.5, 15.2, 4], 0.3, D, 8), strut([6.5, 9.6, 4.6], [14.5, 15.0, 4], 0.12, D, 5), strut([6.5, 9.6, 3.4], [14.5, 15.0, 4], 0.12, D, 5));
  return merged(p);
}
function icebergGeometry() {
  const W = '#f4fbff', B = '#bfe4f5';
  return merged([
    rock(3.4, 1.7, 2.9, B, 0, 0.5, 0, 1, 0.3, 10), rock(2.3, 2.3, 2.0, W, 0.4, 2.3, 0.2, 2, 0.34, 10), rock(1.2, 1.9, 1.1, W, -0.3, 4.4, 0, 3, 0.3, 8),
    rock(1.5, 0.9, 1.4, B, -2.6, 0.5, 1.4, 4, 0.3, 8),
  ]);
}
// A flat floe with a penguin on it.
function floeGeometry() {
  const K = '#20242b', W = '#ffffff', O = '#ff9a2e';
  return merged([
    rock(2.1, 0.32, 1.8, '#f4fbff', 0, 0.05, 0, 5, 0.25, 10), rock(1.3, 0.26, 1.4, '#d9f0fa', 1.6, 0, 1.2, 6, 0.25, 8),
    blob(0.27, 0.46, 0.24, K, 0, 0.78, 0, 0, 0, 0, 8), blob(0.2, 0.34, 0.12, W, 0, 0.74, 0.15, 0, 0, 0, 7), blob(0.2, 0.19, 0.2, K, 0, 1.3, 0, 0, 0, 0, 8),
    cone(0.07, 0.2, O, 0, 1.28, 0.26, 6, Math.PI / 2), blob(0.05, 0.28, 0.14, K, -0.29, 0.8, 0, 0, 0, 0.25, 6), blob(0.05, 0.28, 0.14, K, 0.29, 0.8, 0, 0, 0, -0.25, 6),
    blob(0.1, 0.04, 0.16, O, -0.13, 0.34, 0.08, 0, 0, 0, 6), blob(0.1, 0.04, 0.16, O, 0.13, 0.34, 0.08, 0, 0, 0, 6),
  ]);
}

// Sandy island with palms.
function islandGeometry() {
  const S = '#ecd9a0', T = '#8a5a2b', G = '#2fa35a', G2 = '#3cbf6c';
  const p = [rock(10.5, 1.5, 10, S, 0, 0.1, 0, 7, 0.12, 14), rock(6.5, 1.5, 6, '#f3e3b3', 0.8, 0.9, -0.5, 8, 0.14, 12),
    rock(1.9, 1.1, 1.5, '#8d99a6', -5.5, 1.1, 3, 9, 0.3, 8), rock(1.1, 0.8, 1.0, '#7d858e', -3.8, 1.0, 4.6, 10, 0.3, 8)];
  for (const [x, z, h, lean] of [[1.5, -1, 6.5, 0.14], [-1.8, 1.2, 5.2, -0.2], [3.6, 1.8, 4.4, 0.25]]) {
    const tx = x + Math.sin(lean) * h, ty = 1.8 + h;
    // The trunk bows toward its lean, as palms do.
    p.push(tube([[x, 1.4, z], [x + (tx - x) * 0.2, 1.8 + h * 0.4, z], [x + (tx - x) * 0.62, 1.8 + h * 0.78, z], [tx, ty, z]], [0.36, 0.3, 0.25, 0.2], T, { radial: 6, steps: 6 }));
    for (let a = 0; a < 6; a++) {
      const c = Math.cos(a * 1.05), d = Math.sin(a * 1.05), col = a % 2 ? G : G2;
      p.push(tube([[tx, ty - 0.1, z], [tx + c * 1.2, ty + 0.45, z + d * 1.2], [tx + c * 2.4, ty + 0.1, z + d * 2.4], [tx + c * 3.2, ty - 0.9, z + d * 3.2]], [0.12, 0.42, 0.34, 0.03], col, { radial: 4, steps: 4, flat: 0.2, side: [0, 1, 0] }));
    }
    p.push(blob(0.2, 0.2, 0.2, '#6b4420', tx + 0.25, ty - 0.3, z + 0.1, 0, 0, 0, 6), blob(0.2, 0.2, 0.2, '#6b4420', tx - 0.2, ty - 0.32, z - 0.15, 0, 0, 0, 6));
  }
  return merged(p);
}
// Rocky islet with a striped lighthouse.
function lighthouseGeometry() {
  const R = '#7d858e', W = '#f4f4ee', D = '#d83a2e';
  const p = [rock(7.4, 2.3, 7, R, 0, 0.2, 0, 11, 0.3, 12), rock(3.2, 1.7, 2.6, '#6b737c', 3, 1.2, -2, 12, 0.32, 8), rock(4.2, 1.5, 4, '#8d99a6', -1, 1.9, 1, 13, 0.24, 10)];
  for (let i = 0; i < 5; i++) p.push(cyl(1.5 - i * 0.12, 2.4, i % 2 ? D : W, -1, 4 + i * 2.4, 1, 10));
  p.push(cyl(1.7, 0.3, '#2a2e36', -1, 15, 1, 10), cyl(0.9, 1.4, '#ffe08a', -1, 15.8, 1, 8), cyl(1.4, 0.5, D, -1, 16.7, 1, 8));
  return merged(p);
}
// A surfer, nose toward -Z, standing at the origin: knees bent, arms out for balance.
function surferGeometry() {
  const K = '#f0c39a', W1 = '#ff6a00', W2 = '#1d4f9e', o = { radial: 5, steps: 4 };
  return merged([
    blob(0.3, 0.05, 1.18, '#f4f4ee', 0, 0.05, 0, 0, 0, 0, 10), blob(0.27, 0.055, 0.26, W1, 0, 0.055, -0.62, 0, 0, 0, 6),
    tube([[0, 0.1, -0.42], [0.04, 0.4, -0.36], [0, 0.72, -0.14]], [0.08, 0.1, 0.12], W2, o),
    tube([[0, 0.1, 0.42], [0.04, 0.4, 0.34], [0, 0.72, 0.14]], [0.08, 0.1, 0.12], W2, o),
    blob(0.19, 0.33, 0.2, W1, 0, 0.98, 0, 0, 0, 0, 8), blob(0.16, 0.17, 0.16, K, 0, 1.45, -0.03, 0, 0, 0, 8), dome(0.165, 0.15, 0.17, '#5b3a1e', 0, 1.47, -0.01, 8),
    tube([[0, 1.18, -0.16], [0, 1.12, -0.5], [0, 1.2, -0.8]], [0.07, 0.06, 0.05], K, { radial: 5, steps: 4, side: [0, 1, 0] }),
    tube([[0, 1.18, 0.16], [0, 1.1, 0.5], [0, 1.02, 0.78]], [0.07, 0.06, 0.05], K, { radial: 5, steps: 4, side: [0, 1, 0] }),
  ]);
}
// A breaking wave as one smooth surface: a gentle back, a crest, a lip that curls over and a hollow
// face. The crest runs along Z, the face looks toward -X, and the base lies on y = 0. The wave is
// tallest in the middle and tapers to nothing at both ends. `foam` marks the lip and the ends.
export function waveGeometry() {
  const prof = new THREE.CatmullRomCurve3([[5.4, -0.12], [3.8, 0.2], [2.3, 0.85], [1.1, 1.55], [0.1, 2.0], [-0.8, 2.08], [-1.45, 1.8], [-1.6, 1.42],
    [-1.15, 1.2], [-0.95, 0.75], [-1.4, 0.32], [-2.4, 0.06], [-3.8, -0.12]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const NU = 30, NV = 26, LEN = 15, pos = [], foam = [], idx = [];
  const pts = prof.getSpacedPoints(NU);
  for (let j = 0; j <= NV; j++) {
    const v = j / NV, env = Math.pow(Math.sin(Math.PI * v), 0.7);
    for (let i = 0; i <= NU; i++) {
      const q = pts[i], u = i / NU;
      // Toward the ends the lip has not curled yet: pull the overhang back and lower the wave.
      const x = q.x < 0 && q.y > 0.5 ? q.x * (0.35 + 0.65 * env) : q.x;
      pos.push(x, q.y > 0 ? q.y * env : q.y, (v - 0.5) * LEN);
      const lip = Math.max(0, 1 - Math.abs(u - 0.6) / 0.11);
      foam.push(Math.min(1, lip * (0.5 + 0.5 * env) + (q.y > 0 ? Math.pow(1 - env, 2) * 0.9 : 0) + (u > 0.86 ? (u - 0.86) * 3 : 0)));
    }
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('foam', new THREE.Float32BufferAttribute(foam, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
// Shades the wave like the sea itself: the same colours, sky reflection, sun glitter, ripples and fog.
export function waveMaterial(water) {
  const u = water.uniforms;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { tRipple: u.tRipple, uTime: u.uTime, uSwellZone: u.uSwellZone, uBend: bendUniforms.uBend, uBendOrigin: bendUniforms.uBendOrigin,
      uDeep: u.uDeep, uShallow: u.uShallow, uZenith: u.uZenith, uHorizon: u.uHorizon, uSunColor: u.uSunColor, uSunDir: u.uSunDir,
      uFogColor: u.uFogColor, uFogNear: u.uFogNear, uFogFar: u.uFogFar, uSun: u.uSun, uLight: u.uLight },
    vertexShader: /* glsl */`
      attribute float foam;
      uniform float uTime; uniform vec2 uBend; uniform float uBendOrigin;
      varying vec3 vWorld; varying vec3 vN; varying float vFoam; varying float vY; varying float vDepth;
      ${WAVES}
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vec4 w = m * vec4(position, 1.0);
        vec2 s;
        w.y += sea(w.xz, uTime, s);          // the base rides the sea, so the foot of the wave meets the water
        vN = normalize(mat3(m) * normal);
        vFoam = foam; vY = position.y; vWorld = w.xyz;
        float ahead = max(0.0, uBendOrigin - w.z);
        w.xy += uBend * ahead * ahead;
        vec4 mv = viewMatrix * w;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tRipple;
      uniform vec3 uDeep, uShallow, uZenith, uHorizon, uSunColor, uSunDir, uFogColor;
      uniform float uTime, uFogNear, uFogFar, uSun, uLight;
      varying vec3 vWorld; varying vec3 vN; varying float vFoam; varying float vY; varying float vDepth;
      void main() {
        vec3 r1 = texture2D(tRipple, vWorld.xz * 0.11 + vec2(vWorld.y * 0.13, uTime * 0.05)).rgb;
        vec3 r2 = texture2D(tRipple, vec2(vWorld.z * 0.31, vWorld.y * 0.22 - uTime * 0.16)).rgb;      // streaks running down the face
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 N = normalize(vN);
        if (dot(N, V) < 0.0) N = -N;
        N = normalize(N + vec3(r1.r - 0.5, 0.0, r1.g - 0.5) * 0.35);
        float nv = max(dot(N, V), 0.0);
        float fres = 0.03 + 0.97 * pow(1.0 - nv, 5.0);
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        vec3 sky = mix(uHorizon, uZenith, pow(R.y, 0.45));
        // Thin water near the crest lets light through: lighter and greener there.
        float thin = smoothstep(0.7, 2.0, vY);
        vec3 body = mix(uDeep, uShallow, clamp(0.3 + nv * 0.4 + thin * 0.6, 0.0, 1.0)) * uLight;
        body += uShallow * vec3(0.5, 1.0, 0.8) * thin * 0.35 * uLight;
        vec3 col = mix(body, sky, fres * 0.8);
        float sr = max(dot(R, uSunDir), 0.0);
        col += uSunColor * (pow(sr, 300.0) * 14.0 + pow(sr, 30.0) * 0.3) * uSun;
        float foam = smoothstep(0.42, 0.72, vFoam + (r1.b - 0.5) * 0.7 + (r2.b - 0.5) * 0.35 * step(0.3, vY));
        foam = max(foam, smoothstep(0.62, 0.75, r2.b) * smoothstep(0.4, 1.2, vY) * 0.45);
        vec3 foamCol = (uHorizon * 0.55 + uSunColor * 0.5 + 0.15) * uLight;
        col = mix(col, foamCol, clamp(foam, 0.0, 1.0) * 0.92);
        col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vDepth));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
function sailboatGeometry() {
  // A sloop, bow toward -Z: curved hull, cabin, mast, a full mainsail and a jib.
  const p = [hull(5.4, 1.9, 0.9, '#f4f4ee', 0, 0.62, 0), rbox(1.3, 0.55, 1.7, '#c99258', 0, 0.9, 0.9, 0, 0, 0, 0.18), rbox(1.36, 0.1, 0.4, '#1d4f9e', 0, 0.66, -1.9, 0, 0, 0, 0.04),
    cyl(0.07, 7.2, '#55607a', 0, 4.3, -0.3, 6), strut([0, 1.35, -0.3], [0, 1.35, 2.4], 0.06, '#55607a', 5),
    sheet([0, 1.45, -0.2], [0, 1.45, 2.35], [0, 7.6, -0.25], [0, 7.6, -0.25], '#ffffff', 0.35, [1, 0, 0], 4, 6),
    sheet([0, 1.2, -2.5], [0, 1.4, -0.45], [0, 6.6, -0.35], [0, 6.6, -0.35], '#ff6a00', 0.25, [1, 0, 0], 3, 5)];
  return merged(p);
}

// The deep. A kraken's head, nose toward +Z, and one tentacle that stands on the origin.
function krakenGeometry() {
  // A round mantle that leans back, a brow, and two big lit eyes facing +Z.
  const P = '#8e2f52', P2 = '#a83d64';
  return merged([
    blob(3.5, 2.6, 3.3, P, 0, 1.0, 0, 0, 0, 0, 16), blob(2.8, 3.2, 2.7, P2, 0, 3.4, -0.7, -0.25, 0, 0, 16),
    blob(1.7, 2.0, 1.7, P, 0, 5.6, -1.5, -0.35, 0, 0, 12), blob(3.0, 0.5, 1.2, P, 0, 2.3, 2.3, 0.3),
    blob(0.75, 0.75, 0.35, '#ffe08a', -1.5, 1.4, 3.0), blob(0.75, 0.75, 0.35, '#ffe08a', 1.5, 1.4, 3.0),
    blob(0.2, 0.6, 0.2, '#0c0f14', -1.5, 1.4, 3.28), blob(0.2, 0.6, 0.2, '#0c0f14', 1.5, 1.4, 3.28),
  ]);
}
function tentacleGeometry() {
  // One arm rising out of the sea: it tapers, leans over at the top, and carries a row of suckers.
  const P = '#8e2f52', S = '#f0b3c4', path = [], p = [];
  for (let i = 0; i <= 6; i++) path.push([i * i * 0.07, -0.4 + i * 1.65, 0]);
  p.push(tube(path, [0.85, 0.8, 0.68, 0.55, 0.42, 0.3, 0.16], P, { radial: 9, steps: 14 }));
  for (let i = 0; i < 6; i++) p.push(blob(0.2 - i * 0.02, 0.2 - i * 0.02, 0.1, S, i * i * 0.07 + 0.02, 0.6 + i * 1.55, 0.72 - i * 0.09, 0, 0, 0, 6));
  return merged(p);
}
// One hump of a sea serpent, an arch across X, and its head.
function humpGeometry() {
  // One coil of the sea serpent: a smooth arch across X with a row of back fins.
  const G = '#2f8f6a', Y = '#e6d36a', path = [], p = [];
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI; path.push([-Math.cos(a) * 3, Math.sin(a) * 2.6 - 0.5, 0]); }
  p.push(tube(path, [0.75, 0.8, 0.8, 0.8, 0.75], G, { radial: 9, steps: 14 }));
  for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; p.push(cone(0.22, 0.6, Y, -Math.cos(a) * 3.62, Math.sin(a) * 3.2 - 0.5, 0, 5, 0, Math.PI / 2 - a)); }
  return merged(p);
}
function serpentHeadGeometry() {
  // Neck out of the water, head turned toward +X, yellow eyes and a crest.
  const G = '#2f8f6a', L = '#3aa87e';
  return merged([
    tube([[-0.4, -0.6, 0], [-0.5, 1.6, 0], [-0.1, 3.6, 0], [0.7, 4.9, 0]], [0.75, 0.7, 0.62, 0.6], G, { radial: 9, steps: 12 }),
    blob(1.45, 0.72, 0.8, L, 1.4, 5.0, 0, 0, 0, -0.1), blob(1.0, 0.3, 0.62, G, 1.9, 4.45, 0, 0, 0, -0.22),
    blob(0.17, 0.17, 0.17, '#ffe08a', 1.7, 5.3, 0.62, 0, 0, 0, 6), blob(0.17, 0.17, 0.17, '#ffe08a', 1.7, 5.3, -0.62, 0, 0, 0, 6),
    cone(0.2, 0.7, '#e6d36a', 0.2, 5.6, 0, 5, 0, 0.5), cone(0.2, 0.6, '#e6d36a', -0.35, 4.8, 0, 5, 0, 0.9),
  ]);
}
// A wreck that still sails: dark hull, torn grey sails, bow toward -Z.
function ghostShipGeometry() {
  // A wrecked galleon: high stern castle, two masts with torn, ragged sails.
  const H = '#2b2f3a', H2 = '#3a3f4c', S = '#aeb9b4', p = [
    hull(12.5, 3.6, 2.2, H, 0, 1.4, 0, { bow: 0.7 }), rbox(3.3, 1.1, 2.6, H2, 0, 1.9, -5.0, 0, 0, 0, 0.35), rbox(3.6, 2.4, 3, H2, 0, 2.6, 4.6, 0, 0, 0, 0.35),
    cyl(0.16, 13, H, 0, 8, -1.5, 6), cyl(0.14, 10, H, 0, 6.5, 3, 6), strut([0, 2.2, -6.0], [0, 3.8, -9.0], 0.1, H, 5),
  ];
  for (const [z, y, w, h] of [[-1.5, 11, 6, 2.4], [-1.5, 8, 7, 2.6], [-1.5, 5.2, 4.5, 1.8], [3, 9, 5, 2.2], [3, 6.2, 5.6, 2.4]]) {
    p.push(cyl(0.07, w, H, 0, y + h / 2, z, 4, 0, Math.PI / 2));     // yard
    // Two torn halves of a square sail, bellied forward.
    p.push(sheet([-w / 2, y - h / 2, z], [-w * 0.05, y - h / 2 + 0.6, z], [-w * 0.05, y + h / 2, z], [-w / 2, y + h / 2, z], S, 0.4, [0, 0, -1], 3, 3),
      sheet([w * 0.12, y - h * 0.1, z], [w * 0.45, y - h / 2 + 0.3, z], [w * 0.45, y + h / 2, z], [w * 0.12, y + h / 2, z], S, 0.3, [0, 0, -1], 3, 3));
  }
  return merged(p);
}
function jellyGeometry() {
  // A bell and eight trailing threads.
  const W = '#ffffff', p = [dome(0.72, 0.62, 0.72, W, 0, 0.2, 0, 12), blob(0.5, 0.16, 0.5, W, 0, 0.2, 0, 0, 0, 0, 10)];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, x = Math.cos(a) * 0.42, z = Math.sin(a) * 0.42;
    p.push(tube([[x, 0.15, z], [x * 1.15, -0.35, z * 1.15], [x * 0.85, -0.85, z * 0.85], [x * 1.05, -1.35, z * 1.05]], [0.06, 0.05, 0.04, 0.03], W, { radial: 4, steps: 6 }));
  }
  return merged(p);
}

// Whale, nose toward +X, about 13 m long.
function whaleGeometry() {
  // A humpback: one smooth body from tail to snout, pale belly, flukes, long flippers.
  const D = '#44719f', L = '#eef4f8';
  return merged([
    tube([[-8.2, 0.35, 0], [-6.6, 0.25, 0], [-4.2, 0.1, 0], [-1, 0, 0], [2.2, -0.05, 0], [4.4, -0.1, 0], [5.6, -0.2, 0]],
      [0.2, 0.55, 1.05, 1.42, 1.4, 1.1, 0.5], D, { radial: 12, steps: 22 }),
    blob(5.2, 0.55, 1.05, L, 0.9, -1.0, 0, 0, 0, 0, 14),
    blob(0.75, 0.13, 1.2, D, -8.6, 0.4, 1.15, 0, 0.5, 0, 8), blob(0.75, 0.13, 1.2, D, -8.6, 0.4, -1.15, 0, -0.5, 0, 8),
    blob(0.55, 0.42, 0.12, D, -2.2, 1.45, 0, 0, 0, 0.3, 8),
    blob(1.1, 0.12, 0.55, D, 1.6, -0.95, 1.75, 0.5, 0.35, 0, 8), blob(1.1, 0.12, 0.55, D, 1.6, -0.95, -1.75, -0.5, -0.35, 0, 8),
    blob(0.14, 0.14, 0.06, '#0c0f14', 4.5, 0.2, 1.02, 0, 0, 0, 6), blob(0.14, 0.14, 0.06, '#0c0f14', 4.5, 0.2, -1.02, 0, 0, 0, 6),
  ]);
}
function dolphinGeometry() {
  // Sleek body with a beak, a curved dorsal fin, flukes and flippers; pale underneath.
  const D = '#6f8da6', L = '#e3ebf1';
  return merged([
    tube([[-1.6, 0.06, 0], [-1.1, 0.03, 0], [-0.4, 0, 0], [0.4, 0, 0], [0.95, -0.03, 0], [1.3, -0.06, 0], [1.62, -0.08, 0]],
      [0.05, 0.13, 0.27, 0.3, 0.22, 0.1, 0.06], D, { radial: 10, steps: 18 }),
    blob(0.8, 0.12, 0.2, L, 0.15, -0.2, 0, 0, 0, 0, 10),
    blob(0.2, 0.26, 0.04, D, -0.12, 0.36, 0, 0, 0, 0.55, 8),
    blob(0.2, 0.04, 0.3, D, -1.68, 0.07, 0.22, 0, 0.5, 0, 8), blob(0.2, 0.04, 0.3, D, -1.68, 0.07, -0.22, 0, -0.5, 0, 8),
    blob(0.22, 0.04, 0.12, D, 0.45, -0.2, 0.3, 0.5, 0.4, 0, 6), blob(0.22, 0.04, 0.12, D, 0.45, -0.2, -0.3, -0.5, -0.4, 0, 6),
  ]);
}

const WINDOW = 9;        // beats kept on screen: one behind the bot, eight ahead
const TINTS = ['#d8452f', '#2f7fd6', '#2fa35a', '#ff8a1f', '#f4f4ee', '#8a5ad6'].map((c) => new THREE.Color(c));

export class Scenery {
  // spray: a Particles pool for splashes. water: the sea, whose waves the floating pieces follow. onSplash(big): sound and shake hook.
  constructor(scene, spray, water, onSplash) {
    this.spray = spray;
    this.side = () => 0;       // side(d, margin): side of the water a tow takes up there, set by main.js
    this.onSplash = onSplash;
    const inst = (geo, mat, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      return m;
    };
    this.lightMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    this.flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a1f });
    this.jellyMat = new THREE.MeshBasicMaterial({ color: 0x66e0ff });
    const solar = ROUTE.findIndex((b) => b[0] === 'solar'), solarFrom = ROUTE.slice(0, solar).reduce((n, b) => n + b[1], 0);
    seaUniforms.uSwellZone.value.set(solarFrom, solarFrom + ROUTE[solar][1]);
    const bend = seaMaterial(true), heave = seaMaterial(false);
    this.waveGeo = waveGeometry();
    this.waveMat = waveMaterial(water);
    const surfX = (k, t) => sd(k) * (10.5 + hash(k + 31) * 3 + Math.sin(t * 0.9 + k) * 1.0), surfZ = (k, t) => Math.sin(t * 0.5 + k) * 5;
    const sd = (k, j = 0) => ((k + j) % 2 ? -1 : 1);            // which side of the walkway
    const windX = (k, j) => sd(k, j) * (24 + hash(k * 2 + j + 3) * 28);
    const rigX = (k) => sd(k) * (30 + hash(k) * 14);
    const krakenX = (k) => sd(k) * (20 + hash(k + 3) * 7);
    // Each kind draws one piece: `per` copies in every beat that holds that piece. at() gives copy j of
    // beat k its place: o.x and o.y in the world, o.z along the route from the middle of the beat.
    this.kinds = [
      { piece: 'solar', per: 3, geo: solarGeometry(), shadow: true, mat: bend,    // the shader adds the sea's height
        at: (k, j, t, o) => { o.x = sd(k, j) * (17.5 + hash(k * 3 + j) * 8 + (j === 2 ? 22 : 0)); o.y = WATER_Y + 0.12; o.z = (j - 1) * 12; o.ry = hash(k + j + 9) * 3; } },
      { piece: 'turbine', per: 2, geo: towerGeometry(),
        at: (k, j, t, o) => { o.x = windX(k, j); o.y = WATER_Y - 0.4; o.z = j * 18 - 9; } },
      { piece: 'turbine', per: 2, geo: rotorGeometry(),
        at: (k, j, t, o) => { o.x = windX(k, j); o.y = WATER_Y + 26; o.z = j * 18 - 9 + 2.3; o.rz = t * (0.9 + hash(k + j) * 0.5) + k; } },
      { piece: 'turbine', per: 2, geo: new THREE.SphereGeometry(0.4, 8, 6), mat: this.lightMat,
        at: (k, j, t, o) => { o.x = windX(k, j); o.y = WATER_Y + 27.4; o.z = j * 18 - 9; } },
      { piece: 'island', per: 1, geo: islandGeometry(),
        at: (k, j, t, o) => { o.x = sd(k) * (26 + hash(k + 11) * 22); o.y = WATER_Y - 0.5; o.ry = hash(k + 1) * 6; o.s = 0.9 + hash(k + 2) * 0.5; } },
      { piece: 'lighthouse', per: 1, geo: lighthouseGeometry(),
        at: (k, j, t, o) => { o.x = sd(k) * (30 + hash(k + 21) * 24); o.y = WATER_Y - 0.6; o.ry = hash(k + 5) * 6; } },
      { piece: 'surfer', per: 1, geo: this.waveGeo, mat: this.waveMat,
        at: (k, j, t, o) => { const side = sd(k); o.x = surfX(k, t) + side * 2.1; o.y = WATER_Y - 0.05; o.z = surfZ(k, t) + 1; o.ry = side > 0 ? 0 : Math.PI; } },
      { piece: 'surfer', per: 1, geo: surferGeometry(), mat: heave,
        at: (k, j, t, o) => { const side = sd(k); o.x = surfX(k, t); o.y = WATER_Y + 0.42 + Math.sin(t * 1.7 + k) * 0.1; o.z = surfZ(k, t) + Math.sin(t * 0.8 + k * 2.0) * 1.5;
          o.ry = (side > 0 ? 0 : Math.PI) + Math.sin(t * 0.8 + k * 2.0 + 1.5) * 0.25; o.rz = -side * 0.22; } },
      { piece: 'sailboat', per: 1, geo: sailboatGeometry(), mat: heave,
        at: (k, j, t, o) => { o.x = sd(k) * (15 + hash(k + 41) * 20); o.y = WATER_Y + Math.sin(t * 1.3 + k) * 0.1; o.ry = (hash(k + 6) - 0.5) * 1.2; o.rz = Math.sin(t * 1.1 + k) * 0.05; } },
      { piece: 'barges', per: 3, geo: bargeGeometry(), mat: heave, tint: true,
        at: (k, j, t, o) => { o.x = sd(k, j) * (11 + hash(k * 3 + j) * 7); o.y = WATER_Y + Math.sin(t * 1.2 + k + j) * 0.06; o.z = (j - 1) * 13; o.ry = (hash(k * 3 + j + 2) - 0.5) * 0.3; } },
      { piece: 'crane', per: 1, geo: gantryGeometry(),
        at: (k, j, t, o) => { const side = sd(k); o.x = side * 22; o.y = WATER_Y; o.ry = side > 0 ? Math.PI : 0; } },
      { piece: 'rig', per: 1, geo: rigGeometry(),
        at: (k, j, t, o) => { const side = sd(k); o.x = rigX(k); o.y = WATER_Y - 1; o.ry = side > 0 ? Math.PI : 0; o.s = 1.25; } },
      { piece: 'rig', per: 1, geo: new THREE.ConeGeometry(1.1, 4.2, 6), mat: this.flameMat,
        at: (k, j, t, o) => { const side = sd(k); o.x = rigX(k) - side * 18; o.y = WATER_Y + 18.2 + Math.sin(t * 17 + k) * 0.2; o.z = -side * 5; o.ry = t * 3; o.s = 1 + Math.sin(t * 23 + k) * 0.12; } },
      { piece: 'icebergs', per: 3, geo: icebergGeometry(),
        at: (k, j, t, o) => { const h = k * 3 + j; o.x = sd(k, j) * (13 + hash(h) * 34); o.y = WATER_Y - 0.6 + Math.sin(t * 0.7 + h) * 0.1; o.z = (j - 1) * 13; o.ry = hash(h + 4) * 6; o.s = 0.8 + hash(h + 8) * 1.6; } },
      { piece: 'floes', per: 2, geo: floeGeometry(), mat: heave,
        at: (k, j, t, o) => { const side = sd(k, j), h = k * 2 + j; o.x = side * (6.3 + hash(h + 1) * 2.4); o.y = WATER_Y + 0.05 + Math.sin(t * 1.3 + h) * 0.05; o.z = j * 20 - 10; o.ry = -side * (1.2 + Math.sin(t * 0.8 + h) * 0.25); } },
      { piece: 'kraken', per: 1, geo: krakenGeometry(),
        at: (k, j, t, o) => { const side = sd(k); o.x = krakenX(k); o.y = WATER_Y - 1.2 + Math.sin(t * 0.8 + k) * 0.5; o.ry = -side * 1.2; o.s = 1.5; } },
      { piece: 'kraken', per: 4, geo: tentacleGeometry(),
        at: (k, j, t, o) => { const side = sd(k), a = j * 1.57 + 0.6, r = j % 2 ? 5 : 8.5; o.x = krakenX(k) - side * Math.abs(Math.cos(a)) * r; o.z = Math.sin(a) * (r + 3);
          o.y = WATER_Y - 2.4 + Math.sin(t * 1.1 + j * 1.7 + k) * 1.3; o.ry = (side > 0 ? Math.PI : 0) + Math.sin(a) * 0.7; o.rz = Math.sin(t * 1.5 + j * 2.1 + k) * 0.22; o.rx = Math.cos(t * 1.2 + j + k) * 0.18; o.s = 1 + hash(k + j) * 0.5; } },
      { piece: 'serpent', per: 4, geo: humpGeometry(),
        at: (k, j, t, o) => { o.x = sd(k) * (13 + hash(k + 51) * 8); o.z = j * 6.5 - 6; o.y = WATER_Y - 0.6 + Math.sin(t * 1.8 + j * 1.3 + k) * 0.9; o.ry = Math.PI / 2; o.s = 1.1 - j * 0.12; } },
      { piece: 'serpent', per: 1, geo: serpentHeadGeometry(),
        at: (k, j, t, o) => { o.x = sd(k) * (13 + hash(k + 51) * 8); o.z = -12.5; o.y = WATER_Y - 1.4 + Math.sin(t * 1.8 - 1.3 + k) * 0.7; o.ry = Math.PI / 2; o.rx = Math.sin(t * 0.9 + k) * 0.12; o.s = 1.15; } },
      { piece: 'ghost', per: 1, geo: ghostShipGeometry(), mat: heave,
        at: (k, j, t, o) => { o.x = sd(k) * (19 + hash(k + 61) * 16); o.y = WATER_Y - 0.9 + Math.sin(t * 0.7 + k) * 0.25; o.ry = (hash(k + 7) - 0.5) * 1.4; o.rz = 0.14 + Math.sin(t * 0.6 + k) * 0.06; o.rx = Math.sin(t * 0.5 + k) * 0.04; } },
      { piece: 'jelly', per: 5, geo: jellyGeometry(), mat: this.jellyMat,
        at: (k, j, t, o) => { const h = k * 5 + j; o.x = sd(k, j) * (5.6 + hash(h) * 9); o.z = (j - 2) * 7 + hash(h + 2) * 4; o.y = WATER_Y + 1.6 + hash(h + 4) * 3 + Math.sin(t * 1.4 + h) * 0.6;
          o.ry = t * 0.4 + h; o.s = (0.8 + hash(h + 6) * 0.9) * (1 + Math.sin(t * 2.8 + h) * 0.1); } },
    ];
    // Lit windows and light strings of the season: warm by day, glowing at night.
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffc878 });
    if (SEASON?.id === 'winter') dressScenery(this.kinds, this.glowMat);
    for (const p of this.kinds) {
      p.mesh = inst(p.geo, p.mat || vcMaterial, p.per * WINDOW);
      p.mesh.receiveShadow = !!p.shadow;
      if (p.tint) for (let i = 0; i < p.mesh.count; i++) p.mesh.setColorAt(i, TINTS[0]);
    }
    this._o = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1 };
    this._pieces = new Array(WINDOW);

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
    const side = -this.side(20 - z, 40) || (Math.random() < 0.5 ? -1 : 1);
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

    // Draw the pieces of the beats around the bot. Live copies are packed at the front of each
    // instanced mesh and only those are drawn (mesh.count), so empty slots cost the GPU nothing.
    const first = Math.floor(distance / BEAT) - 1, o = this._o;
    for (let w = 0; w < WINDOW; w++) this._pieces[w] = pieceAt(first + w);
    for (const p of this.kinds) {
      // A kind with no piece near the bot is neither updated nor drawn.
      if (!this._pieces.includes(p.piece)) { p.mesh.visible = false; continue; }
      p.mesh.visible = true;
      let n = 0;
      for (let w = 0; w < WINDOW; w++) {
        if (this._pieces[w] !== p.piece) continue;
        const k = first + w, tow = this.side((k + 0.5) * BEAT, BEAT);
        for (let j = 0; j < p.per; j++) {
          o.z = 0; o.rx = 0; o.ry = 0; o.rz = 0; o.s = 1;
          p.at(k, j, t, o);
          if (tow && o.x * tow > 0) o.x += tow * 13;      // room for the barges beside the jetty
          this._v.set(o.x, o.y, -(k + 0.5) * BEAT + o.z);
          this._e.set(o.rx, o.ry, o.rz);
          p.mesh.setMatrixAt(n, this._m.compose(this._v, this._q.setFromEuler(this._e), this._s2.setScalar(o.s)));
          if (p.tint) p.mesh.setColorAt(n, TINTS[Math.floor(hash(k * 3 + j + 5) * TINTS.length)]);
          n++;
        }
      }
      p.mesh.count = n;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.tint && p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
    const blink = Math.sin(t * 3.2) > 0.2 ? 1 : 0.12;
    this.lightMat.color.setRGB(1, 0.16, 0.1).multiplyScalar((0.6 + c.night * 5) * blink);
    this.glowMat.color.setRGB(1, 0.66, 0.3).multiplyScalar(1.1 + c.night * 2.6);
    this.flameMat.color.setRGB(1, 0.5, 0.1).multiplyScalar(2.6 + c.night * 2.5 + Math.sin(t * 31) * 0.5);
    this.jellyMat.color.setRGB(0.35, 0.9, 1).multiplyScalar(1.3 + c.night * 2.2 + Math.sin(t * 2.8) * 0.3);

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
        this.pod = { t: 0, side: -this.side(distance, 200) || (Math.random() < 0.5 ? -1 : 1), z: playerZ - 6 };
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
