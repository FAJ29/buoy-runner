// Boss chase: a rogue cargo drone flies ahead of the bot for one stretch of the route and drops
// crates, bars and gates onto the lanes. Each drop shows a red marker on the deck first.
// Regular obstacles stop for that stretch (see quietZone in main.js). Outlast it for a reward.
import * as THREE from 'three';
import { rbox, blob, strut, cyl, merged, vcMaterial } from './geo.js';
import { LANES } from './config.js';
import { rng } from './meta.js';

export const BOSS = { first: 1500, every: 2200, length: 620, lead: 1.25, reward: 100 };
// Index of the boss stretch at distance d, or -1. pad widens the stretch at both ends.
export function bossAt(d, pad = 0) {
  const u = d - BOSS.first + pad;
  if (u < 0) return -1;
  const k = Math.floor(u / BOSS.every);
  return u - k * BOSS.every < BOSS.length + 2 * pad ? k : -1;
}
export const bossStart = (k) => BOSS.first + k * BOSS.every;

function droneGeometry() {
  const D = '#2f3640', M = '#59636f', Y = '#ffc928';
  const p = [
    rbox(3.4, 1.1, 2.6, D, 0, 0, 0, 0, 0, 0, 0.45), blob(1.25, 0.4, 0.95, M, 0, 0.62, 0, 0, 0, 0, 14), rbox(3.3, 0.16, 0.4, Y, 0, -0.1, 1.2, 0, 0, 0, 0.07),
    blob(0.8, 0.42, 0.8, M, 0, -0.7, 0, 0, 0, 0, 12),
  ];
  // Landing legs: a bent strut each, with round feet.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(strut([sx * 0.45, -0.7, sz * 0.45], [sx * 0.7, -2.05, sz * 0.7], 0.08, D, 6), blob(0.13, 0.08, 0.13, D, sx * 0.7, -2.1, sz * 0.7, 0, 0, 0, 6));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.push(strut([sx * 1.4, 0.25, sz * 1.0], [sx * 3.5, 0.4, sz * 2.05], 0.13, D, 8, 0.1));
    p.push(cyl(0.26, 0.6, M, sx * 3.5, 0.55, sz * 2.05, 12), blob(0.26, 0.1, 0.26, M, sx * 3.5, 0.85, sz * 2.05, 0, 0, 0, 10));
  }
  return merged(p);
}

