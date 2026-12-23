// The Keeper: the second real boss, far beyond the kraken. A giant hermit crab that lives in a lighthouse
// climbs onto the walkway ahead of the bot and runs backwards in front of it.
// It plays unlike the others. The drone is outlasted and the kraken is tapped; the Keeper is fought by
// steering: green signal flares stand in one lane at a time, and running into one fires it at the lamp.
// Red stays the colour of danger, as everywhere in the game.
// Its attacks are read from its body, and each asks for one move:
//   ridge  - both claws go up, then smash the deck: a ridge of broken planks over all lanes. Jump.
//   hawser - one claw swings: a mooring line snaps tight across all lanes. Slide.
//   beam   - the lamp marks a lane in red, then burns it. The danger is the lane, not a thing in it: get out.
// Everything is built here, at load. Nothing is created during a run.
import * as THREE from 'three';
import { blob, tube, strut, cyl, rock, dome, rbox, merged, vcMaterial } from './geo.js';
import { LANES } from './config.js';
import { rng } from './meta.js';
import { pieceAt, piece } from './route.js';

export const KEEPER = {
  hits: 4,             // flares needed
  reward: 250, away: 50, perHit: 10,
  rise: 2.0,           // seconds to climb onto the deck
  plan: 1.8,           // seconds from the first sign of an attack to the moment the bot meets it
  place: 1.2,          // ... of which the obstacle already lies on the deck
  warn: 0.95, burn: 0.38, sweep: 0.55,      // beam: red before it burns, burning, step between lanes of a sweep
  beamHalf: 0.95,      // how near the middle of a burning lane the bot's middle may be
};
export const keeperAt = (d, before = 0, after = before) => pieceAt('keeper', d, before, after);

const ATTACKS = ['ridge', 'hawser', 'beam', 'pair', 'sweep'];
const SCALE = 1.7;

// ---------- its two obstacles (built by the spawner's pool) ----------
export function keeperGeometry(type) {
  const p = [];
  if (type === 'ridge') {
    // Deck planks heaved up and snapped, right across the walkway.
    const W = ['#a8743f', '#8d5f33', '#bb8750'];
    for (let i = 0; i < 13; i++) {
      const x = -3.3 + i * 0.55, h = 0.52 + 0.1 * Math.sin(i * 2.7);
      p.push(rbox(0.46, h * 1.25, 0.12, W[i % 3], x, h * 0.42, i % 2 ? 0.12 : -0.1, i % 2 ? -0.42 : 0.38, 0, Math.sin(i * 5.1) * 0.12, 0.04));
    }
    p.push(blob(3.5, 0.16, 0.42, '#5b3a1e', 0, 0.02, 0, 0, 0, 0, 14));
  } else {
    // A mooring line pulled tight at chest height between two leaning bollards, with floats on it.
    const y = 1.55;
    for (const s of [-1, 1]) p.push(strut([s * 3.35, 0, 0], [s * 3.55, 2.0, 0], 0.17, '#2a2e36', 10, 0.13), blob(0.26, 0.13, 0.26, '#2a2e36', s * 3.56, 2.02, 0, 0, 0, 0, 10));
    p.push(tube([[-3.5, y + 0.12, 0], [-1.6, y - 0.03, 0], [0, y - 0.07, 0], [1.6, y - 0.03, 0], [3.5, y + 0.12, 0]], [0.12, 0.12, 0.12, 0.12, 0.12], '#e8d3a0', { radial: 7, steps: 14, side: [0, 0, 1] }));
    for (let i = 0; i < 6; i++) p.push(blob(0.3, 0.36, 0.3, i % 2 ? '#f4f4ee' : '#ff6a00', -2.75 + i * 1.1, y - 0.02, 0, 0, 0, Math.PI / 2, 10));
  }
  return merged(p);
}

// ---------- the crab. It faces +Z, towards the bot ----------
const SHELL = '#d9512c', DARK = '#9c3019', PALE = '#f0b48a';
const LAMP = new THREE.Vector3(0, 11.6, -3.9);      // the lamp, in crab units

