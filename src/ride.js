// Wave ride: on a few stretches of the route a wave rises under the walkway, lifts the bot and
// carries it on a board for about ten seconds. No obstacles there (see quietZone in main.js), only
// coins that weave across the lanes. The lift is real: the bot's ground level goes up with the wave.
import * as THREE from 'three';
import { blob, tube, hull, strut, cyl, merged, vcMaterial } from './geo.js';

// The route repeats every 2200 m: jet ski 430, wave ride 700, cross current 1150, drone 1500, dive 2150.
// Stretches at 700 m, 2900 m, 5100 m ...
export const RIDE = { first: 700, every: 2200, length: 280, ramp: 34, height: 1.8, speed: 1.25, reward: 40 };
// Index of the ride stretch at distance d, or -1. pad widens the stretch at both ends.
export function rideAt(d, pad = 0) {
  const u = d - RIDE.first + pad;
  if (u < 0) return -1;
  const k = Math.floor(u / RIDE.every);
  if (gutAt(RIDE.first + k * RIDE.every) >= 0) return -1;      // inside the kraken there is no wave to ride
  return u - k * RIDE.every < RIDE.length + 2 * pad ? k : -1;
}
// 0..1: how far the wave has risen at distance d. It swells in and sinks away over RIDE.ramp metres.
export function rideLift(d) {
  const u = d - RIDE.first;
  if (u < 0) return 0;
  const x = u % RIDE.every;
  if (x >= RIDE.length || gutAt(d - x) >= 0) return 0;
  const a = Math.min(1, x / RIDE.ramp, (RIDE.length - x) / RIDE.ramp);
  return a * a * (3 - 2 * a);
}

// Cross wind (a current when under the sea): stretches at 1150 m, 3350 m, 5550 m ... where the wind blows across the walkway and
// shoves the bot one lane sideways every few seconds. The side it comes from glows first.
export const CURRENT = { first: 1150, every: 2200, length: 300, warn: 1.0, gap: 2.6, reward: 30 };
export function currentAt(d) {
  const u = d - CURRENT.first;
  if (u < 0) return -1;
  const k = Math.floor(u / CURRENT.every);
  return u - k * CURRENT.every < CURRENT.length ? k : -1;
}

// Jet ski: stretches at 430 m, 2630 m, 4830 m ... The bot rides a jet ski at 1.45 times the speed and
// nothing can stop it: every obstacle it meets is a ramp that throws it into a flip.
export const JET = { first: 430, every: 2200, length: 220, speed: 1.45, ramp: 6, reward: 30 };
export function jetAt(d) {
  const u = d - JET.first;
  if (u < 0) return -1;
  const k = Math.floor(u / JET.every);
  if (gutAt(JET.first + k * JET.every) >= 0) return -1;        // no jet ski inside the kraken
  return u - k * JET.every < JET.length ? k : -1;
}

export class JetSki {
  constructor(scene) {
    const W = '#f4f6f8', O = '#ff6a00', D = '#1d2530', B = '#19b7d6';
    this.mesh = new THREE.Mesh(merged([
      hull(3.0, 1.05, 0.3, W, 0, 0.32, -0.15, { bow: 0.55 }), blob(0.53, 0.06, 1.45, O, 0, 0.06, -0.1, 0, 0, 0, 14),
      blob(0.38, 0.2, 0.62, W, 0, 0.36, -0.95, 0, 0, 0, 12), blob(0.26, 0.14, 0.62, D, 0, 0.44, 0.38, 0, 0, 0, 12),
      strut([0, 0.4, -0.85], [0, 0.82, -0.72], 0.05, D, 6), strut([-0.42, 0.86, -0.72], [0.42, 0.86, -0.72], 0.04, D, 6),
      blob(0.5, 0.04, 0.22, B, 0, 0.34, -0.45, 0, 0, 0, 10),
    ]), vcMaterial);
    this.mesh.castShadow = true;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.roll = 0;
  }

