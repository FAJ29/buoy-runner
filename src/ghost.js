// The friend's bot you race: a see-through copy that replays a recorded run (ghosttrace.js).
// It touches nothing: no hitbox, no coins, no effect on the course. One material for the whole body and one
// name sign, both made at load, so nothing is built or compiled during a run.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SKINS } from './config.js';
import { Player } from './player.js';
import { distanceAt, applyEvents } from './ghosttrace.js';
import { offsetAt } from './forkplan.js';

const NO_POWERS = { speed: 0, shield: 0, magnet: 0, double: 0 };
const SHOW_AHEAD = 150, FADE = 30, SHOW_BEHIND = 2.5;       // metres: past SHOW_BEHIND it would stand in front of the camera
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// The whole ghost has one material, so the fixed parts of each limb become one mesh: 9 draw calls, not 30.
// The visor bar blinks and the lamp pulses, so those stay on their own.
function compact(model, mat) {
  const groups = [];
  model.traverse((o) => { if (!o.isMesh) groups.push(o); });
  for (const grp of groups) {
    const parts = grp.children.filter((o) => o.isMesh && o.name !== 'VisorBar' && o.name !== 'BeaconLamp');
    if (!parts.length) continue;
    const geos = parts.map((m) => {
      m.updateMatrix();
      const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(), out = new THREE.BufferGeometry();
      out.setAttribute('position', src.attributes.position);
      out.setAttribute('normal', src.attributes.normal);
      return out.applyMatrix4(m.matrix);
    });
    parts.forEach((m) => grp.remove(m));
    grp.add(new THREE.Mesh(mergeGeometries(geos), mat));
  }
  model.traverse((o) => { if (o.isMesh) o.material = mat; });
}

export class Ghost {
  // model: a fresh copy of the bot. lift(d): height of the wave at distance d. fork: where the jetty forks (fork.js).
  constructor(scene, model, quality, lift, fork) {
    this.lift = lift;
    this.fork = fork;
    this.mat = new THREE.MeshLambertMaterial({ color: '#bfefff', emissive: '#1f9fd0', emissiveIntensity: 0.55, transparent: true, opacity: 0.5 });
    compact(model, this.mat);
    this.bot = new Player(scene, model, quality);
    this.bot.model.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256; this.canvas.height = 64;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.475), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    this.sign.position.y = 2.25;
    this.bot.root.add(this.sign);
    this.trace = null;
    this.name = '';
    this.reset();
  }

  // Loads a recording for the coming runs, or clears it with null.
  set(trace, name) {
    this.trace = trace;
    this.name = name;
    if (trace) {
      this.bot.setSkin(SKINS[trace.skin] || SKINS[0]);
      const c = this.canvas.getContext('2d');
      c.clearRect(0, 0, 256, 64);
      c.fillStyle = 'rgba(11, 23, 48, 0.9)';
      c.beginPath();
      if (c.roundRect) c.roundRect(4, 6, 248, 52, 26); else c.rect(4, 6, 248, 52);
      c.fill();
      c.fillStyle = '#dff6ff';
      c.font = '800 32px system-ui, -apple-system, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(name, 128, 34, 224);
      this.tex.needsUpdate = true;
    }
    this.reset();
  }

  reset() {
    const p = this.bot;
    p.reset();
    p.level = 0;
    this.t = 0; this.d = 0; this.next = 0;
    this.k = 0; this.tow = null;  // the fork that comes next for it, and the tow it is on
    this.down = false;           // it has reached the end of its run
    this.lead = 0;               // who was ahead at the last call: 1 the ghost, -1 you
    this.quiet = 0;              // seconds until the next word about a change of lead
    this.on = false;             // in the race: only on a run that has a recording
    p.root.visible = false;
  }
  start() { this.on = !!this.trace; }

  // It takes the tow where the friend did: its lane at the fork decides, as for the player.
  _way(p, t) {
    const F = this.fork, f = F.forks[this.k];
    if (f && this.d >= f.from) { this.tow = p.lane === f.lane ? f : null; this.k++; }
    if (this.tow && this.d >= this.tow.to) this.tow = null;
    p.off = this.tow ? offsetAt(this.tow, this.d) : 0;
    this.deck = this.tow && this.tow === F.forks[F.k] ? F.height(this.d, t) : 0;
  }

  // dt: game seconds. d: your distance. Returns 'passed' or 'behind' when the lead changes, 'outran' when you pass
  // the place where its run ended, else ''.
  update(dt, d, gameT) {
    const p = this.bot;
    if (!this.on) return '';
    const was = this.d;
    this.t += dt;
    this.d = distanceAt(this.trace, this.t);
    const speed = dt > 0 ? (this.d - was) / dt : 0;
    p.z = -this.d;
    this.next = applyEvents(this.trace, this.next, this.d, p);
    this._way(p, gameT);
    p.ground = this.lift(this.d) + p.level + this.deck;
    let said = '';
    if (this.t >= this.trace.secs) {
      if (!this.down) { this.down = true; p.sliding = 0; }
      p.root.rotation.x = Math.min(1.2, p.root.rotation.x + dt * 5);      // on its back, as when a run ends
      p.update(dt, 0, 'dead', NO_POWERS, gameT);
    } else p.update(dt, speed, 'run', NO_POWERS, gameT);

    const gap = this.d - d;
    this.quiet = Math.max(0, this.quiet - dt);
    const lead = gap > 3 ? 1 : gap < -3 ? -1 : this.lead;
    if (lead !== this.lead) {
      if (lead < 0 && this.down) said = 'outran';
      else if (this.lead && !this.quiet) said = lead < 0 ? 'passed' : 'behind';
      if (said) this.quiet = 5;
      this.lead = lead;
    }
    // Faint while it runs through you, clear once it is a few metres ahead, fading out in the distance.
    p.root.visible = gap > -SHOW_BEHIND && gap < SHOW_AHEAD;
    if (p.root.visible) {
      const k = clamp01((gap + SHOW_BEHIND) / 7) * clamp01((SHOW_AHEAD - gap) / FADE);
      this.mat.opacity = 0.08 + 0.5 * k;
      this.sign.material.opacity = k;
      // The sign keeps a readable size far ahead and stays upright when the bot lies down.
      this.sign.scale.setScalar(1 + clamp01(gap / 80) * 2.2);
      this.sign.position.y = 2.1 + this.sign.scale.y * 0.25;
      this.sign.rotation.x = -p.root.rotation.x;
    }
    return said;
  }
}