function bodyGeometry() {
  const p = [
    blob(2.7, 1.25, 1.9, SHELL, 0, 2.5, 0, 0, 0, 0, 18), blob(2.3, 0.8, 1.5, PALE, 0, 1.9, 0.35, 0, 0, 0, 14),
    blob(0.75, 0.35, 0.4, DARK, 0, 2.1, 1.75, 0, 0, 0, 10),
  ];
  for (let i = 0; i < 7; i++) p.push(blob(0.2, 0.14, 0.2, DARK, -1.8 + i * 0.6, 3.42 - Math.abs(i - 3) * 0.13, 0.75, 0, 0, 0, 6));
  // Eye stalks and feelers.
  for (const s of [-1, 1]) {
    p.push(tube([[s * 0.7, 3.2, 1.0], [s * 0.85, 4.0, 1.5], [s * 0.95, 4.7, 1.6]], [0.2, 0.15, 0.18], SHELL, { radial: 7, steps: 6 }));
    p.push(tube([[s * 0.35, 2.8, 1.7], [s * 1.2, 3.4, 3.0], [s * 2.6, 2.9, 4.0]], [0.09, 0.06, 0.02], DARK, { radial: 5, steps: 8 }));
  }
  // The shell: a lighthouse, broken off its rock and leaning back.
  const W = '#f4f4ee', R = '#d83a2e', D = '#2a2e36', n = 5;
  const at = (u) => [0, 3.2 + u * 7.4, -1.5 - u * 2.1], r = (u) => 1.75 - u * 0.65;
  p.push(rock(2.6, 1.5, 2.2, '#6b737c', 0, 3.0, -1.5, 11, 0.3, 12), rock(1.3, 1.0, 1.2, '#8d99a6', 1.7, 2.7, -1.9, 12, 0.3, 8));
  for (let i = 0; i < n; i++) p.push(strut(at(i / n), at((i + 1) / n), r(i / n), i % 2 ? W : R, 18, r((i + 1) / n)));
  p.push(cyl(1.6, 0.26, D, 0, 10.62, -3.62, 18, -0.27), dome(1.25, 0.95, 1.25, R, 0, 12.35, -4.1, 14), blob(0.16, 0.42, 0.16, D, 0, 13.5, -4.2, 0, 0, 0, 8));
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; p.push(strut([Math.cos(a) * 1.05, 10.7, -3.65 + Math.sin(a) * 1.05], [Math.cos(a) * 1.05, 12.4, -4.1 + Math.sin(a) * 1.05], 0.06, D, 5)); }
  // Weed and barnacles from the sea bed.
  for (let i = 0; i < 5; i++) p.push(blob(0.3, 0.22, 0.3, '#cfd6c4', Math.cos(i * 1.9) * 1.55, 4.0 + i * 0.7, -1.7 - i * 0.2 + Math.sin(i * 1.9) * 1.4, 0, 0, 0, 6));
  for (const s of [-1, 1]) p.push(tube([[s * 1.3, 5.6, -0.9], [s * 1.7, 4.4, -0.5], [s * 1.5, 3.2, 0.1]], [0.14, 0.2, 0.04], '#3f7a4a', { radial: 5, steps: 6 }));
  return merged(p);
}
// One claw, hinged at the shoulder (the origin). s: -1 or 1. k: size.
function clawGeometry(s, k) {
  return merged([
    tube([[0, 0, 0], [s * 1.5, 0.7, 0.7], [s * 2.2, 0.4, 2.2]], [0.5, 0.42, 0.5], DARK, { radial: 8, steps: 8 }),
    blob(0.95 * k, 0.75 * k, 1.3 * k, SHELL, s * 2.3, 0.45, 3.1, 0, 0, 0, 14),
    tube([[s * 2.3 - 0.45 * k, 0.5, 3.8], [s * 2.3 - 0.75 * k, 0.6, 4.9], [s * 2.3 - 0.1 * k, 0.55, 5.9 * (0.9 + k * 0.1)]], [0.5 * k, 0.4 * k, 0.08], SHELL, { radial: 8, steps: 8 }),
    tube([[s * 2.3 + 0.5 * k, 0.5, 3.8], [s * 2.3 + 0.75 * k, 0.6, 4.8], [s * 2.3 + 0.2 * k, 0.55, 5.6]], [0.34 * k, 0.28 * k, 0.06], PALE, { radial: 8, steps: 8 }),
  ]);
}
// Three legs of the six; the two halves step in turn.
function legGeometry(odd) {
  const p = [];
  for (let i = 0; i < 6; i++) {
    if (i % 2 !== odd) continue;
    const s = i < 3 ? -1 : 1, z = -1.1 + (i % 3) * 0.95;
    p.push(tube([[s * 2.0, 2.4, z], [s * 3.9, 3.5, z * 1.3], [s * 5.0, 1.4, z * 1.6], [s * 5.3, -1.6, z * 1.7]], [0.42, 0.36, 0.26, 0.08], i % 2 ? SHELL : DARK, { radial: 7, steps: 10 }));
  }
  return merged(p);
}