  update(on, player, dt) {
    this.mesh.visible = on;
    if (!on) return;
    const lean = THREE.MathUtils.clamp((player.x - this.mesh.position.x) / Math.max(dt, 1e-3) * 0.06, -0.45, 0.45);
    this.roll += (lean - this.roll) * Math.min(1, dt * 8);
    this.mesh.position.set(player.x, player.y - 0.12, player.z);
    this.mesh.rotation.set(Math.min(0.5, Math.max(-0.5, -player.vy * 0.03)), 0, -this.roll);
  }
}

// The dive: stretches at 2150 m, 4350 m ... A whirlpool pulls the walkway under the sea. Down there the
// kraken guards the way: its arms slam the lanes (the 'tentacle' obstacle) and a tap sends one back.
// Enough arms sent back and it lets go. under(d) is 0..1: how far below the surface the route is.
export const DIVE = { first: 2150, every: 2200, length: 420, ramp: 28, hits: 4, reward: 150, through: 40 };
export function diveAt(d) {
  const u = d - DIVE.first;
  if (u < 0) return -1;
  const k = Math.floor(u / DIVE.every);
  return u - k * DIVE.every < DIVE.length ? k : -1;
}
export function diveUnder(d) {
  const u = d - DIVE.first;
  if (u < 0) return 0;
  const x = u % DIVE.every;
  if (x >= DIVE.length) return 0;
  // From the second dive on the kraken swallows you at the end, so you never come back up here.
  const swallow = Math.floor(u / DIVE.every) >= GUT.from;
  const a = Math.min(1, x / DIVE.ramp, swallow ? 1 : (DIVE.length - x) / DIVE.ramp);
  return a * a * (3 - 2 * a);
}

// Inside the kraken. From the second dive (4350 m) on, the dive ends in its mouth: a flesh tunnel with
// a bone bridge for GUT.length metres, then it spits you out to the surface. It takes the slots of the
// jet ski and the wave ride of that lap (those are not on the route there).
export const GUT = { from: 1, length: 560, ramp: 24, reward: 120, mouth: 70, charge: 170, close: 0.4 };
// The charge: over the last GUT.charge metres of a swallowing dive the head comes down the jetty, eating it,
// and meets you at the gut start. Mouth distance = gutStart + x * GUT.close, x = metres left to the gut.
export function chargeAt(d) {
  const k = diveAt(d);
  if (k < GUT.from) return null;
  const x = gutStart(k) - d;
  return x > 0 && x <= GUT.charge ? { k, x, mouth: gutStart(k) + x * GUT.close } : null;
}
export function gutAt(d) {
  const u = d - DIVE.first - DIVE.length;
  if (u < 0) return -1;
  const k = Math.floor(u / DIVE.every);
  if (k < GUT.from) return -1;
  return u - k * DIVE.every < GUT.length ? k : -1;
}
// Where the k-th gut starts, in metres.
export const gutStart = (k) => DIVE.first + DIVE.length + k * DIVE.every;
// 0..1: how far inside. It closes in fast at the mouth and opens over GUT.ramp metres at the end.
export function gutIn(d) {
  const k = gutAt(d);
  if (k < 0) return 0;
  const x = d - gutStart(k);
  const a = Math.min(1, x / 6, (GUT.length - x) / GUT.ramp);
  return a * a * (3 - 2 * a);
}

