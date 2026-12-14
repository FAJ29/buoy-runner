// Wave ride: on a few stretches of the route a wave rises under the walkway, lifts the bot and
// carries it on a board for about ten seconds. No obstacles there (see quietZone in main.js), only
// coins that weave across the lanes. The lift is real: the bot's ground level goes up with the wave.
import * as THREE from 'three';
import { box, blob, tube, merged, vcMaterial } from './geo.js';

// The route repeats every 2200 m: jet ski 430, wave ride 700, cross current 1150, drone 1500, dive 2150.
// Stretches at 700 m, 2900 m, 5100 m ...
export const RIDE = { first: 700, every: 2200, length: 280, ramp: 34, height: 1.8, speed: 1.25, reward: 40 };
// Index of the ride stretch at distance d, or -1. pad widens the stretch at both ends.
export function rideAt(d, pad = 0) {
  const u = d - RIDE.first + pad;
  if (u < 0) return -1;
  const k = Math.floor(u / RIDE.every);
  return u - k * RIDE.every < RIDE.length + 2 * pad ? k : -1;
}
// 0..1: how far the wave has risen at distance d. It swells in and sinks away over RIDE.ramp metres.
export function rideLift(d) {
  const u = d - RIDE.first;
  if (u < 0) return 0;
  const x = u % RIDE.every;
  if (x >= RIDE.length) return 0;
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
  return u - k * JET.every < JET.length ? k : -1;
}

export class JetSki {
  constructor(scene) {
    const W = '#f4f6f8', O = '#ff6a00', D = '#1d2530', B = '#19b7d6';
    this.mesh = new THREE.Mesh(merged([
      box(0.95, 0.34, 2.3, W, 0, 0.17, 0), box(0.7, 0.3, 0.7, W, 0, 0.2, -1.4), box(0.4, 0.22, 0.4, O, 0, 0.2, -1.9),
      box(0.99, 0.1, 2.3, O, 0, 0.08, 0), box(0.6, 0.16, 1.0, D, 0, 0.42, 0.35),
      box(0.12, 0.5, 0.12, D, 0, 0.6, -0.75), box(0.9, 0.09, 0.12, D, 0, 0.86, -0.75),
      box(0.99, 0.06, 0.5, B, 0, 0.3, -0.5),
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
  const a = Math.min(1, x / DIVE.ramp, (DIVE.length - x) / DIVE.ramp);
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
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(eg, this.eyeMat); e.position.set(sx * 2.2, 7, -4.0); this.root.add(e); }
    this.root.rotation.y = Math.PI;            // the eyes face the bot
    this.root.visible = false;
    scene.add(this.root);
    this.sink = 0;
  }

  // a: 0..1 how far under the route is. down: the kraken has let go and sinks away.
  update(a, down, player, t, dt) {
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
    const postGeo = merged([box(0.22, 5.4, 0.22, '#f4f4ee', -3.9, 2.7, 0), box(0.22, 5.4, 0.22, '#f4f4ee', 3.9, 2.7, 0)]);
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
      box(0.62, 0.07, 2.1, '#fff3d6', 0, 0, 0), box(0.44, 0.07, 0.5, '#fff3d6', 0, 0, -1.2),
      box(0.62, 0.075, 0.22, '#ff6a00', 0, 0, -0.55), box(0.62, 0.075, 0.22, '#19b7d6', 0, 0, 0.55),
      box(0.06, 0.22, 0.4, '#ff6a00', 0, -0.13, 0.85),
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