export class Keeper {
  // hooks: warn(), windup(type), slam(z), hawser(z), burn(x), scorch(), fire(), hit(n, need), down(reward), away(reward), gone()
  constructor(scene, spawner, sparks, hooks) {
    this.spawner = spawner; this.sparks = sparks; this.hooks = hooks;
    this.root = new THREE.Group();
    this.root.scale.setScalar(SCALE);
    const mesh = (g, m = vcMaterial, parent = this.root) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; parent.add(o); return o; };
    mesh(bodyGeometry());
    this.legs = [mesh(legGeometry(0)), mesh(legGeometry(1))];
    this.claws = [-1, 1].map((s) => { const c = mesh(clawGeometry(s, s < 0 ? 1.35 : 0.95)); c.position.set(s * 1.9, 2.5, 0.9); return c; });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    mesh(merged([blob(0.34, 0.34, 0.34, '#ffffff', -0.95, 4.95, 1.65, 0, 0, 0, 10), blob(0.34, 0.34, 0.34, '#ffffff', 0.95, 4.95, 1.65, 0, 0, 0, 10)]), this.eyeMat);
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    mesh(new THREE.SphereGeometry(0.72, 14, 10).translate(LAMP.x, LAMP.y, LAMP.z), this.lampMat);
    this.root.visible = false;
    scene.add(this.root);

    // Per lane: a strip of light on the deck, and the shaft that falls onto it from the lamp.
    const strip = new THREE.PlaneGeometry(1.9, 1, 1, 18).rotateX(-Math.PI / 2);
    this.lanes = LANES.map(() => {
      const add = { transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };
      const s = new THREE.Mesh(strip, new THREE.MeshBasicMaterial(add));
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
      const b = new THREE.Mesh(g, new THREE.MeshBasicMaterial(add));
      for (const m of [s, b]) { m.frustumCulled = false; m.visible = false; m.renderOrder = 2; scene.add(m); }
      return { strip: s, shaft: b, t: -1, then: -1, on: false, said: false };       // t: seconds until it burns; below -burn it is over
    });

    // Signal flares standing on the deck, and the ones in the air.
    const tubeGeo = merged([cyl(0.2, 1.0, '#1fa35a', 0, 0.62, 0, 12, 0.18), cyl(0.23, 0.14, '#f4f4ee', 0, 0.78, 0.02, 12, 0.18), blob(0.42, 0.1, 0.42, '#2a2e36', 0, 0.06, 0, 0, 0, 0, 12)]);
    const glow = this.flareMat = new THREE.MeshBasicMaterial({ color: 0x30ff70 });
    const halo = merged([new THREE.TorusGeometry(0.85, 0.07, 8, 28).translate(0, 1.0, 0), new THREE.SphereGeometry(0.28, 10, 8).translate(0, 1.3, 0.1), new THREE.CylinderGeometry(0.03, 0.09, 4.2, 8).translate(0, 3.4, 0.1)]);
    this.flares = Array.from({ length: 3 }, () => {
      const r = new THREE.Group();
      r.add(new THREE.Mesh(tubeGeo, vcMaterial), new THREE.Mesh(halo, glow));
      r.visible = false; scene.add(r);
      return { r, on: false, x: 0, z: 0 };
    });
    const shot = new THREE.SphereGeometry(0.3, 10, 8);
    this.shots = Array.from({ length: 2 }, () => { const m = new THREE.Mesh(shot, glow); m.visible = false; m.frustumCulled = false; scene.add(m); return { m, t: -1, x: 0, y: 0, z: 0, puff: 0 }; });