// The kraken itself: a dark head with two lit eyes, far ahead in the murk.
export class Kraken {
  constructor(scene) {
    const P = '#5a1d3a', Q = '#74284c', p = [];
    // A huge soft mantle that leans back, and six arms that hang and curl below it.
    p.push(blob(5.0, 4.2, 4.2, P, 0, 6, 0, 0, 0, 0, 18), blob(4.0, 4.6, 3.6, Q, 0, 10.5, 1.0, 0.25, 0, 0, 16), blob(2.6, 3.2, 2.6, P, 0, 14.4, 2.2, 0.35, 0, 0, 12));
    for (let i = 0; i < 6; i++) {
      const x = -5 + i * 2, out = (i - 2.5) * 0.9;
      p.push(tube([[x, 4.5, -1.5], [x + out * 0.4, 2, -2.2], [x + out, -0.5, -2.6], [x + out * 1.5, -2.5, -2.0], [x + out * 1.3, -3.6, -1.0]], [0.95, 0.8, 0.6, 0.4, 0.2], i % 2 ? P : Q, { radial: 8, steps: 12 }));
    }
    this.root = new THREE.Group();
    this.root.add(new THREE.Mesh(merged(p), vcMaterial));
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe14d });
    const eg = new THREE.SphereGeometry(1, 12, 8).scale(0.85, 0.55, 0.3);
    this.eyes = [];
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(eg, this.eyeMat); e.position.set(sx * 2.2, 7, -4.0); this.root.add(e); this.eyes.push(e); }
    this.root.rotation.y = Math.PI;            // the eyes face the bot
    this.root.visible = false;
    scene.add(this.root);
    this.sink = 0;
  }

  // a: 0..1 how far under the route is. down: the kraken has let go and sinks away.
  update(a, down, player, t, dt, mouthZ = null) {
    if (mouthZ !== null) {
      // Charging down the jetty: huge, low, the mouth (the gut's ring of teeth) at mouthZ, eyes above it.
      const S = 2.3;
      this.root.visible = true; this.sink = 0;
      this.root.scale.setScalar(S);
      this.root.position.set(Math.sin(t * 2.2) * 0.5, 0.5 + Math.sin(t * 4.4) * 0.3, mouthZ - 4.5 * S - 8);   // the head looms over the open mouth
      for (const e of this.eyes) e.position.y = 9.6;
      this.eyeMat.color.setHex(0xffe14d);
      return;
    }
    if (this.root.scale.x !== 1) { this.root.scale.setScalar(1); for (const e of this.eyes) e.position.y = 7; }
    const on = a > 0.02;
    this.root.visible = on;
    if (!on) { this.sink = 0; return; }
    this.sink = Math.min(1, Math.max(0, this.sink + (down ? dt * 0.5 : -dt)));
    this.root.position.set(Math.sin(t * 0.5) * 1.5, -9 + 5 * a - this.sink * 16 + Math.sin(t * 0.9) * 0.4, player.z - 62);
    this.eyeMat.color.setHex(down ? 0x7a6a30 : Math.sin(t * 5) > 0.92 ? 0x332a10 : 0xffe14d);      // it blinks
  }
}

// Rival gates: a banner over the walkway at the distance where a leaderboard run ended (the top
// player, the player just above you, your own best). Run under it to pass that player.
// Banners and their label textures are made once at load; a new run only redraws the labels.
export class Rivals {
  constructor(scene, n = 3) {
    this.gates = [];
    const postGeo = merged([cyl(0.11, 5.4, '#f4f4ee', -3.9, 2.7, 0, 10), cyl(0.11, 5.4, '#f4f4ee', 3.9, 2.7, 0, 10), blob(0.17, 0.17, 0.17, '#ff6a00', -3.9, 5.45, 0, 0, 0, 0, 8), blob(0.17, 0.17, 0.17, '#ff6a00', 3.9, 5.45, 0, 0, 0, 0, 8)]);
    const bannerGeo = new THREE.PlaneGeometry(7.6, 0.95);
    for (let i = 0; i < n; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 64;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const root = new THREE.Group();
      const banner = new THREE.Mesh(bannerGeo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      banner.position.y = 5.0;
      root.add(new THREE.Mesh(postGeo, vcMaterial), banner);
      root.visible = false;
      scene.add(root);
      this.gates.push({ root, canvas, tex, dist: 0, on: false, passed: false, name: '', rank: 0, me: false });
    }
  }

  // list: [{ dist, name, rank, me }], at most as many as there are gates.
  set(list) {
    this.gates.forEach((g, i) => {
      const r = list[i];
      g.on = !!r; g.passed = false; g.root.visible = false;
      if (!r) return;
      Object.assign(g, { dist: r.dist, name: r.name, rank: r.rank, me: r.me });
      const c = g.canvas.getContext('2d');
      c.fillStyle = r.me ? '#19b7d6' : r.rank === 1 ? '#ffb020' : '#ff6a00';
      c.fillRect(0, 0, 512, 64);
      c.fillStyle = '#0b1730';
      c.font = '800 34px system-ui, -apple-system, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(r.me ? `YOUR BEST  ${r.dist} m` : `#${r.rank}  ${r.name}  ${r.dist} m`, 256, 34, 496);
      g.tex.needsUpdate = true;
      g.root.position.set(0, 0, -r.dist);
    });
  }

  // Shows the gates near the bot. Returns a gate the bot has just run under, or null.
  update(playerZ) {
    let hit = null;
    for (const g of this.gates) {
      if (!g.on) continue;
      const ahead = playerZ - g.root.position.z;
      g.root.visible = ahead < 240 && ahead > -20;
      if (!g.passed && ahead <= 0) { g.passed = true; hit = g; }
    }
    return hit;
  }
}

export class WaveRide {
  // waveGeo, waveMat: the breaker the scenery already uses, so no new shader is compiled.
  constructor(scene, waveGeo, waveMat) {
    this.wave = new THREE.Mesh(waveGeo, waveMat);
    this.wave.rotation.y = -Math.PI / 2;        // crest across the walkway, lip pointing ahead
    this.wave.frustumCulled = false;
    this.wave.visible = false;
    this.board = new THREE.Mesh(merged([
      blob(0.33, 0.045, 1.3, '#fff3d6', 0, 0, -0.1, 0, 0, 0, 14), blob(0.3, 0.05, 0.12, '#ff6a00', 0, 0.002, -0.55, 0, 0, 0, 10),
      blob(0.3, 0.05, 0.12, '#19b7d6', 0, 0.002, 0.55, 0, 0, 0, 10), blob(0.03, 0.13, 0.2, '#ff6a00', 0, -0.12, 0.85, 0, 0, 0, 8),
    ]), vcMaterial);
    this.board.castShadow = true;
    this.board.visible = false;
    scene.add(this.wave, this.board);
    this.roll = 0;
  }

