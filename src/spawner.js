// Obstacles, coins and power-up pickups: spawning, pooling, collisions and
// near-miss detection. Meshes are pooled: hidden and reused, never re-created in play.
import * as THREE from 'three';
import { LANES, STAGES, POWERS, PHYS, HIT, speedAt } from './config.js';
import { dealPattern, minRowTime } from './patterns.js';
import { RIDE } from './ride.js';
import { rng, randomSeed } from './meta.js';
import { SLIDE } from './forkplan.js';
import { box, rbox, hull, strut, cyl, cone, blob, tube, merged, vcMaterial } from './geo.js';
import { bendObject } from './bend.js';
import { keeperGeometry } from './keeper.js';

// How many of each obstacle are built before the run. A row has at most three of a kind and about
// five rows are ahead of the bot at once; more are still made on demand if a course needs them.
const POOL = { barrier: 24, gate: 18, block: 22, gap: 12, barrel: 5, crane: 2, ship: 2, gull: 12, snowball: 3, bolt: 3, tsunami: 2, tentacle: 6, acid: 4, wreck: 3, turbine: 5, solar: 5, rig: 8, log: 12, buoy: 12, pile: 8, stack: 24, link: 10, ridge: 3, hawser: 3 };
const SNOWBALL_SPEED = 6;
const BOLT_STRIKE = 1.5;
const ACID_STRIKE = 1.3;   // seconds before you reach it that the geyser bursts   // seconds before you reach it that the bolt lands

const RIDE_ROW_TIME = 0.95;    // seconds between two rows of the wave ride, at least

const BARREL_SPEED = 7;
const CRANE = { pivotY: 5.2, reach: 3.5, amp: 0.56, w: 2.6 };
const SHIP = { warn: 2.3, impact: 1.1, startOffset: 24 };
const TSUNAMI = { warn: 2.7, impact: 1.1, startOffset: 30 };

function obstacleGeometry(type) {
  const p = [];
  if (type === 'barrier') {
    // Road barrier: two round bollard feet and a rounded striped beam.
    for (const x of [-0.82, 0.82]) p.push(cyl(0.09, 0.62, '#2a2e36', x, 0.31, 0, 10), blob(0.2, 0.06, 0.2, '#2a2e36', x, 0.03, 0, 0, 0, 0, 10));
    p.push(rbox(1.9, 0.42, 0.22, '#ff6a00', 0, 0.43, 0, 0, 0, 0, 0.09));
    for (const x of [-0.6, 0, 0.6]) p.push(rbox(0.26, 0.43, 0.24, '#f4f4ee', x, 0.43, 0, 0, 0, 0, 0.06));
  } else if (type === 'gate') {
    for (const x of [-1.0, 1.0]) p.push(cyl(0.08, 2.75, '#2a2e36', x, 1.375, 0, 10), blob(0.1, 0.1, 0.1, '#2a2e36', x, 2.76, 0, 0, 0, 0, 8));
    p.push(rbox(1.86, 1.6, 0.18, '#f4f4ee', 0, 1.8, 0, 0, 0, 0, 0.07));
    for (const y of [1.15, 1.8, 2.45]) p.push(rbox(1.87, 0.2, 0.2, '#e8322e', 0, y, 0, 0, 0, 0, 0.08));
    p.push(cyl(0.07, 2.1, '#ffc400', 0, 2.68, 0, 8, 0, Math.PI / 2));
  } else if (type === 'block') {
    // A shipping container: rounded steel edges and ribbed sides.
    p.push(rbox(1.9, 2.4, 3.0, '#2d7dd2', 0, 1.2, 0, 0, 0, 0, 0.1));
    for (const z of [-1.3, -0.45, 0.45, 1.3]) p.push(rbox(1.96, 2.3, 0.1, '#235fa0', 0, 1.2, z, 0, 0, 0, 0.04));
    p.push(rbox(1.94, 0.12, 3.04, '#f4f4ee', 0, 2.1, 0, 0, 0, 0, 0.05));
    p.push(rbox(1.0, 0.5, 0.04, '#ffc400', 0, 1.3, 1.52, 0, 0, 0, 0.02));
  } else if (type === 'gap') {
    p.push(box(2.0, 0.03, 2.0, '#0b2c40', 0, 0.012, 0));          // dark hole over the water
    p.push(box(2.0, 0.02, 1.6, '#1a5f80', 0, 0.02, 0));           // glint of water below
    // Splintered plank ends sticking into the hole.
    for (const [x, l, s] of [[-0.75, 0.35, 1], [-0.25, 0.55, 1], [0.3, 0.25, 1], [0.75, 0.45, 1],
      [-0.6, 0.4, -1], [0, 0.3, -1], [0.55, 0.5, -1]]) {
      p.push(box(0.42, 0.06, l, '#a8743f', x, 0.035, s * (1.0 - l / 2)));
    }
    for (const s of [-1, 1]) p.push(box(2.0, 0.05, 0.08, '#ffc400', 0, 0.03, s * 1.05)); // hazard edge
  } else if (type === 'pile') {
    // Three old timber piles tied together, crusted with mussels and weed.
    for (const [x, z, r] of [[-0.4, 0.1, 0.3], [0.38, 0.16, 0.32], [0, -0.3, 0.3]]) {
      p.push(cyl(r, 4.5, '#7a5a3c', x, 2.2, z, 10), cyl(r + 0.05, 1.2, '#3f5f6b', x, 0.6, z, 10));
    }
    for (const y of [1.7, 3.3]) p.push(cyl(0.74, 0.18, '#e0b23c', 0, y, 0, 14));
    p.push(blob(0.9, 0.3, 0.7, '#4f7d4a', 0, 0.08, 0, 0, 0, 0, 10));
  } else if (type === 'stack') {
    // A 40-foot container: ribbed sides, and a light roof with grip strips, so it reads as a place to run.
    p.push(rbox(1.9, 2.3, 12.1, '#e8742c', 0, 1.15, 0, 0, 0, 0, 0.1));
    for (let z = -5.4; z <= 5.4; z += 1.2) p.push(box(1.96, 2.0, 0.12, '#c25a1c', 0, 1.12, z));
    for (let z = -5; z <= 5; z += 2) p.push(box(1.88, 0.1, 1.94, '#f6ead2', 0, 2.35, z), box(1.5, 0.02, 0.12, '#e8742c', 0, 2.41, z));
  } else if (type === 'log') {
    // Driftwood: a bleached trunk with a broken end and two branch stumps.
    p.push(strut([-1.0, 0.3, 0.05], [1.0, 0.32, -0.05], 0.29, '#a58a6a', 12, 0.23), strut([-1.03, 0.3, 0.05], [-0.98, 0.3, 0.05], 0.22, '#e0c9a0', 12));
    p.push(strut([0.35, 0.4, 0], [0.6, 0.78, 0.15], 0.09, '#8f7456', 8, 0.05), strut([-0.35, 0.4, 0], [-0.5, 0.7, -0.2], 0.08, '#8f7456', 8, 0.04));
    p.push(blob(0.3, 0.07, 0.22, '#4f7d4a', -0.1, 0.56, 0, 0, 0, 0, 8));
  } else if (type === 'buoy') {
    // A round red mooring buoy with a white band, a mast and a yellow top mark.
    p.push(blob(0.78, 0.7, 0.78, '#e8322e', 0, 0.72, 0, 0, 0, 0, 16), cyl(0.79, 0.2, '#f4f4ee', 0, 0.74, 0, 18));
    p.push(cyl(0.07, 1.2, '#2a2e36', 0, 1.9, 0, 8), blob(0.24, 0.24, 0.24, '#ffc400', 0, 2.55, 0, 0, 0, 0, 10));
  } else if (type === 'snowball') {
    // A smooth snowball with patches of packed blue-grey snow.
    const ball = new THREE.SphereGeometry(0.95, 16, 12);
    const c = new THREE.Color('#f4f8fb'), c2 = new THREE.Color('#c9d8e4'), q = ball.attributes.position;
    const col = new Float32Array(q.count * 3);
    for (let i = 0; i < q.count; i++) {
      const n = Math.sin(q.getX(i) * 4.1) * Math.sin(q.getY(i) * 3.7 + 1) * Math.sin(q.getZ(i) * 4.4 + 2);
      const k = n > 0.18 ? c2 : c; col.set([k.r, k.g, k.b], i * 3);
    }
    ball.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ball.computeBoundingSphere();
    return ball;
  } else if (type === 'barrel') {
    p.push(cyl(0.45, 1.1, '#9a6431', 0, 0, 0, 12, 0, Math.PI / 2));
    for (const x of [-0.38, 0.38]) p.push(cyl(0.465, 0.08, '#3a2a1a', x, 0, 0, 12, 0, Math.PI / 2));
    p.push(cyl(0.3, 1.12, '#b47a42', 0, 0, 0, 12, 0, Math.PI / 2));
  }
  return merged(p);
}

