// Tap mechanics. A tap is a short press that does not move; swipes still steer. Nothing here must be
// tapped to survive: every tap is a bonus.
//  - Zap: glowing orbs fly beside the bot. Tap one for coins; a blue one also knocks the next
//    obstacle out of your lane.
//  - Deflect: tap a crate the rogue drone has dropped to send it back up.
//  - Rope swing: tap just before a hole and the bot swings over it. The later the tap, the better.
// Everything is built here, before the run, so nothing is created during play.
import * as THREE from 'three';
import { bendUniforms } from './bend.js';

const ORBS = 3;
const KINDS = {
  gold: { color: [1.0, 0.72, 0.15], coins: 8, hex: '#ffc928' },
  blue: { color: [0.25, 0.75, 1.0], coins: 4, hex: '#6fd0ff' },
};
export const SWING = { good: 0.6, perfect: 0.26, time: 0.55 };   // seconds before the hole's edge

export class Taps {
  // hooks: zap(orb, kind), deflect(o), swing(o, perfect)
  constructor(scene, camera, sparks, hooks) {
    this.camera = camera;
    this.sparks = sparks;
    this.hooks = hooks;
    this.orbs = [];
    const core = new THREE.IcosahedronGeometry(0.34, 1), ring = new THREE.TorusGeometry(0.58, 0.05, 6, 20);
    for (let i = 0; i < ORBS; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const g = new THREE.Group(), r = new THREE.Mesh(ring, mat);
      g.add(new THREE.Mesh(core, mat), r);
      g.visible = false;
      scene.add(g);
      this.orbs.push({ g, r, mat, on: false, kind: 'gold', t: 0, side: 1, dx: 0, dy: 0, dz: 0, ph: i * 2.1 });
    }
    // The rope: one line from the bot's hand to a hook above the hole.
    this.ropeGeo = new THREE.BufferGeometry();
    this.ropeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.rope = new THREE.Line(this.ropeGeo, new THREE.LineBasicMaterial({ color: 0xf4e7c5 }));
    this.rope.frustumCulled = false;
    this.rope.visible = false;
    this.hook = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: 0xffe08a }));
    this.hook.visible = false;
    scene.add(this.rope, this.hook);
    this.swingT = 0;
    this.next = 9;
    this._v = new THREE.Vector3();
  }

  reset() {
    for (const o of this.orbs) { o.on = false; o.g.visible = false; }
    this.rope.visible = this.hook.visible = false;
    this.swingT = 0;
    this.next = 7 + Math.random() * 5;
  }

  // Sends one orb out now (the tutorial uses this).
  spawn(kind) {
    const o = this.orbs.find((x) => !x.on);
    if (!o) return null;
    Object.assign(o, { on: true, kind: kind || (Math.random() < 0.3 ? 'blue' : 'gold'), t: 0, side: Math.random() < 0.5 ? -1 : 1, dy: 2.6 + Math.random() * 1.0, dz: 5.5 + Math.random() * 3 });
    o.g.visible = true;
    return o;
  }

  // Where a point of the world is drawn on the screen, in CSS pixels. The picture of the world is
  // bent ahead of the bot, so the same bend is applied here.
  screen(x, y, z, out) {
    const ahead = Math.max(0, bendUniforms.uBendOrigin.value - z), b = bendUniforms.uBend.value;
    this._v.set(x + b.x * ahead * ahead, y + b.y * ahead * ahead, z).project(this.camera);
    out.x = (this._v.x * 0.5 + 0.5) * innerWidth;
    out.y = (-this._v.y * 0.5 + 0.5) * innerHeight;
    return this._v.z < 1;
  }

  // c: { dt, t, player, speed, playing, auto }.  auto false: orbs come only when spawn() is called.
  update(c) {
    const { dt, t, player } = c;
    if (c.playing && c.auto && (this.next -= dt) <= 0) { this.spawn(); this.next = 9 + Math.random() * 9; }
    for (const o of this.orbs) {
      if (!o.on) continue;
      o.t += dt;
      const life = 5.5;
      if (o.t > life || !c.playing) { o.on = false; o.g.visible = false; continue; }
      // Glide in from the side, hang beside the bot, glide out ahead.
      const inn = Math.min(1, o.t / 0.7), out = Math.max(0, (o.t - life + 0.8) / 0.8);
      const x = player.off + o.side * (3.3 + (1 - inn) * 9 + Math.sin(t * 1.3 + o.ph) * 0.4);
      o.g.position.set(x, o.dy + Math.sin(t * 2.2 + o.ph) * 0.35 + out * 6, player.z - o.dz - out * 18);
      o.r.rotation.set(t * 2.1 + o.ph, t * 1.4, 0);
      const k = KINDS[o.kind].color, glow = 2.3 + Math.sin(t * 7 + o.ph) * 0.6;
      o.mat.color.setRGB(k[0] * glow, k[1] * glow, k[2] * glow);
      const s = 1.7 + Math.sin(t * 5 + o.ph) * 0.14;
      o.g.scale.setScalar(s);
    }
    if (this.swingT > 0) {
      this.swingT -= dt;
      const p = this.ropeGeo.attributes.position;
      p.setXYZ(0, player.x + 0.3, player.y + 1.25, player.z);
      p.setXYZ(1, this.hook.position.x, this.hook.position.y, this.hook.position.z);
      p.needsUpdate = true;
      if (this.swingT <= 0 || !c.playing) { this.rope.visible = this.hook.visible = false; this.swingT = 0; }
    }
  }

  // A tap at CSS pixel (x, y); x < 0 means "no place" (keyboard): take the nearest thing.
  // c: { player, speed, obstacles, bossActive }.  Returns what the tap did, or null.
  tap(x, y, c) {
    const { player, speed } = c, s = { x: 0, y: 0 }, any = x < 0;
    const near = (wx, wy, wz, r) => this.screen(wx, wy, wz, s) && (any || Math.hypot(s.x - x, s.y - y) < r);
    const reach = Math.max(64, Math.min(innerWidth, innerHeight) * 0.16);
    for (const o of this.orbs) {
      if (!o.on || !near(o.g.position.x, o.g.position.y, o.g.position.z, reach)) continue;
      const p = o.g.position;
      this.sparks.burst(p.x, p.y, p.z, 22, KINDS[o.kind].hex, { speed: 7, up: 4, size: 0.14, life: 0.7, grav: 8 });
      o.on = false; o.g.visible = false;
      this.hooks.zap(o, KINDS[o.kind]);
      return 'zap';
    }
    // A crate from the drone: in the air or on the deck, while it is still a few metres ahead.
    for (const o of c.obstacles) {
      if (!o.on || !o.boss || o.flying || player.z - o.z < 3.5) continue;
      if (!near(o.cx, o.mesh.position.y + 1, o.z, reach * 1.25)) continue;
      this.hooks.deflect(o);
      return 'deflect';
    }
    // Rope swing: a hole in the bot's lane, close ahead.
    if (!player.grounded) return null;
    for (const o of c.obstacles) {
      if (!o.on || !o.live || o.flying || !(o.type === 'gap' || o.type === 'tsunami')) continue;
      if (Math.abs(o.cx - player.x) > o.hit.hw + 0.3) continue;
      const tte = (player.z - (o.z + o.hit.hd)) / Math.max(speed, 1);
      if (tte < -0.02 || tte > SWING.good) continue;
      this.hook.position.set(player.x, 6.2, o.z);
      this.rope.visible = this.hook.visible = true;
      this.swingT = SWING.time;
      this.hooks.swing(o, tte <= SWING.perfect);
      return 'swing';
    }
    return null;
  }
}