  // a: 0..1 lift. Keeps the wave under the bot and the board under its feet.
  update(a, player, dt) {
    const on = a > 0.002;
    this.wave.visible = this.board.visible = on;
    if (!on) return;
    const s = RIDE.height / 2.03;               // the wave is 2.03 high where the bot stands
    this.wave.scale.set(1.35, s * a, 1.7);
    this.wave.position.set(0, 0, player.z + 0.4);
    const lean = THREE.MathUtils.clamp((player.x - this.board.position.x) / Math.max(dt, 1e-3) * 0.07, -0.5, 0.5);
    this.roll += (lean - this.roll) * Math.min(1, dt * 8);
    this.board.position.set(player.x, player.y + 0.05, player.z);
    this.board.rotation.set(0, -this.roll * 0.5, -this.roll);
  }
}

// Wind and current you can see: thin streaks that fly across the walkway (cross wind) or drift
// and weave past under the sea (current). One instanced mesh, built at load, never rebuilt.
// Streaks hang still along the route, so the bot runs through them; they only move sideways.
// update(): mode 0 off, 1 wind, 2 current; dir is the way the air or water flows (-1 or 1);
// gust 0..1 is the build-up before a shove: more, longer and faster streaks.
export class Flow {
  constructor(scene, n = 64) {
    const g = new THREE.BufferGeometry();       // a long thin diamond, tips at x = ±0.5
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0, 0.5, 0, 0.5, 0, 0, 0, -0.5, 0], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(g, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler();
    this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color();
    this.wind = new THREE.Color('#ffffff'); this.water = new THREE.Color('#b8f2ff');
    for (let i = 0; i < n; i++) { this.mesh.setMatrixAt(i, this.zero); this.mesh.setColorAt(i, this._c.setRGB(0, 0, 0)); }
    this.s = Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0, v: 0, len: 0, ph: 0, live: false }));
    this.a = 0; this.mode = 1;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  _spawn(s, playerZ, far) {
    const under = this.mode === 2;
    s.x = (Math.random() * 2 - 1) * 16;
    s.y = under ? 0.3 + Math.random() * 6.5 : 0.2 + Math.random() * 2.6;
    s.z = under ? playerZ - (far ? 6 + Math.random() * 46 : 44 + Math.random() * 10) : playerZ - (far ? 1 + Math.random() * 32 : 30 + Math.random() * 8);
    s.v = under ? 3 + Math.random() * 4 : 17 + Math.random() * 13;
    s.len = under ? 0.8 + Math.random() * 1.6 : 1.4 + Math.random() * 3.2;
    s.ph = Math.random() * 6.3; s.live = true;
  }

  reset() { this.a = 0; this.mesh.visible = false; for (const s of this.s) s.live = false; }

  update(dt, mode, dir, gust, playerZ, t) {
    if (mode) this.mode = mode;
    this.a += ((mode ? 1 : 0) - this.a) * Math.min(1, dt * 1.6);
    if (!mode && this.a < 0.01) { if (this.mesh.visible) this.reset(); return; }
    if (!this.mesh.visible) { this.mesh.visible = true; for (const s of this.s) this._spawn(s, playerZ, true); }
    const under = this.mode === 2, col = under ? this.water : this.wind;
    const push = 0.55 + gust * 0.9;
    // Calm stretches show fewer streaks; a gust brings them all.
    const shown = Math.round(this.s.length * (under ? 0.75 : 0.35 + 0.65 * gust));
    for (let i = 0; i < this.s.length; i++) {
      const s = this.s[i];
      if (!s.live || s.z > playerZ + 5) this._spawn(s, playerZ, false);
      s.x += dir * s.v * push * dt;
      if (s.x * dir > 17) s.x -= dir * 34;
      if (i >= shown) { this.mesh.setMatrixAt(i, this.zero); continue; }
      const wob = under ? Math.sin(t * 1.3 + s.ph + s.x * 0.35) : Math.sin(t * 3 + s.ph) * 0.25;
      const y = s.y + wob * (under ? 0.45 : 0.12);
      const edge = Math.min(1, (17 - Math.abs(s.x)) / 4);          // fade in and out at the sides
      const near = Math.min(1, (playerZ + 5 - s.z) / 6, (s.z - playerZ + (under ? 56 : 40)) / 10);
      const k = this.a * edge * near * (under ? 0.32 + 0.3 * gust : 0.3 + 0.6 * gust);
      this.mesh.setColorAt(i, this._c.copy(col).multiplyScalar(Math.max(0, k)));
      this._q.setFromEuler(this._e.set(0, 0, under ? Math.cos(t * 1.3 + s.ph + s.x * 0.35) * 0.25 * dir : 0));
      const len = s.len * (under ? 1 : 0.7 + gust * 0.8);
      this.mesh.setMatrixAt(i, this._m.compose(this._p.set(s.x, y, s.z), this._q, this._s.set(len, under ? 0.07 : 0.06, 1)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

// 0..1 under the sea while inside the kraken: 1 from the mouth on, back to 0 as it spits you out.
export function gutUnder(d) {
  const k = gutAt(d);
  if (k < 0) return 0;
  const a = Math.min(1, (GUT.length - (d - gutStart(k))) / GUT.ramp);
  return a * a * (3 - 2 * a);
}

// The inside of the kraken: a flesh tunnel around the walkway with rib arches and glowing spots, and
// the ring of teeth at the mouth. Built once at load; it follows the bot in 6 m steps, so the pattern
// stays put in the world while you run through it.
const STEP = 6;
export class Gut {
  constructor(scene) {
    const len = 144, rad = 10.5;
    const g = new THREE.CylinderGeometry(rad, rad, len, 22, 24, true).rotateX(Math.PI / 2);
    // Flesh: dark red folds with lighter ridges and veins. Every pattern repeats every STEP metres along z.
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    const A = new THREE.Color('#5a0f22'), B = new THREE.Color('#b8344d'), V = new THREE.Color('#2a0410');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(y, x);
      const fold = 0.5 + 0.5 * Math.sin((z * Math.PI * 2) / STEP + Math.sin(a * 3) * 0.8);
      const vein = Math.abs(Math.sin(a * 7 + Math.sin((z * Math.PI * 2) / (STEP * 2)) * 1.5));
      c.copy(A).lerp(B, fold * 0.8);
      if (vein < 0.12) c.lerp(V, 0.7);
      col.set([c.r, c.g, c.b], i * 3);
      // Lumpy walls: push the surface in and out a little.
      const k = 1 + 0.06 * Math.sin(a * 5 + (z * Math.PI * 2) / STEP) + 0.04 * Math.sin(a * 11);
      p.setXYZ(i, x * k, y * k, z);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    this.tunnel = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.BackSide }));
    this.tunnel.frustumCulled = false;
    this.tunnelLen = len;

    // Ribs: pale arches over the bridge, every 2 steps.
    const rib = tube(Array.from({ length: 9 }, (_, i) => { const a = -0.35 + (i / 8) * (Math.PI + 0.7); return [Math.cos(a) * 9.6, Math.sin(a) * 9.6, 0]; }),
      [0.3, 0.55, 0.6, 0.55, 0.5, 0.55, 0.6, 0.55, 0.3], '#e8d2c0', { radial: 7, steps: 16, side: [0, 0, 1] });
    this.ribs = new THREE.InstancedMesh(rib, vcMaterial, 13);
    this.ribs.frustumCulled = false;
    // Glowing spots on the walls.
    this.spots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.2, 1.9) }), 48);
    this.spots.frustumCulled = false;
    // The mouth: a dark lip with a ring of teeth, standing across the route where the tunnel begins.
    const teeth = [new THREE.TorusGeometry(10.2, 1.4, 10, 36)];
    paintAll(teeth, '#3a0a1c');
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2, r = 9.4, t = new THREE.ConeGeometry(0.55, 2.4 + (i % 3) * 0.6, 8);
      t.translate(0, -1.2, 0).rotateZ(a + Math.PI / 2).translate(Math.cos(a) * r, Math.sin(a) * r, 0);
      teeth.push(paintAll([t], '#f4ecd8')[0]);
    }
    this.mouth = new THREE.Mesh(merged(teeth), vcMaterial);
    this.mouth.frustumCulled = false;
    this.root = new THREE.Group();
    this.root.add(this.tunnel, this.ribs, this.spots);
    this.root.visible = false;
    this.mouth.visible = false;
    scene.add(this.root, this.mouth);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
  }

  // a: 0..1 inside. mouthZ: world z of the next mouth, or null. Walls follow the bot in STEP-metre steps.
  update(a, playerZ, mouthZ, t) {
    this.mouth.visible = mouthZ !== null && Math.abs(mouthZ - playerZ) < 260;
    if (this.mouth.visible) { this.mouth.position.set(0, 1.5, mouthZ); this.mouth.rotation.z = Math.sin(t * 0.7) * 0.05; }
    // Before you are inside: only the throat shows, starting at the mouth that comes down the jetty.
    const pre = a <= 0.01 && this.mouth.visible && mouthZ < playerZ;
    this.root.visible = a > 0.01 || pre;
    if (!this.root.visible) return;
    this.ribs.visible = this.spots.visible = !pre;
    if (pre) { this.tunnel.position.set(0, 2.2, mouthZ - 1 - this.tunnelLen / 2); this.tunnel.scale.set(1, 1, 1); return; }
    const base = Math.floor(playerZ / STEP) * STEP;
    // The tunnel opens wider as it lets you go, so the light at the end grows.
    const open = 1 + (1 - a) * 1.8;
    this.tunnel.position.set(0, 2.2, base + 30 - this.tunnelLen / 2);
    this.tunnel.scale.set(open, open, 1);
    for (let i = 0; i < 13; i++) {
      const z = base + 12 - i * STEP * 2;
      this._v.set(0, 2.2, z); this._q.identity(); this._s.setScalar(open);
      this.ribs.setMatrixAt(i, this._m.compose(this._v, this._q, this._s));
    }
    this.ribs.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 48; i++) {
      const seg = Math.floor(base / STEP) - Math.floor(i / 2), h = Math.sin(seg * 12.9898 + (i % 2) * 78.233) * 43758.5453, f = h - Math.floor(h);
      const ang = -0.2 + f * (Math.PI + 0.4), r = 9.7 * open, pulse = 1 + 0.25 * Math.sin(t * 2.4 + seg);
      this._v.set(Math.cos(ang) * r, 2.2 + Math.sin(ang) * r, seg * STEP + (i % 2) * 3);
      this._s.setScalar(pulse * (0.6 + f * 0.8));
      this.spots.setMatrixAt(i, this._m.compose(this._v, this._q.identity(), this._s));
    }
    this.spots.instanceMatrix.needsUpdate = true;
  }
}
function paintAll(gs, color) {
  const c = new THREE.Color(color);
  for (const g of gs) {
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  return gs;
}