// A low flock: three gulls with wings that flap.
function gullMeshes() {
  const g = new THREE.Group();
  // Smooth birds: a plump body, round head, pointed beak, fan tail; wings with dark tips.
  const bodyGeo = merged([
    blob(0.13, 0.12, 0.34, '#f7f7f2', 0, 0, 0, 0, 0, 0, 8), blob(0.1, 0.1, 0.11, '#f7f7f2', 0, 0.09, -0.36, 0, 0, 0, 8),
    cone(0.035, 0.16, '#ffb020', 0, 0.07, -0.52, 5, -Math.PI / 2), blob(0.11, 0.025, 0.14, '#9aa3ad', 0, 0.02, 0.4, 0, 0, 0, 6),
    blob(0.022, 0.022, 0.022, '#111111', 0.075, 0.12, -0.42, 0, 0, 0, 5), blob(0.022, 0.022, 0.022, '#111111', -0.075, 0.12, -0.42, 0, 0, 0, 5),
  ]);
  const wingGeo = merged([blob(0.34, 0.025, 0.17, '#dfe3e8', 0.32, 0, 0, 0, 0, 0, 8), blob(0.16, 0.028, 0.12, '#3a3f46', 0.66, 0, 0.03, 0, 0.25, 0, 6)]);
  g.userData.birds = [];
  const SPOTS = [[-0.45, 1.35, 0], [0.4, 1.6, 0.6], [0.05, 1.15, 1.1]];
  // The three bodies are one mesh (one draw call, not three); only the wings move on their own.
  g.add(new THREE.Mesh(merged(SPOTS.map(([x, y, z]) => bodyGeo.clone().scale(1.5, 1.5, 1.5).translate(x, y, z))), vcMaterial));
  // All six wings are one instanced mesh: a flock is two draw calls.
  const wings = new THREE.InstancedMesh(wingGeo, vcMaterial, 6);
  wings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  wings.frustumCulled = false;
  g.add(wings);
  g.userData.wings = wings;
  g.userData.birds = SPOTS.map(([x, y, z]) => ({ x, y, z, ph: Math.random() * 6 }));
  flapWings(g, 0);
  return g;
}

const _wm = new THREE.Matrix4(), _wq = new THREE.Quaternion(), _we = new THREE.Euler(0, 0, 0, 'ZYX'), _wp = new THREE.Vector3(), _ws = new THREE.Vector3(1.5, 1.5, 1.5);
function flapWings(g, t) {
  const { birds, wings } = g.userData;
  for (let i = 0; i < birds.length; i++) {
    const b = birds[i], f = Math.sin(t * 14 + b.ph) * 0.7;
    _wp.set(b.x, b.y, b.z);
    wings.setMatrixAt(i * 2, _wm.compose(_wp, _wq.setFromEuler(_we.set(0, 0, f)), _ws));
    wings.setMatrixAt(i * 2 + 1, _wm.compose(_wp, _wq.setFromEuler(_we.set(0, Math.PI, -f)), _ws));      // the other side: turned round, not mirrored
  }
  wings.instanceMatrix.needsUpdate = true;
}

// Kraken arm: a red strip over the lanes it will hit (the warning) and the arm, hinged at the deck edge.
const TENTACLE = { strike: 1.25, fall: 0.16, len: 6.2 };
function tentacleMeshes() {
  const g = new THREE.Group();
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 5, 1, 1, 4),
    new THREE.MeshBasicMaterial({ color: '#ff3b5c', transparent: true, opacity: 0.45, depthWrite: false }));
  strip.position.y = 0.05;
  // A smooth, tapering arm with a curled tip and a row of suckers on each flank.
  const P = '#8e2f52', S = '#f0b3c4', parts = [];
  parts.push(tube([[0, 0, 0], [0, 1.6, 0], [0, 3.2, 0], [0, 4.7, 0], [0.1, 5.7, 0], [0.45, 6.2, 0]], [0.8, 0.74, 0.62, 0.48, 0.34, 0.2], P, { radial: 10, steps: 16 }));
  for (let i = 0; i < 6; i++) {
    const y = 0.6 + i * 0.9, r = 0.72 - i * 0.085;
    parts.push(blob(0.17 - i * 0.012, 0.17 - i * 0.012, 0.08, S, 0, y, r, 0, 0, 0, 6));
    parts.push(blob(0.17 - i * 0.012, 0.17 - i * 0.012, 0.08, S, 0, y, -r, 0, 0, 0, 6));
  }
  const arm = new THREE.Mesh(merged(parts), vcMaterial);
  g.add(strip, arm);
  g.userData = { strip, arm };
  return g;
}

// Lightning: a glowing lane strip (the warning) and the bolt itself.
function boltMeshes() {
  const g = new THREE.Group();
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 7, 1, 1, 6),
    new THREE.MeshBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.45, depthWrite: false }));
  strip.position.set(0, 0.05, 1.5);
  const parts = [];
  const pts = [[0, 13, 0]];
  for (let i = 0; i < 7; i++) {
    const nx = (i % 2 ? 0.35 : -0.35) * (0.6 + (i % 3) * 0.2);
    pts.push([nx, 12 - i * 1.75 - 1.8, 0]);
  }
  // A jagged glowing channel that thins toward the ground.
  for (let i = 0; i < pts.length - 1; i++) parts.push(strut(pts[i], pts[i + 1], 0.16 - i * 0.012, '#fffbe0', 6, 0.17 - i * 0.012));
  const bolt = new THREE.Mesh(merged(parts), new THREE.MeshBasicMaterial({ color: '#fff6b0' }));
  const scorch = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.03, 14), new THREE.MeshBasicMaterial({ color: '#2a2018' }));
  scorch.position.y = 0.04;
  g.add(strip, bolt, scorch);
  g.userData = { strip, bolt, scorch };
  return g;
}