    this.queue = Array.from({ length: 8 }, () => ({ type: '', tta: 0, on: false, up: false, done: false, lane: 0 }));
    this.lamp = new THREE.Vector3();
    this.reset(0);
  }

  reset(seed) {
    this.R = rng((seed ^ 0xc4ab) >>> 0 || 1);
    this.state = 'idle';             // idle | in | fight | out (beaten) | away (you ran out of its stretch)
    this.k = -1; this.t = 0; this.hits = 0; this.need = KEEPER.hits; this.beat = 0; this.last = ''; this.next = 0;
    this.stun = 0; this.dist = 50; this.x = 0; this.pose = 0; this.swing = 0; this.coinZ = 0; this.weave = 0; this.held = false;
    this.doneTo = -1;
    this.root.visible = false;
    this.root.rotation.set(0, 0, 0);
    this._clear();
  }

  get active() { return this.state === 'in' || this.state === 'fight'; }
  // Share of its strength that is left, for the bar.
  get left() { return 1 - this.hits / this.need; }

  _clear() {
    for (const q of this.queue) q.on = false;
    for (const l of this.lanes) { l.on = false; l.strip.visible = l.shaft.visible = false; }
    for (const f of this.flares) { f.on = false; f.r.visible = false; }
    for (const s of this.shots) { s.t = -1; s.m.visible = false; }
  }

  _plan(type, tta) {
    const q = this.queue.find((x) => !x.on);
    if (q) { q.on = true; q.type = type; q.tta = tta; q.up = q.done = false; }
  }

  // Deals the next beat: every third one is a flare, the rest are attacks. Returns the seconds it takes.
  _deal() {
    const R = this.R, angry = this.hits >= 2, gap = Math.max(1.0, 1.32 - 0.06 * (this.lap - 2)) - (angry ? 0.12 : 0);
    if (this.beat++ % 3 === 0) {
      this._plan('flare', KEEPER.plan);
      // Angry, it goes for the lane with the flare: grab it and get out.
      if (angry) { this._plan('trap', KEEPER.plan + 0.62); return gap + 0.45; }
      return gap;
    }
    let a;
    do a = ATTACKS[(R() * (angry ? 5 : 4)) | 0]; while (a === this.last);
    this.last = a;
    this._plan(a, KEEPER.plan);
    return a === 'sweep' ? gap + KEEPER.sweep * 2 : gap;
  }

  // Marks a lane to burn in t seconds. A lane that is still burning takes it as its next one.
  _light(lane, t) {
    const l = this.lanes[lane];
    if (l.on) l.then = t; else { l.on = true; l.t = t; l.then = -1; l.said = false; }
  }

  _act(q, player, speed) {
    const R = this.R, z = player.z - speed * q.tta;
    if (q.type === 'ridge' || q.type === 'hawser') {
      this.spawner.spring(q.type, 1, z);
      if (q.type === 'ridge') this.hooks.slam?.(z); else this.hooks.hawser?.(z);
    } else if (q.type === 'flare') {
      const f = this.flares.find((x) => !x.on), r = R();
      if (!f) return;
      const lane = (player.lane + (player.lane === 1 ? (r < 0.5 ? 1 : 2) : player.lane === 0 ? 1 : 2)) % 3;      // always one lane away
      f.on = true; f.lane = lane; f.x = LANES[lane]; f.z = z;
      f.r.position.set(f.x, 0, z); f.r.visible = true;
      this.flareLane = lane;
    } else if (q.type === 'beam') this._light(player.lane, q.tta);
    else if (q.type === 'trap') this._light(this.flareLane ?? player.lane, q.tta);
    else if (q.type === 'pair') {
      const free = (player.lane + (player.lane === 1 ? (R() < 0.5 ? 1 : 2) : player.lane === 0 ? 1 : 2)) % 3;
      for (let l = 0; l < 3; l++) if (l !== free) this._light(l, q.tta);
    } else if (q.type === 'sweep') {
      const left = R() < 0.5;
      for (let i = 0; i < 3; i++) this._light(left ? i : 2 - i, q.tta + i * KEEPER.sweep);
    }
  }

  _fireFlare(f, player) {
    f.on = false; f.r.visible = false;
    const s = this.shots.find((x) => x.t < 0);
    if (!s) return;
    s.t = 0; s.x = f.x; s.y = 1.2; s.z = player.z; s.puff = 0;
    s.m.visible = true;
    this.hooks.fire?.();
  }

  _struck(player) {
    this.hits++;
    this.stun = 0.8;
    const L = this.lamp;
    this.sparks.burst(L.x, L.y, L.z, 46, '#ff5a3c', { speed: 11, up: 7, size: 0.34, life: 0.9, grav: 10, spread: 1.5 });
    for (const l of this.lanes) if (l.on && l.t > 0) l.on = false;          // the lamp blinks out: beams that only threaten are gone
    if (this.hits < this.need) { this.hooks.hit?.(this.hits, this.need); return; }
    this._clear();
    this.spawner.clearNear(player.z, 130);
    this.state = 'out'; this.t = 0; this.doneTo = this.k;
    this.coinZ = player.z - 26;
    this.hooks.down?.(KEEPER.reward);
  }

  // c: { dt, player, speed, distance, t, playing, safe }. safe: a shield or a boost is on.
  update(c) {
    const { dt, player, speed, distance, t } = c;
    if (this.state === 'idle') {
      const k = c.playing ? keeperAt(distance) : -1;
      if (k < 0 || k <= this.doneTo) return;
      this.k = k; this.lap = piece('keeper', k).lap;
      this.state = 'in'; this.t = 0; this.hits = 0; this.beat = 0; this.last = ''; this.next = KEEPER.rise - 0.6; this.stun = 0;
      this.dist = Math.max(30, speed * KEEPER.place + 4);
      this.root.visible = true;
      this.hooks.warn?.();
    }
    const p = this.root.position, { from, len } = piece('keeper', this.k);
    if (!c.playing) {
      // The bot is down: the crab stops, stands tall and waits. A revive picks the fight up where it was.
      if (!this.held) { this.held = true; this._clear(); }
      this._pose(dt, t, -0.9, 0, 0.2);
      this._colours(t);
      return;
    }
    if (this.held) { this.held = false; this.next = 0.6; this.beat = 0; }
    this.t += dt;
    this.stun = Math.max(0, this.stun - dt);

    // It keeps about as far ahead as its claws reach in time, so what it breaks starts at its feet.
    this.dist += (Math.max(30, speed * KEEPER.place + 5) - this.dist) * Math.min(1, dt * 1.5);
    const end = from + len;
    let pose = -0.3, swing = 0;
    if (this.active) {
      const u = Math.min(1, this.t / KEEPER.rise), e = 1 - (1 - u) ** 3;
      this.x = Math.sin(t * 0.9) * 0.9;
      p.set(this.x, -20 * (1 - e) + Math.abs(Math.sin(t * 9)) * 0.18, player.z - this.dist);
      if (u >= 1) this.state = 'fight';
      if ((this.next -= dt) <= 0) {
        if (distance < end - speed * (KEEPER.plan + 2.2)) this.next += this._deal();
        else this.next = 9;                              // nothing new that would reach past its stretch
      }
      for (const q of this.queue) {
        if (!q.on) continue;
        q.tta -= dt;
        const body = q.type === 'ridge' || q.type === 'hawser';
        if (body && !q.up) { q.up = true; this.hooks.windup?.(q.type); }
        if (body && !q.done) { if (q.type === 'ridge') pose = -1; else swing = 1; }
        const lead = body || q.type === 'flare' ? KEEPER.place : KEEPER.warn;
        if (!q.done && q.tta <= lead) { q.done = true; this._act(q, player, speed); }
        if (q.done && body && q.tta > KEEPER.place - 0.3) { if (q.type === 'ridge') pose = 0.55; else swing = -1; }
        if (q.tta <= 0) q.on = false;
      }
      if (distance >= end) {
        this._clear(); this.state = 'away'; this.t = 0; this.doneTo = this.k;
        this.hooks.away?.(KEEPER.away);
      }
    } else if (this.state === 'out') {
      // The lamp is out: it staggers and tips over the side, shell first.
      const e = Math.min(1, this.t / 1.7);
      p.x += dt * 9 * e; p.y -= dt * 22 * e * e; p.z -= speed * dt * (1 - 0.25 * e);
      this.root.rotation.z -= dt * 1.1 * e; this.root.rotation.x -= dt * 0.25;
      pose = -1;
      if (Math.floor(this.t * 14) !== Math.floor((this.t - dt) * 14)) this.sparks.burst(p.x, p.y + 12, p.z, 4, '#ff8a3a', { speed: 5, up: 4, size: 0.24, life: 0.7, grav: 8, spread: 3 });
      if (this.t > 2.6) this.root.visible = false;
      // Its hoard: coins weave across the lanes to the end of the stretch.
      while (this.coinZ > player.z - 80 && -this.coinZ < end) { this.spawner._coinLine([1, 0, 1, 2][this.weave++ % 4], this.coinZ, 6); this.coinZ -= 16; }
      if (distance >= end && this.t > 2.6) this._gone();
    } else if (this.state === 'away') {
      p.x += dt * 16; p.y -= dt * 9 * Math.min(1, this.t); p.z -= speed * dt;
      if (this.t > 2.2) this._gone();
    }
    this.lamp.copy(LAMP).applyEuler(this.root.rotation).multiplyScalar(SCALE).add(p);
    this._pose(dt, t, this.stun > 0 ? -0.5 : pose, this.stun > 0 ? 0 : swing, this.stun);

    // Flares: run into one to fire it.
    for (const f of this.flares) {
      if (!f.on) continue;
      f.r.rotation.y = t * 2.4;
      if (Math.abs(player.x - f.x) < 1.05 && Math.abs(player.z - f.z) < 1.2) this._fireFlare(f, player);
      else if (f.z > player.z + 4) { f.on = false; f.r.visible = false; }
    }
    for (const s of this.shots) {
      if (s.t < 0) continue;
      s.t += dt / 0.6;
      const u = Math.min(1, s.t), L = this.lamp;
      const x = s.x + (L.x - s.x) * u, y = s.y + (L.y - s.y) * u + Math.sin(u * Math.PI) * 3.5, z = player.z - 1 + (L.z - player.z + 1) * u;
      s.m.position.set(x, y, z);
      if ((s.puff -= dt) <= 0) { s.puff = 0.03; this.sparks.burst(x, y, z, 1, '#7dffa8', { speed: 1, up: 0.5, size: 0.2, life: 0.4, grav: 2, spread: 0.2 }); }
      if (u >= 1) { s.t = -1; s.m.visible = false; if (this.active) this._struck(player); }
    }
    this._beams(c);
    this._colours(t);
  }

  _gone() { this.state = 'idle'; this.root.visible = false; this.root.rotation.set(0, 0, 0); this.hooks.gone?.(); }

  _beams(c) {
    const { dt, player, t } = c, L = this.lamp, near = player.z + 3, far = player.z - this.dist + 3;
    for (let i = 0; i < 3; i++) {
      const l = this.lanes[i];
      if (l.on) {
        l.t -= dt;
        if (l.then > 0) l.then -= dt;
        if (l.t < -KEEPER.burn) { if (l.then > 0) { l.t = l.then; l.then = -1; l.said = false; } else l.on = false; }
      }
      const show = l.on && l.t < KEEPER.warn;
      l.strip.visible = l.shaft.visible = show;
      if (!show) continue;
      const hot = l.t <= 0, x = LANES[i], a = l.strip.material, b = l.shaft.material;
      l.strip.position.set(x, 0.05, (near + far) / 2);
      l.strip.scale.set(hot ? 1.05 : 0.8, 1, near - far);
      const p = l.shaft.geometry.attributes.position;
      p.setXYZ(0, L.x, L.y, L.z); p.setXYZ(1, x - 0.95, 0.06, player.z - 9); p.setXYZ(2, x + 0.95, 0.06, player.z - 9);
      p.needsUpdate = true;
      if (hot) {
        const f = 1 + l.t / KEEPER.burn;                 // 1 when it strikes, 0 when it is over
        a.color.setRGB(1.5, 1.2, 0.6); b.color.setRGB(1.2, 1.0, 0.6);
        a.opacity = 0.2 + 0.4 * f; b.opacity = 0.08 + 0.2 * f;
        if (!l.said) { l.said = true; this.hooks.burn?.(x); }
        if (Math.abs(player.x - x) < KEEPER.beamHalf && f > 0.15 && !c.safe) { this.hooks.scorch?.(); return; }
      } else {
        const u = 1 - l.t / KEEPER.warn, blink = 0.5 + 0.5 * Math.sin(t * (14 + 16 * u));
        a.color.setRGB(1.6, 0.16, 0.1); b.color.setRGB(1.2, 0.25, 0.12);
        a.opacity = 0.3 + 0.35 * blink; b.opacity = 0.05 + 0.08 * u;
      }
    }
  }

  // pose: -1 both claws up ... 0.55 smashed down. swing: 1 the big claw pulls back, -1 it has swept across.
  _pose(dt, t, pose, swing, stun) {
    const fast = pose > 0 || swing < 0 ? 22 : 9, k = Math.min(1, dt * fast);
    this.pose += (pose - this.pose) * k;
    this.swing += (swing - this.swing) * k;
    const [l, r] = this.claws, sway = Math.sin(t * 5) * 0.07;
    l.rotation.set(this.pose * 1.15 + sway, this.swing * -0.75, 0);
    r.rotation.set(this.pose * 1.15 - sway, this.swing * -0.25, 0);
    const run = t * 19;
    for (let i = 0; i < 2; i++) { const s = Math.sin(run + i * Math.PI); this.legs[i].position.set(0, Math.max(0, s) * 0.55, Math.cos(run + i * Math.PI) * 0.45); }
    if (this.active) { this.root.rotation.z = Math.sin(t * 2.1) * 0.04 + (stun > 0 ? Math.sin(t * 26) * 0.16 * stun : 0); this.root.rotation.x = stun > 0 ? -0.2 * stun : 0; }
  }

  _colours(t) {
    let hot = 0, warn = false;
    for (const l of this.lanes) if (l.on) { if (l.t <= 0) hot = 1; else if (l.t < KEEPER.warn) warn = true; }
    const m = this.lampMat.color;
    if (this.state === 'out') m.setRGB(0.12, 0.1, 0.1);
    else if (this.stun > 0) { const f = Math.sin(t * 50) > 0 ? 1.2 : 0.15; m.setRGB(f, f * 0.5, f * 0.3); }
    else if (hot) m.setRGB(4, 3.6, 2.4);
    else if (warn) m.setRGB(3, 0.5, 0.25);
    else m.setRGB(1.7, 1.45, 0.8);
    const angry = this.hits >= 2 && this.state !== 'out';
    this.eyeMat.color.setRGB(angry ? 2.6 : 1.2, angry ? 0.5 : 1.15, angry ? 0.2 : 0.7);
    const g = 2.4 + Math.sin(t * 13) * 0.9;
    this.flareMat.color.setRGB(g * 0.14, g, g * 0.36);
  }
}