export class Boss {
  // hooks: { warn(), drop(), down(reward), gone() }
  constructor(scene, spawner, sparks, hooks) {
    this.spawner = spawner;
    this.sparks = sparks;
    this.hooks = hooks;
    this.root = new THREE.Group();
    const body = new THREE.Mesh(droneGeometry(), vcMaterial);
    body.castShadow = true;
    body.frustumCulled = false;
    this.root.add(body);
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    const eye = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 1.9, 4, 10).rotateZ(Math.PI / 2).scale(1, 1, 0.45), this.eyeMat);
    eye.position.set(0, 0.25, 1.32);
    this.root.add(eye);
    this.rotors = [];
    const rg = new THREE.SphereGeometry(1, 12, 6).scale(1.3, 0.025, 0.12);     // a thin rotor blade
    const rm = new THREE.MeshBasicMaterial({ color: 0x1a1d22, transparent: true, opacity: 0.75 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const r = new THREE.Mesh(rg, rm);
      r.position.set(sx * 3.5, 0.9, sz * 2.05);
      r.frustumCulled = false;
      this.root.add(r);
      this.rotors.push(r);
    }
    this.root.visible = false;
    scene.add(this.root);

    this.markers = [];
    const mg = new THREE.PlaneGeometry(1.9, 2.4).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 2;
      scene.add(m);
      this.markers.push({ m, t: 0 });
    }
    this.reset(0);
  }

  reset(seed) {
    this.R = rng((seed ^ 0xb055) >>> 0 || 1);
    this.k = -1;            // which boss stretch is running
    this.state = 'idle';    // idle | in | fight | out
    this.t = 0;
    this.next = 0;
    this.x = 0;
    this.done = new Set();
    this.root.visible = false;
    for (const mk of this.markers) { mk.m.visible = false; mk.t = 0; }
    this.progress = 0;
  }

  get active() { return this.state === 'in' || this.state === 'fight'; }

  _mark(lane, z) {
    const mk = this.markers.find((x) => x.t <= 0);
    if (!mk) return;
    mk.t = 0.95;
    mk.m.position.set(LANES[lane], 0.03, z);
    mk.m.visible = true;
  }

  _attack(player, speed) {
    const R = this.R, z = player.z - speed * BOSS.lead;
    const drop = (type, lane) => { const o = this.spawner.drop(type, lane, z); if (o && type === 'block') this._mark(lane, z); };
    const r = R();
    const others = [0, 1, 2].filter((l) => l !== player.lane);
    if (r < 0.3) drop('block', player.lane);                                  // aimed at the bot
    else if (r < 0.55) { drop('block', player.lane); drop('block', others[R() < 0.5 ? 0 : 1]); }
    else if (r < 0.75) for (const l of [0, 1, 2]) { drop('barrier', l); this._mark(l, z); }      // jump
    else if (r < 0.9) for (const l of [0, 1, 2]) { drop('gate', l); this._mark(l, z); }          // slide
    else { drop('block', others[0]); drop('block', others[1]); }
    this.hooks.drop?.();
  }

  // c: { dt, rawDt, player, speed, distance, t, playing }
  update(c) {
    const { dt, player, speed, distance, t } = c;
    for (const mk of this.markers) {
      if (mk.t <= 0) continue;
      mk.t -= dt;
      mk.m.material.opacity = mk.t > 0 ? 0.25 + 0.3 * (0.5 + 0.5 * Math.sin(t * 22)) : 0;
      if (mk.t <= 0) mk.m.visible = false;
    }
    const k = c.playing ? bossAt(distance) : -1;
    if (this.state === 'idle') {
      if (k >= 0 && !this.done.has(k)) {
        this.k = k; this.state = 'in'; this.t = 0; this.next = 2.2;
        this.root.visible = true;
        this.hooks.warn?.();
      } else return;
    }
    this.t += dt;
    const from = bossStart(this.k);
    this.progress = Math.min(1, Math.max(0, (distance - from) / BOSS.length));
    if (this.active && !c.playing) { this.state = 'idle'; this.root.visible = false; this.hooks.gone?.(); return; }
    if (this.active && k !== this.k) {                      // made it to the end of the stretch
      this.state = 'out'; this.t = 0;
      this.done.add(this.k);
      this.sparks.burst(this.root.position.x, this.root.position.y, this.root.position.z, 60, '#ffb02e', { speed: 9, up: 6, size: 0.16, life: 1.0, grav: 9, spread: 2 });
      this.hooks.down?.(BOSS.reward);
    }
    const p = this.root.position;
    if (this.state === 'in') {
      const u = Math.min(1, this.t / 2);
      const e = 1 - (1 - u) ** 3;
      p.set(this.x, 22 - 15.5 * e, player.z - 70 + 46 * e);
      if (u >= 1) this.state = 'fight';
    } else if (this.state === 'fight') {
      this.x += (LANES[player.lane] * 0.8 - this.x) * Math.min(1, dt * 2.2);
      p.set(this.x + Math.sin(t * 1.7) * 0.5, 6.5 + Math.sin(t * 2.3) * 0.35, player.z - 24);
      this.root.rotation.z = Math.sin(t * 1.7) * 0.08;
      this.root.rotation.x = 0.12;
      if ((this.next -= dt) <= 0) {
        this.next = Math.max(0.95, 1.5 - 0.12 * this.k) + this.R() * 0.3;
        if (distance < from + BOSS.length - speed * (BOSS.lead + 0.4)) this._attack(player, speed);   // nothing lands past the end
      }
    } else if (this.state === 'out') {                      // spins away, smoking
      p.x += dt * 9; p.y += dt * (4 - this.t * 9); p.z -= speed * dt * 0.7;
      this.root.rotation.z += dt * 5; this.root.rotation.x += dt * 2;
      if (Math.floor(this.t * 20) !== Math.floor((this.t - dt) * 20)) this.sparks.burst(p.x, p.y, p.z, 3, '#ff6a00', { speed: 2, up: 1, size: 0.14, life: 0.5, grav: 3 });
      if (this.t > 2.2) { this.state = 'idle'; this.root.visible = false; this.root.rotation.set(0, 0, 0); this.hooks.gone?.(); }
    }
    for (const r of this.rotors) r.rotation.y = t * 38;
    this.eyeMat.color.setRGB(1, 0.16, 0.1).multiplyScalar(this.state === 'out' ? 0.2 : 2.2 + Math.sin(t * 9) * 0.8);
  }
}