// Inside the kraken: wrecks of everything it swallowed on the way out here, rusted and slimed.
// wreck: the back half of a ship lying across two lanes (take the free lane).
// turbine: a wind turbine tower lying across the bridge, nacelle and a broken blade at the side (jump).
// solar: a torn floating-solar raft hanging across the bridge from slime strands (slide under).
// rig: a bent lattice leg of an oil rig standing in one lane (dodge).
const RUST = '#8a5a3a', SLIME = '#7ad65a';
function slime(p, n, x0, x1, y0, y1, z, seed) {
  for (let i = 0; i < n; i++) {
    const f = (Math.sin((i + 1) * 12.9898 + seed) * 43758.5453) % 1, u = Math.abs(f);
    p.push(blob(0.22 + u * 0.25, 0.08, 0.18 + u * 0.12, SLIME, x0 + (x1 - x0) * (i + u * 0.5) / n, y0 + (y1 - y0) * u, z + (u - 0.5) * 0.5, 0, i, 0, 8));
  }
}
function gutGeometry(type) {
  const p = [];
  if (type === 'turbine') {
    const W = '#dfe6ea';
    p.push(strut([-4.7, 0.34, 0], [4.4, 0.4, 0.05], 0.34, W, 14, 0.27));
    p.push(blob(1.0, 0.62, 0.6, '#cfd8dc', 5.0, 0.62, 0, 0, 0, 0.1, 12), blob(0.32, 0.32, 0.32, '#b8c2c8', 5.0, 0.62, 0.62, 0, 0, 0, 10));
    p.push(tube([[5.0, 0.8, 0.7], [4.7, 2.6, 0.9], [4.3, 4.6, 1.2], [4.1, 5.4, 1.3]], [0.32, 0.26, 0.14, 0.06], W, { radial: 8, steps: 10, flat: 0.35, side: [0, 0, 1] }));
    for (let i = 0; i < 5; i++) p.push(cone(0.12, 0.35 + (i % 3) * 0.15, W, -4.75, 0.2 + (i % 3) * 0.2, -0.2 + (i % 2) * 0.35, 6, 0, Math.PI / 2 + (i - 2) * 0.3));
    for (const x of [-2.6, -0.4, 1.9]) p.push(strut([x, 0.36, 0], [x + 0.6, 0.38, 0], 0.355, RUST, 14));
    slime(p, 7, -4.2, 4.0, 0.55, 0.72, 0.1, 1);
  } else if (type === 'solar') {
    const PANEL = '#1d3a6a', FRAME = '#d8dde2', FLOAT = '#eef2f4';
    for (let i = 0; i < 4; i++) {
      const x = -2.55 + i * 1.7, tilt = (i % 2 ? 1 : -1) * 0.22, y = 1.95 + (i % 2) * 0.15;
      p.push(rbox(1.6, 0.07, 1.05, PANEL, x, y, 0, 0.12, 0, tilt, 0.03), rbox(1.66, 0.05, 1.1, FRAME, x, y - 0.06, 0, 0.12, 0, tilt, 0.02));
      p.push(blob(0.55, 0.22, 0.4, FLOAT, x, y + 0.42, -0.3, 0, 0, tilt, 10));
    }
    p.push(strut([-3.5, 2.25, 0.35], [3.5, 2.3, 0.35], 0.06, FRAME, 6), strut([-3.5, 2.2, -0.35], [3.5, 2.15, -0.35], 0.06, FRAME, 6));
    for (const x of [-3.3, -1.0, 1.1, 3.3]) p.push(tube([[x, 7.5, 0], [x + 0.2, 4.6, 0.1], [x, 2.45, 0]], [0.12, 0.08, 0.05], SLIME, { radial: 6, steps: 6 }));
    for (let i = 0; i < 6; i++) p.push(tube([[-2.8 + i * 1.1, 1.85, 0.2], [-2.8 + i * 1.1, 1.45 + (i % 3) * 0.06, 0.25]], [0.06, 0.03], SLIME, { radial: 5, steps: 3 }));
  } else if (type === 'rig') {
    const Y = '#d9a21a';
    p.push(strut([-0.55, 0, 0.2], [-0.15, 4.3, -0.2], 0.15, Y, 8), strut([0.55, 0, 0.2], [0.35, 4.1, -0.3], 0.15, Y, 8));
    for (let i = 0; i < 4; i++) {
      const y0 = 0.2 + i * 1.0, y1 = y0 + 1.0;
      p.push(strut([-0.5 + y0 * 0.09, y0, 0.15], [0.5 - y1 * 0.04, y1, 0.1], 0.06, i % 2 ? RUST : Y, 6));
      p.push(strut([0.5 - y0 * 0.04, y0, 0.15], [-0.5 + y1 * 0.09, y1, 0.1], 0.06, Y, 6));
    }
    p.push(rbox(1.5, 0.18, 1.1, RUST, 0.1, 4.25, -0.25, 0.25, 0, -0.18, 0.06));
    p.push(blob(0.5, 0.25, 0.5, '#2a2e36', 0, 0.12, 0, 0, 0, 0, 10));
    slime(p, 5, -0.5, 0.5, 0.3, 3.8, 0.25, 3);
  } else {
    // Centred on the middle of its two lanes, bow toward +X: the hull lies on its side, open on top.
    const H = '#5a4a3a';
    const h = hull(4.4, 2.2, 1.6, H, 0, 0, 0, { bow: 0.7 });
    h.rotateY(-Math.PI / 2).rotateX(0.35).translate(0, 1.6, 0);
    p.push(h);
    for (let i = 0; i < 5; i++) { const x = -1.6 + i * 0.8; p.push(tube([[x, 0.1, -1.0], [x, 2.4, -0.7], [x, 2.6, 0.3], [x, 1.9, 0.9]], [0.1, 0.09, 0.08, 0.06], RUST, { radial: 5, steps: 8 })); }
    for (let i = 0; i < 6; i++) p.push(blob(0.35 + (i % 3) * 0.15, 0.12, 0.3, SLIME, -1.8 + i * 0.75, 0.08 + (i % 2) * 1.4, 0.5 - (i % 3) * 0.5, 0, i, 0, 8));
  }
  return merged(p);
}
// Acid geyser: a green glowing strip on the deck, then a bubbling column bursts out of it.
function acidMeshes() {
  const g = new THREE.Group();
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 5, 1, 1, 4),
    new THREE.MeshBasicMaterial({ color: '#7dff5a', transparent: true, opacity: 0.45, depthWrite: false }));
  strip.position.set(0, 0.05, 1.0);
  const jet = new THREE.Mesh(merged([
    paintAcid(new THREE.CylinderGeometry(0.45, 0.75, 5, 12, 4, true).translate(0, 2.5, 0)),
    paintAcid(new THREE.SphereGeometry(0.75, 12, 8).scale(1, 0.7, 1).translate(0, 5, 0)),
  ]), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.2, 0.5), transparent: true, opacity: 0.8, depthWrite: false }));
  const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.03, 16), new THREE.MeshBasicMaterial({ color: '#3a8a1a' }));
  pool.position.y = 0.04;
  g.add(strip, jet, pool);
  g.userData = { strip, bolt: jet, scorch: pool };
  return g;
}
function paintAcid(g) { g.deleteAttribute('uv'); return g; }

function craneMeshes() {
  const frame = merged([
    ...[-1, 1].map((s) => cyl(0.16, CRANE.pivotY + 0.6, '#ffc400', s * 4.2, (CRANE.pivotY + 0.6) / 2, 0, 10)),
    ...[-1, 1].map((s) => blob(0.32, 0.1, 0.32, '#2a2e36', s * 4.2, 0.05, 0, 0, 0, 0, 10)),
    rbox(8.8, 0.4, 0.45, '#ffc400', 0, CRANE.pivotY + 0.4, 0, 0, 0, 0, 0.12),
    rbox(8.8, 0.08, 0.5, '#2a2e36', 0, CRANE.pivotY + 0.62, 0, 0, 0, 0, 0.03),
    ...[-3, -1.5, 0, 1.5, 3].map((x) => rbox(0.08, 0.38, 0.47, '#2a2e36', x, CRANE.pivotY + 0.4, 0, 0, 0, 0, 0.03)),
  ]);
  const netH = CRANE.w / 2;
  const swing = merged([
    cyl(0.03, CRANE.reach - netH - 0.1, '#3a3a3a', 0, -(CRANE.reach - netH) / 2, 0, 6),
    blob(0.15, 0.15, 0.15, '#2a2e36', 0, -(CRANE.reach - netH - 0.15), 0, 0, 0, 0, 8),
    rbox(1.3, 1.3, 0.4, '#8b6a3e', 0, -CRANE.reach, 0, 0, 0, 0, 0.08),
    ...[-0.4, 0, 0.4].map((x) => rbox(0.05, 1.34, 0.44, '#5a4426', x, -CRANE.reach, 0, 0, 0, 0, 0.02)),
    ...[-0.4, 0, 0.4].map((y) => rbox(1.34, 0.05, 0.44, '#5a4426', 0, -CRANE.reach + y, 0, 0, 0, 0, 0.02)),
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
  const turn = (geo, x, y, z) => geo.rotateY(-Math.PI / 2).translate(x, y, z);
  const boat = merged([
    turn(hull(8.2, 2.7, 2.3, '#c8322b', 0, 0, 0, { bow: 0.66 }), -2.0, 1.1, 0),      // red hull, deck at 1.1
    turn(hull(8.3, 2.78, 0.38, '#f4f4ee', 0, 0, 0, { bow: 0.66 }), -2.0, 1.2, 0),    // white sheer line
    rbox(5.4, 0.12, 2.3, '#6b4a2b', -2.6, 1.16, 0, 0, 0, 0, 0.05),                    // deck
    rbox(2.2, 1.6, 2.0, '#f4f4ee', -4.0, 1.95, 0, 0, 0, 0, 0.25),                     // cabin
    rbox(2.25, 0.35, 2.05, '#1b2a44', -4.0, 2.2, 0, 0, 0, 0, 0.12),                   // windows
    cyl(0.28, 1.2, '#2a2e36', -4.6, 3.2, 0, 10),                                      // funnel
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
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.9, 8), BEACON_POLE);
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
    parts.push(cone(0.3, 0.5, c, 0, 0.2, 0, 14), cyl(0.11, 0.45, c, 0, -0.22, 0, 10), blob(0.11, 0.05, 0.11, c, 0, -0.45, 0, 0, 0, 0, 8));
  } else if (type === 'shield') {
    parts.push(blob(0.42, 0.42, 0.08, c, 0, 0, 0, 0, 0, 0, 14), blob(0.27, 0.27, 0.1, '#cfefff', 0, 0, 0, 0, 0, 0, 12));
  } else if (type === 'magnet') {
    // A horseshoe magnet with silver poles.
    parts.push(tube([[-0.24, 0.32, 0], [-0.24, -0.12, 0], [0, -0.34, 0], [0.24, -0.12, 0], [0.24, 0.32, 0]], [0.09, 0.1, 0.1, 0.1, 0.09], c, { radial: 8, steps: 12 }),
      cyl(0.1, 0.14, '#d9dde3', -0.24, 0.38, 0, 10), cyl(0.1, 0.14, '#d9dde3', 0.24, 0.38, 0, 10));
  } else {
    // A gold star coin.
    parts.push(cyl(0.34, 0.12, c, 0, 0, 0, 20, Math.PI / 2), cyl(0.22, 0.14, '#fff3c4', 0, 0, 0, 20, Math.PI / 2));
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

// The sign over a hole that leads under the jetty: a lit rim and two arrows that point down into it.
function doorGeometry() {
  const p = [];
  for (const s of [-1, 1]) p.push(box(2.0, 0.07, 0.12, '#ffffff', 0, 0.06, s * 1.0), box(0.12, 0.07, 2.0, '#ffffff', s * 0.96, 0.06, 0));
  for (const y of [0.75, 1.45]) p.push(cone(0.42, 0.5, '#ffffff', 0, y, 0, 4, Math.PI));
  return merged(p);
}

export class Spawner {
  constructor(scene, quality, particles) {
    this.zone = () => '';      // zone(d): scenery zone at distance d ('deep' has kraken arms), set by main.js
    this.plain = () => false; // plain(d): only normal rows there, nothing that comes in from the side (a fork), set by main.js
    this.towY = () => 0;      // towY(d, t): height of the tow's deck, set by main.js
    this.lift = () => 0;      // lift(d): height of a wave ride at distance d, set by main.js
    this.scene = scene;
    this.quality = quality;
    this.particles = particles;
    this.geos = {};
    for (const t of ['barrier', 'gate', 'block', 'gap', 'barrel', 'snowball', 'log', 'buoy', 'pile', 'stack']) this.geos[t] = obstacleGeometry(t);
    this.obstacles = [];
    this.door = () => false;  // door(d): a hole at distance d leads under the jetty (under.js), set by main.js
    this.cut = null;          // { from, to }: this stretch belongs to a trip under the jetty; the course leaves it empty
    this.doorMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.7, 2.1) });
    this.doorGeo = doorGeometry();
    this.markerMat = new THREE.MeshBasicMaterial({ map: warningTexture(), transparent: true, opacity: 0.9, depthWrite: false });

    this.coinCap = 240;
    const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.08, 18).rotateX(Math.PI / 2);
    const coinMat = this.coinMat = new THREE.MeshStandardMaterial({ color: '#ffc928', emissive: '#7a5200', metalness: 0.5, roughness: 0.35 });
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
    this.carve = 0;
    this.pat = null;          // the pattern that is running
    this.recent = [];         // names of the last few, so none comes back soon
    this.cut = null;
    this.doorK = 0;           // how many of the route's ways down have been placed
    this.calm = false;        // the kraken has let go: the rest of the dive is clear
    this.quiet = quiet;   // quiet(d) -> true where no obstacles may spawn (milestone swoops)
    for (const o of this.obstacles) this._release(o);
    for (const p of this.pickups) { p.on = false; p.mesh.visible = false; }
    for (let i = 0; i < this.coinCap; i++) { this.coins[i].on = false; this.coinMesh.setMatrixAt(i, this._zero); }
    this.coinMesh.instanceMatrix.needsUpdate = true;
    this.nextZ = -45;
    this.nextPickup = 260 + R() * 150;
    this.lifeSpawned = false;
    // Weather spells: rain or snow for a few hundred metres, then clear again.
    this.spells = [];
    let wd = 450 + R() * 300;
    for (let i = 0; i < 40; i++) {
      const len = 320 + R() * 160;
      this.spells.push({ from: wd, to: wd + len, type: R() < 0.5 ? 'rain' : 'snow' });
      wd += len + 450 + R() * 400;
    }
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
      // Every type is built POOL times by warm(). Building one more here means a mesh and its buffers are
      // made in the middle of a run: raise POOL for this type. The perf test fails on this warning.
      if (this.warmed) console.warn(`[buoy] pool empty, building a ${type} mid-run`);
      let mesh;
      o = { type };
      if (type === 'crane') {
        mesh = craneMeshes();
      } else if (type === 'link') {
        mesh = new THREE.Object3D();        // open water: nothing to draw
      } else if (type === 'gull') {
        mesh = gullMeshes();
      } else if (type === 'bolt') {
        mesh = boltMeshes();
      } else if (type === 'tentacle') {
        mesh = tentacleMeshes();
      } else if (type === 'acid') {
        mesh = acidMeshes();
      } else if (type === 'wreck' || type === 'turbine' || type === 'solar' || type === 'rig') {
        mesh = new THREE.Mesh(gutGeometry(type), vcMaterial);
      } else if (type === 'ridge' || type === 'hawser') {
        mesh = new THREE.Mesh(this.geos[type] ||= keeperGeometry(type), vcMaterial);
      } else if (type === 'tsunami') {
        // The wave, the holes it leaves in up to two lanes, and the same lane warnings as the ship.
        mesh = new THREE.Group();
        o.wave = this.makeWave();
        o.wave.frustumCulled = false;
        o.holes = [0, 1].map(() => { const h = new THREE.Mesh(this.geos.gap, vcMaterial); h.scale.set(1.12, 1, 1.5); h.receiveShadow = true; mesh.add(h); return h; });
        mesh.add(o.wave);
        o.markers = shipMeshes(this.markerMat).markers;
        o.markers.forEach((m) => { this.scene.add(m); bendObject(m); });
      } else if (type === 'ship') {
        const s = shipMeshes(this.markerMat);
        mesh = s.boatMesh;
        o.markers = s.markers;
        s.markers.forEach((m) => { this.scene.add(m); bendObject(m); });
      } else {
        mesh = new THREE.Mesh(this.geos[type], vcMaterial);
        if (type === 'gap') { o.sign = new THREE.Mesh(this.doorGeo, this.doorMat); mesh.add(o.sign); }
      }
      // The gulls' wings cast none: an instanced caster needs a shadow shader of its own, built mid-run.
      mesh.traverse((m) => { if (m.isMesh) m.castShadow = type !== 'gap' && type !== 'tsunami' && !m.isInstancedMesh; });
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
      vx: 0, vy: 0, spin: 0, live: true, dropY: 0, boss: false, base: 0, door: false, keep: false, tow: false, struck: false });
    if (o.sign) o.sign.visible = false;
    o.mesh.visible = true;
    o.mesh.position.set(o.x, type === 'barrel' ? 0.45 : type === 'snowball' ? 0.95 : 0, z);
    o.mesh.rotation.set(0, 0, 0);
    return o;
  }

  // Boss: an obstacle that falls from the sky onto a lane and lands just before the bot gets there.
  drop(type, lane, z) {
    const o = this._obstacle(type, lane, z);
    o.boss = true;                 // a tap can knock it back (taps.js)
    o.dropY = 8;
    o.mesh.position.y += o.dropY;
    return o;
  }

  // Part of a trip under the jetty: base is the level it stands on.
  put(type, lane, z, base) {
    const o = this._obstacle(type, lane, z);
    o.keep = true; o.base = base;
    o.hit.y0 += base; o.hit.y1 += base;
    o.mesh.position.y = base;
    if (type === 'stack') o.passed = true;      // running along a roof is not a near miss
    return o;
  }

  // The Keeper: something that springs up out of the deck across all lanes. It stands within a fifth of a second.
  spring(type, lane, z) {
    const o = this._obstacle(type, lane, z);
    o.grow = 0;
    o.mesh.scale.y = 0.01;
    return o;
  }

  // Takes the course out of a stretch, from distance `from` to `to`. What stands there can no longer hurt;
  // it is put away a moment later, when the camera is under the deck (_cut).
  cutOut(from, to) {
    this.cut = { from, to, wait: 0.35 };
    for (const o of this.obstacles) if (o.on && -o.z > from && -o.z < to) o.live = false;
  }
  _cut(dt) {
    const c = this.cut;
    if ((c.wait -= dt) > 0) return;
    const inside = (o) => o.on && !o.keep && -o.z > c.from && -o.z < c.to;
    for (const o of this.obstacles) if (inside(o)) this._release(o);
    for (let i = 0; i < this.coinCap; i++) if (inside(this.coins[i])) { this.coins[i].on = false; this.coinMesh.setMatrixAt(i, this._zero); }
    for (const p of this.pickups) if (inside(p)) { p.on = false; p.mesh.visible = false; if (p === this.life) this.lifeSpawned = false; }
  }

  // One obstacle on the tow (forkplan.js): { type, lane, x, at, hd, x0 }.
  // x0: a loose container starts there and slides to x.
  putTow(i) {
    const o = this._obstacle(i.type, i.lane, -i.at);
    o.tow = true;
    o.x = i.x; o.x0 = i.x0 ?? i.x;
    o.cx = o.mesh.position.x = o.x0;
    if (i.hd) o.hit.hd = i.hd;
  }

  // A power-up at the end of the tow. The seed picks which, so a course always has the same one.
  prize(x, z, seed) {
    const all = this.pickups.filter((p) => p !== this.life), kinds = [...new Set(all.map((p) => p.type))], type = kinds[seed % kinds.length];
    const p = all.find((q) => q.type === type && !q.on);
    if (!p) return;
    Object.assign(p, { on: true, x, y: 1.0, z });
    p.mesh.visible = true;
  }

  _coin(x, y, z, keep = false) {
    const c = this.coins.find((k) => !k.on);
    if (c) Object.assign(c, { on: true, x, y, z, keep, pulled: false });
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
    Object.assign(p, { on: true, x: LANES[lane], y: 1.0 + this.lift(-z), z });
    p.mesh.visible = true;
  }

  // ---------- rows ----------
  // Returns extra spacing to add after this row.
  _row(z, d) {
    if (this.lift(d) > 0.98 * this.lift.max) { this.pat = null; return this._rideRow(z, d); }
    const quiet = this.quiet(d);
    if (quiet) { this.pat = null; if (quiet !== 'bare') this._coinLine(1, z, 8); return 0; }
    if (this.doors && d >= (this.doors()[this.doorK] ?? Infinity)) { this.doorK++; if (this.door(d)) return this._doorRow(z, d); }
    if (this.pat && !this.zone(d).match(/gut|dive/)) return this._patternRow(z, d);      // finish the pattern first
    const st = stageAt(d, this.diff);
    const F = new Set(STAGES.slice(0, st + 1).map((s) => s.feature));
    const special = d - this.lastSpecial > 70 && !this.plain(d);
    const r = R() * 0.75, w = this.weatherAt(d), wr = R() * 0.75;      // special rows come between two patterns
    if (this.zone(d) === 'gut' || this.zone(d) === 'dive') this.pat = null;
    if (this.zone(d) === 'gut') return this._gutRow(z, d);
    if (this.zone(d) === 'dive') {
      // The dive: the kraken's arms, one after another, until it lets go (calm). Then only coins.
      if (this.calm) {
        // Draws the same random numbers and takes the same space as the arm it replaces: how fast you beat the
        // kraken must not change the course after it, or a friend on the same seed gets another one.
        R(); R();
        this.lastSpecial = d;
        const n = Math.round(d / 22);
        this._coinLine([1, 0, 1, 2][n % 4], z, 7);
        this._coinLine([1, 0, 1, 2][(n + 1) % 4], z - 19, 7);
        return 22;
      }
      const extra = this._tentacleRow(z, d);
      this.obstacles.forEach((o) => { if (o.on && o.type === 'tentacle' && !o.struck) o.boss = true; });      // a tap sends it back
      return extra + 6;
    }
    if (special && this.zone(d) === 'deep' && R() < 0.5) return this._tentacleRow(z, d);
    if (w && special && wr < 0.4) return w === 'rain' ? this._boltRow(z, d) : this._snowballRow(z, d);
    if (special && F.has('ship') && r < 0.14) return this._shipRow(z, d);
    if (special && F.has('gull') && this.makeWave && r >= 0.4 && r < 0.52) return this._tsunamiRow(z, d);
    if (special && F.has('crane') && r < 0.26) return this._craneRow(z, d);
    if (special && F.has('barrel') && r < 0.4) return this._barrelRow(z, d);

    this.pat = dealPattern(R, d, F, this.diff.unlock, this.recent);
    return this._patternRow(z, d);
  }

  // The way down: a glowing hole with coins that lead to it, a container beside it, and a free lane.
  _doorRow(z, d) {
    const [hole, wall] = shuffle([0, 1, 2]);
    this.pat = null;
    if (this.diff.lesson) {
      for (let l = 0; l < 3; l++) { const o = this._obstacle('gap', l, z); o.door = o.sign.visible = true; }
      return 0;
    }
    const o = this._obstacle('gap', hole, z);
    o.door = o.sign.visible = true;
    this._obstacle('block', wall, z);
    this._coinLine(hole, z + 1, 5);
    return 0;
  }

  // One row of the pattern that is running (patterns.js). Returns the extra spacing its beat asks for.
  _patternRow(z, d) {
    const { p, flip } = this.pat, row = p.rows[this.pat.i++], side = (l) => (flip ? 2 - l : l);
    if (this.pat.i >= p.rows.length) this.pat = null;
    let free = null;
    for (let l = 0; l < 3; l++) {
      const type = row.cells[l];
      if (type) {
        const o = this._obstacle(type, side(l), z);
        if (type === 'gap' && this.door(d)) o.door = o.sign.visible = true;
      } else if (l !== row.coin) free = side(l);
    }
    // Coins: a line, an arc over something to jump, or a low line under something to slide under.
    // Over an obstacle beside a free lane they come closer together: more for the harder way.
    const on = row.cells[row.coin], x = LANES[side(row.coin)], rich = on && row.cells.includes(null);
    const n = rich ? 4 : 3, step = rich ? 1.25 : 1.7;
    if (!on) this._coinLine(side(row.coin), z, 5);
    else if (on === 'barrier' || on === 'gap') for (let k = -n; k <= n; k++) this._coin(x, 0.9 + 1.0 * (1 - (k * step / 6.1) ** 2), z + k * step);
    else for (let k = -n + 1; k < n; k++) this._coin(x, 0.55, z + k * step);
    if (free !== null && d > this.nextPickup) {
      this._pickup(free, z);
      this.nextPickup = d + 300 + R() * 250;
    }
    const v = speedAt(this.diff, d), gap = this.gapFor(d, v);
    return Math.max(row.beat * gap, minRowTime(d) * v) - gap;
  }

  // Wave ride: the coins weave across the lanes, and things the wave picked up block the other lanes.
  // They lie on the deck until the wave reaches them, then float up to the bot (see _animateObstacle).
  _rideRow(z, d) {
    const lane = [1, 0, 1, 2][this.carve++ % 4], y = this.lift(d);
    for (let k = 0; k < 7; k++) { const cz = z + 3 + k * 2.1; this._coin(LANES[lane], 0.9 + this.lift(-cz), cz); }
    const put = (type, l) => { const o = this._obstacle(type, l, z); o.base = y; o.hit.y0 += y; o.hit.y1 += y; o.mesh.rotation.y = (R() - 0.5) * 0.3; };
    const others = shuffle([0, 1, 2].filter((l) => l !== lane));
    put(R() < 0.6 ? 'buoy' : 'log', others[0]);
    if (R() < 0.6) put(R() < 0.5 ? 'buoy' : 'log', others[1]);
    // The wave is faster than the run, so its rows need more metres to leave the same time.
    const v = speedAt(this.diff, d);
    return Math.max(0, RIDE_ROW_TIME * RIDE.speed * v - this.gapFor(d, v));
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

  // A tsunami rolls in from one side and smashes one or two lanes out of the jetty, like the ship.
  _tsunamiRow(z, d) {
    const side = R() < 0.5 ? -1 : 1;           // -1: comes from the left
    const lanesHit = R() < 0.5 ? 1 : 2;
    const oz = z - 14;
    const o = this._obstacle('tsunami', side < 0 ? 0 : 2, oz);
    const edge = side * (lanesHit === 1 ? 1.1 : -1.1);          // the inner edge of the damage is a lane edge
    Object.assign(o, { side, lanesHit, state: 'wait', after: 0, live: false });
    o.cx = (edge + side * 3.7) / 2;
    o.hit.hw = Math.abs(edge - side * 3.7) / 2;
    o.mesh.position.set(0, 0, oz);
    o.wave.rotation.y = side < 0 ? Math.PI : 0;                 // the face looks at the jetty
    o.wave.position.set(side * TSUNAMI.startOffset, -0.75, 0);
    o.wave.scale.set(1.15, 0.6, 1);
    o.wave.visible = true;
    const hitLanes = side < 0 ? [0, 1].slice(0, lanesHit) : [2, 1].slice(0, lanesHit);
    o.holes.forEach((h, i) => { h.visible = false; if (i < hitLanes.length) h.position.set(LANES[hitLanes[i]], 0, 0); });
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

  weatherAt(d) {
    for (const s of this.spells) if (d >= s.from && d < s.to) return s.type;
    return null;
  }

  _snowballRow(z, d) {
    // Rolls back toward the runner like a barrel, but too big to jump: change lane.
    const lane = pick([0, 1, 2]);
    const o = this._obstacle('snowball', lane, z - 24);
    o.rolling = false;
    this._coinLine((lane + 1 + (R() < 0.5 ? 1 : 0)) % 3, z - 24);
    this.lastSpecial = d;
    return 24;
  }

  _tentacleRow(z, d) {
    // From one side the arm covers the near lane, or the near and the middle lane. One lane stays free.
    const side = R() < 0.5 ? -1 : 1, n = R() < 0.45 ? 2 : 1;
    const o = this._obstacle('tentacle', side < 0 ? 0 : 2, z - 8);
    const edge = LANES[2] + 1.5, inner = n === 2 ? -0.95 : LANES[2] - 0.95;      // measured from the centre line, on the arm's side
    Object.assign(o, { live: false, struck: false, side, cx: side * (LANES[2] + 0.95 + inner) / 2, fallT: 0 });
    o.hit.hw = (LANES[2] + 0.95 - inner) / 2;
    const u = o.mesh.userData;
    o.mesh.position.x = 0;
    u.strip.visible = true;
    u.strip.position.x = o.cx; u.strip.scale.x = (o.hit.hw * 2) / 1.9;
    u.arm.position.set(side * edge, -7, 0);
    u.arm.rotation.set(0, 0, 0);
    u.arm.scale.set(1, (edge - inner + 0.3) / TENTACLE.len, 1);
    this._coinLine(side < 0 ? 2 : 0, z - 8, 6);
    this.lastSpecial = d;
    return 16;
  }

  // Inside the kraken: wrecks of the earlier zones (ship, wind turbine, floating solar, oil rig) and acid,
  // with more coins than anywhere else (everything it ever swallowed). There is always a way through.
  _gutRow(z, d) {
    const r = R();
    const treasure = (lanes, zz, n = 7) => lanes.forEach((l) => this._coinLine(l, zz, n));
    if (r < 0.16) {
      const lane = pick([0, 1, 2]);
      const o = this._obstacle('acid', lane, z - 8);
      Object.assign(o, { live: false, struck: false });
      const u = o.mesh.userData;
      u.strip.visible = true; u.bolt.visible = false; u.scorch.visible = false;
      treasure([0, 1, 2].filter((l) => l !== lane), z - 8, 6);
      return 14;
    }
    if (r < 0.37) {                             // the turbine tower across all lanes: jump
      const o = this._obstacle('turbine', 1, z);
      o.mesh.rotation.y = R() < 0.5 ? 0 : Math.PI;
      for (let k = -2; k <= 2; k++) this._coin(LANES[1], 1.4 + (2 - Math.abs(k)) * 0.35, z + k * 1.7);  // an arc over it
      return 6;
    }
    if (r < 0.58) {                             // the solar raft across all lanes: slide under
      const o = this._obstacle('solar', 1, z);
      o.mesh.rotation.y = R() < 0.5 ? 0 : Math.PI;
      for (let k = -2; k <= 2; k++) this._coin(LANES[pick([0, 1, 2])], 0.5, z + k * 1.8);
      return 6;
    }
    if (r < 0.79) {                             // rig legs in one or two lanes: dodge
      const lanes = shuffle([0, 1, 2]).slice(0, R() < 0.55 ? 2 : 1);
      lanes.forEach((l) => { const o = this._obstacle('rig', l, z); o.mesh.rotation.y = (R() - 0.5) * 0.8; });
      treasure([0, 1, 2].filter((l) => !lanes.includes(l)), z);
      return 4;
    }
    const left = R() < 0.5;                     // the ship covers lanes 0-1 or 1-2
    const o = this._obstacle('wreck', left ? 0 : 1, z);
    o.cx = (LANES[left ? 0 : 1] + LANES[left ? 1 : 2]) / 2;
    o.mesh.position.x = o.cx;
    o.mesh.rotation.y = left ? 0 : Math.PI;
    treasure([left ? 2 : 0], z, 9);
    return 8;
  }

  _boltRow(z, d) {
    // The lane glows from far away; the bolt lands about a second before you get there.
    const lane = pick([0, 1, 2]);
    const o = this._obstacle('bolt', lane, z - 8);
    Object.assign(o, { live: false, struck: false });
    const u = o.mesh.userData;
    u.strip.visible = true; u.bolt.visible = false; u.scorch.visible = false;
    this._coinLine(pick([0, 1, 2].filter((l) => l !== lane)), z - 8, 6);
    this.lastSpecial = d;
    return 16;
  }

  gapFor(d, speed) {
    return (Math.max(13, 23 - d / 200) + speed * 0.35) * this.diff.gap;
  }

  // Build one of every obstacle and compile its shaders up front, so the first
  // ship or crane of a run does not stall a frame.
  // Builds the whole pool now (POOL of each type), so no mesh is created during a run. Then shows
  // everything in the scene once, hidden things too (rain, drone, whale, scenery), and compiles their
  // shaders for `target`, the surface the game really draws the scene into. A shader compiled for
  // another surface is not reused, and compiling one mid-run stalls a frame.
  warm(renderer, camera, target = null) {
    const made = [];
    for (const t in POOL) {
      if (t === 'tsunami' && !this.makeWave) continue;
      for (let i = 0; i < POOL[t]; i++) made.push(this._obstacle(t, 1, -20));
    }
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.compile(this.scene, camera);
    if (target) {
      // Then really draw it all once into the off-screen surface, with nothing culled. That sends every
      // mesh and texture to the graphics chip and compiles the shadow shaders too. Nothing reaches the screen.
      const culled = [];
      this.scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
      renderer.render(this.scene, camera);
      culled.forEach((o) => { o.frustumCulled = true; });
    }
    renderer.setRenderTarget(before);
    hidden.forEach((o) => { o.visible = false; });
    made.forEach((o) => this._release(o));
    this.warmed = true;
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

    if (this.cut) { if (-pz > this.cut.to) this.cut = null; else this._cut(dt); }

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
      if (o.z - Math.max(6, o.hit.hd + 6) > pz) { this._release(o); continue; }
      if (o.dropY > 0) {
        const fall = Math.min(o.dropY, 9.5 * dt);
        o.dropY -= fall;
        o.mesh.position.y -= fall;
        if (o.dropY <= 0) on.landed?.(o);
      }
      this._animateObstacle(o, ctx, on, pz, speed, t, dt);

      const h = o.hit;
      if (o.live && pb.maxX > o.cx - h.hw && pb.minX < o.cx + h.hw &&
          pb.maxZ > o.z - h.hd && pb.minZ < o.z + h.hd &&
          pb.maxY > h.y0 && pb.minY < h.y1) {
        if (o.door && player.sliding > 0) {
          o.live = false;
          on.door(o);                  // slid into a glowing hole: down it goes
        } else if (protectedRun && o.type !== 'gap' && o.type !== 'tsunami' && o.type !== 'link') {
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
          ? (h.y0 <= o.base + 0.05 && pb.minY - h.y1 < 0.45 && pb.minY > h.y1 - 0.01)
          : lateral < 0.4;
        if (tight && o.type !== 'crane') on.near(o, Math.sign(o.cx - player.x) || 1);
        else if (!sameLane && lateral < 2.6) on.pass?.(o, o.cx - player.x);     // heard rushing past in its lane
      }
    }

    this._updateCoins(ctx, on, pb, pz, t, dt);
    this._updatePickups(ctx, on, pb, pz, t);
  }

  _animateObstacle(o, ctx, on, pz, speed, t, dt) {
    if (o.tow) {
      // It stands on a barge. The hit box goes with the deck under the bot, so heaving never makes a jump harder.
      o.mesh.position.y = this.towY(-o.z, t);
      if (o.x0 !== o.x) {
        const ttr = (pz - o.z) / Math.max(speed, 1), u = Math.min(1, Math.max(0, (SLIDE.from - ttr) / (SLIDE.from - SLIDE.to)));
        o.cx = o.mesh.position.x = o.x0 + (o.x - o.x0) * u * u;
        o.mesh.rotation.z = u > 0 && u < 1 ? (o.x0 - o.x) * 0.03 : 0;      // it leans back as it goes
        if (u > 0 && !o.struck) { o.struck = true; on.cargo?.(o); }
      }
      o.hit.y0 = HIT[o.type].y0 + ctx.player.ground; o.hit.y1 = HIT[o.type].y1 + ctx.player.ground;
    } else if (o.base > 0) {
      // Lifted by the wave as it arrives, then rocking on it.
      const u = Math.min(1, Math.max(0, (9 - (pz - o.z)) / 5));
      o.mesh.position.y = o.base * u * u * (3 - 2 * u);
      o.mesh.rotation.z = Math.sin(t * 2.6 + o.z) * 0.12 * u;
    } else if (o.type === 'ridge' || o.type === 'hawser') {
      if (o.grow < 1) { o.grow = Math.min(1, o.grow + dt * 5); o.mesh.scale.y = o.grow * (1 + 0.5 * Math.sin(o.grow * Math.PI)); }
    } else if (o.door) {
      o.sign.position.y = 0.12 * Math.sin(t * 6);
    } else if (o.type === 'barrel') {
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
    } else if (o.type === 'snowball') {
      if (!o.rolling && pz - o.z < 80) o.rolling = true;
      if (o.rolling) {
        o.z += SNOWBALL_SPEED * dt;
        o.mesh.position.z = o.z;
        o.mesh.rotation.x += (SNOWBALL_SPEED / 0.95) * dt;
      }
    } else if (o.type === 'gull') {
      if (pz - o.z < 70) flapWings(o.mesh, t);
      if (pz - o.z < 40) { o.z += 3 * dt; o.mesh.position.z = o.z; }   // they flap toward you
    } else if (o.type === 'tentacle') {
      const u = o.mesh.userData;
      const ttr = (pz - o.z) / Math.max(speed, 1);
      if (!o.struck) {
        u.strip.material.opacity = 0.3 + 0.3 * (Math.sin(t * 12) > 0 ? 1 : 0);
        // It comes up out of the sea beside the walkway and sways while it waits.
        u.arm.position.y = Math.min(-0.4, u.arm.position.y + 9 * dt * (ttr < TENTACLE.strike + 1.6 ? 1 : 0));
        u.arm.rotation.z = -o.side * 0.12 + Math.sin(t * 3) * 0.06;
        if (ttr <= TENTACLE.strike) { o.struck = true; o.fallT = 0; on.tentacleWarn?.(o); }
      } else if (o.fallT < TENTACLE.fall) {
        o.fallT += dt;
        const k = Math.min(1, o.fallT / TENTACLE.fall);
        u.arm.position.y = -0.4;
        u.arm.rotation.z = o.side * (Math.PI / 2 - 0.1) * k * k;
        if (k >= 1) {
          o.live = true;
          u.strip.material.opacity = 0.6;
          this.particles?.burst(o.cx, 0.4, o.z, 20, '#e8f7ff', { speed: 6, up: 7, size: 0.16, life: 0.6 });
          on.tentacle?.(o);
        }
      }
    } else if (o.type === 'bolt' || o.type === 'acid') {
      const u = o.mesh.userData, acid = o.type === 'acid';
      const ttr = (pz - o.z) / Math.max(speed, 1);
      if (acid && o.struck) { u.bolt.scale.set(1 + Math.sin(t * 30) * 0.08, Math.min(1, (t - o.strikeT) * 6), 1 + Math.cos(t * 27) * 0.08); }
      if (!o.struck) {
        u.strip.material.opacity = 0.3 + 0.3 * (Math.sin(t * 12) > 0 ? 1 : 0);
        if (ttr <= (acid ? ACID_STRIKE : BOLT_STRIKE)) {
          o.struck = true; o.live = true; o.strikeT = t;
          u.bolt.visible = true; u.scorch.visible = true;
          this.particles?.burst(o.cx, 0.4, o.z, 18, acid ? '#9dff6a' : '#fff3a0', { speed: 6, up: acid ? 11 : 7, size: 0.12, life: 0.6 });
          if (acid) on.acid?.(o); else on.bolt?.(o);
        }
      } else {
        u.bolt.visible = acid || t - o.strikeT < 0.35 || Math.sin((t - o.strikeT) * 40) > -0.3;
        u.strip.material.opacity = 0.6;
      }
    } else if (o.type === 'solar') {
      o.mesh.rotation.z = Math.sin(t * 1.3 + o.z) * 0.03;      // the raft sways on its slime strands
    } else if (o.type === 'tsunami') {
      const ttr = (pz - o.z) / Math.max(speed, 1), w = o.wave;
      if (o.state === 'wait' && ttr <= TSUNAMI.warn) { o.state = 'warn'; on.tsunamiWarn?.(o); }
      if (o.state === 'warn') {
        const p = Math.min(1, (TSUNAMI.warn - ttr) / (TSUNAMI.warn - TSUNAMI.impact));
        const e = p * p;
        w.position.x = o.side * (4.2 + TSUNAMI.startOffset * (1 - e));
        w.scale.y = 0.6 + 1.0 * e;                        // it rears up as it nears the jetty
        const blink = Math.sin(t * 18) > -0.2;
        o.markers.forEach((m, i) => { m.visible = i < o.hitLanes.length && blink; });
        if (p >= 1) {
          o.state = 'broken';
          o.live = true;
          o.markers.forEach((m) => { m.visible = false; });
          o.holes.forEach((h, i) => { h.visible = i < o.hitLanes.length; });
          on.tsunamiImpact?.(o);
        }
      } else if (o.state === 'broken' && w.visible) {
        // The broken wave washes on across the jetty and sinks away.
        o.after += dt;
        w.position.x -= o.side * 11 * dt;
        w.scale.y = Math.max(0, 1.6 * (1 - o.after / 0.8));
        if (o.after > 0.8) w.visible = false;
      }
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
    const R2 = (ctx.magnetRadius || POWERS.magnet.radius) ** 2;
    const cy = player.y + 0.75;
    this._q.setFromAxisAngle(this._up, t * 3);
    for (let i = 0; i < this.coinCap; i++) {
      const c = this.coins[i];
      if (!c.on) continue;
      if (c.z - 3 > pz) { c.on = false; this.coinMesh.setMatrixAt(i, this._zero); continue; }
      if (magnet && !c.pulled) {
        const dx = c.x - player.x, dz = c.z - pz;
        if (dx * dx + dz * dz < R2 && Math.abs(dx) < 5.5) c.pulled = true;      // not across the water, from the tow to the jetty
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
