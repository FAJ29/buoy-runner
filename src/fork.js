// The fork: the jetty splits, and a sign over it says which lane leads where. One way is the jetty, as
// always. The other is a string of loose barges under tow: two lanes, open water between the barges, a
// deck that heaves, loose cargo, and far more coins. Both are in view the whole time and join again.
// Being in the outer lane under the sign takes the tow. Where forks stand and what is on them: forkplan.js.
import * as THREE from 'three';
import { LANES } from './config.js';
import { FORK, dealForks, offsetAt, planTow, towHeight } from './forkplan.js';
import { box, rbox, hull, strut, cyl, cone, merged, vcMaterial } from './geo.js';

const SEG = 4, SEGS = 84, WAY = 24;         // length of one piece of barge, how many there are, pieces in one gangway
const VIEW = 230, SPAWN = 125;              // metres ahead at which a fork is drawn, and its obstacles are placed
const LIFT = 0.035;                         // the gangway lies on top of the jetty's planks

function bargeGeometry() {
  const H = '#a63a2a', p = [];
  p.push(box(5.0, 0.16, SEG, '#56636d', 0, -0.08, 0), box(4.8, 1.1, SEG, H, 0, -0.7, 0));
  for (const s of [-1, 1]) {
    p.push(box(0.16, 0.05, SEG, '#ffc928', s * 2.38, 0.02, 0), box(0.12, 0.3, SEG, '#7d2a1e', s * 2.44, -0.35, 0));
    p.push(cyl(0.11, 0.34, '#2a2e36', s * 2.36, 0.17, 0.9, 8), cyl(0.17, 0.06, '#2a2e36', s * 2.36, 0.34, 0.9, 8));
  }
  p.push(box(0.09, 0.012, SEG * 0.55, '#f4f4ee', 0, 0.006, 0), box(4.6, 0.012, 0.05, '#3f4a53', 0, 0.006, SEG / 2 - 0.03));
  return merged(p);
}
// One end of a barge, at its edge: a striped lip that shows from far away, and old tyres as fenders.
function endGeometry() {
  const p = [box(5.0, 0.05, 0.5, '#ffc928', 0, 0.025, 0.25)];
  for (let x = -2; x <= 2; x += 1) p.push(box(0.45, 0.054, 0.5, '#1d2530', x, 0.026, 0.25));
  for (const x of [-1.7, 0, 1.7]) p.push(cyl(0.34, 0.16, '#1d2530', x, -0.45, -0.02, 12, Math.PI / 2));
  return merged(p);
}
// 1 m wide and 1 m long: it is stretched to size.
function wayGeometry() {
  return merged([box(1, 0.06, 1.02, '#8d99a3', 0, -0.03, 0), box(0.05, 0.05, 1.02, '#ff6a00', -0.475, 0.02, 0), box(0.05, 0.05, 1.02, '#ff6a00', 0.475, 0.02, 0),
    box(0.9, 0.012, 0.08, '#5d6872', 0, 0.006, 0)]);
}
// Three arrowheads on the planks before the fork, in the lane that leads to the tow.
function arrowGeometry() {
  const p = [];
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) p.push(box(0.26, 0.02, 1.1, '#ff8a1f', s * 0.34, 0.03, -i * 2.4, 0, s * 0.72));
  return merged(p);
}
// The tug that pulls it all. Bow toward -Z, deck at y = 0.
function tugGeometry() {
  return merged([
    hull(9, 4, 1.7, '#1f3f63', 0, 0.5, 0, { bow: 0.55 }), hull(9.1, 4.1, 0.3, '#f4f4ee', 0, 0.6, 0, { bow: 0.55 }),
    rbox(2.3, 1.7, 3.0, '#f4f4ee', 0, 1.4, -0.6, 0, 0, 0, 0.25), rbox(2.0, 1.2, 1.7, '#ff6a00', 0, 2.8, -0.9, 0, 0, 0, 0.22), rbox(2.05, 0.5, 1.75, '#1b2a44', 0, 2.95, -0.9, 0, 0, 0, 0.12),
    cyl(0.32, 1.7, '#1d2530', 0, 3.0, 1.1, 12), cyl(0.33, 0.3, '#ffc928', 0, 3.5, 1.1, 12), cyl(0.05, 2, '#2a2e36', 0, 4.2, -0.9, 6), cyl(0.2, 0.7, '#2a2e36', 0, 0.9, 3.2, 10),
  ]);
}
// The sign, drawn once at load. The side of the tow is orange, the jetty's is blue.
function signTexture(side) {
  const c = document.createElement('canvas');
  c.width = 768; c.height = 192;
  const g = c.getContext('2d'), W = 256, x0 = side < 0 ? 0 : 512, x1 = side < 0 ? W : 0;
  g.fillStyle = '#12305a'; g.fillRect(0, 0, 768, 192);
  g.fillStyle = '#ff7a12'; g.fillRect(x0, 0, W, 192);
  g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.strokeRect(4, 4, 760, 184);
  const arrow = (x, y, a) => {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(0, -46); g.lineTo(36, -4); g.lineTo(13, -4); g.lineTo(13, 42); g.lineTo(-13, 42); g.lineTo(-13, -4); g.lineTo(-36, -4); g.closePath(); g.fill();
    g.restore();
  };
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff';
  arrow(x0 + 52, 96, side * 0.7);
  g.font = '800 58px system-ui, -apple-system, sans-serif'; g.fillText('TOW', x0 + 164, 66);
  for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x0 + 118 + i * 46, 134, 19, 0, 7); g.fillStyle = '#ffd23f'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#8a5a00'; g.stroke(); }
  g.fillStyle = '#ffffff';
  arrow(x1 + 90, 96, 0);
  g.font = '800 58px system-ui, -apple-system, sans-serif'; g.fillText('JETTY', x1 + 290, 66);
  g.font = '700 40px system-ui, -apple-system, sans-serif'; g.fillText('safer', x1 + 290, 134);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Fork {
  // hooks: { near(f), take(f), pass(f), end(f) }
  constructor(scene, spawner, hooks) {
    this.spawner = spawner;
    this.hooks = hooks;
    const inst = (geo, n) => {
      const m = new THREE.InstancedMesh(geo, vcMaterial, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.receiveShadow = true;
      return m;
    };
    this.segs = inst(bargeGeometry(), SEGS);
    this.ends = inst(endGeometry(), 24);
    this.ways = inst(wayGeometry(), WAY * 2 + 8);           // both gangways, and the planks between barges
    this.tug = new THREE.Mesh(tugGeometry(), vcMaterial);
    this.rope = new THREE.Mesh(strut([0, 0, 0.5], [0, 0, -0.5], 0.05, '#e8d9b0', 6), vcMaterial);
    const post = merged([-1, 1].flatMap((s) => [cyl(0.13, 6.4, '#f4f4ee', s * 3.95, 3.2, 0, 10), cone(0.2, 0.35, '#ff6a00', s * 3.95, 6.55, 0, 10)]).concat(rbox(8.0, 0.16, 0.16, '#f4f4ee', 0, 6.35, 0, 0, 0, 0, 0.05)));
    const board = new THREE.PlaneGeometry(7.6, 1.9);
    this.signs = {}; this.arrows = {};
    for (const s of [-1, 1]) {
      const root = this.signs[s] = new THREE.Group(), face = new THREE.Mesh(board, new THREE.MeshBasicMaterial({ map: signTexture(s) }));
      face.position.set(0, 5.3, 0.1);
      root.add(new THREE.Mesh(post, vcMaterial), face);
      this.arrows[s] = new THREE.Mesh(arrowGeometry(), vcMaterial);
    }
    this.all = [this.segs, this.ends, this.ways, this.tug, this.rope, this.signs[-1], this.signs[1], this.arrows[-1], this.arrows[1]];
    for (const m of this.all) { m.traverse((o) => { o.frustumCulled = false; }); m.visible = false; scene.add(m); }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this.forks = [];
    this.reset();
  }

  reset() {
    this.k = 0;                 // the fork that comes next, or is running
    this.plan = null;           // its barges, once it is near enough to see
    this.on = false;            // the bot is on the tow
    this.gone = 0;              // items placed so far
    this.said = this.chosen = this.prized = false;
    for (const m of this.all) m.visible = false;
  }

  // For a new run. busy(d): a set piece stands there. on false: a run without forks (the tutorial).
  deal(seed, busy, on = true) {
    this.reset();
    this.forks = on ? dealForks(seed, busy) : [];
  }

  // The fork whose stretch holds distance d, or null.
  at(d, before = 0) {
    for (let i = Math.max(0, this.k - 1); i < this.forks.length && this.forks[i].clear0 - before <= d; i++) if (d < this.forks[i].clear1) return this.forks[i];
    return null;
  }
  // The jetty keeps its obstacles away from the two places where the ways part and join.
  quiet(d) { const f = this.at(d); return !!f && (d < f.a || d > f.b); }
  // -1 or 1: the side of the jetty a tow takes up around distance d. 0: neither.
  side(d, margin = 0) {
    for (let i = Math.max(0, this.k - 1); i < this.forks.length && this.forks[i].from - margin <= d; i++) if (d < this.forks[i].to + margin) return this.forks[i].side;
    return 0;
  }
  // Does the jetty's rail on side s have to be open between distances d0 and d1?
  opens(d0, d1) {
    for (let i = Math.max(0, this.k - 1); i < this.forks.length && this.forks[i].from <= d1; i++) {
      const f = this.forks[i];
      if ((d1 > f.from && d0 < f.a) || (d1 > f.b && d0 < f.to)) return f.side;
    }
    return 0;
  }
  // The side shift of the way the bot is on.
  offset(d) { return this.on ? offsetAt(this.forks[this.k], d) : 0; }
  height(d, t) { return this.plan ? towHeight(this.forks[this.k], this.plan.barges, d, t) : 0; }

  // Before the bot moves, every frame of a run.
  update(d, player, t) {
    const f = this.forks[this.k];
    if (!f) return;
    if (!this.plan) {
      if (d < f.from - VIEW) return;
      this.plan = planTow(f);
      this.gone = 0; this.said = this.chosen = this.prized = false;
      this._layout(f);
    }
    const p = this.plan, S = this.spawner;
    while (this.gone < p.items.length && p.items[this.gone].at < d + SPAWN) {
      const i = p.items[this.gone++];
      if (i.type === 'coin') S._coin(i.x, i.y, -i.at); else S.putTow(i);
    }
    if (!this.prized && p.prize.at < d + SPAWN) { this.prized = true; S.prize(LANES[p.prize.lane] + offsetAt(f, p.prize.at), -p.prize.at, f.seed); }
    if (!this.said && d > f.from - 3.4 * f.v) { this.said = true; this.hooks.near(f); }
    if (!this.chosen && d >= f.from) {
      this.chosen = true;
      this.on = player.lane === f.lane;
      if (this.on) this.hooks.take(f); else this.hooks.pass(f);
    }
    if (this.on) {
      // One lane wide on the way out, two on the barges and on the way back.
      const way = d < f.a;
      player.laneMin = f.side < 0 ? 0 : way ? 2 : 1;
      player.laneMax = f.side > 0 ? 2 : way ? 0 : 1;
      player.off = offsetAt(f, d);
      player.turn = (offsetAt(f, d + 1.5) - player.off) / 1.5;
      player.ground = this.height(d, t) + (d < f.a || d > f.b ? LIFT : 0);
      if (d >= f.to) { this._leave(player); this.hooks.end(f); }
    }
    if (d > f.to + 25) { this.k++; this.plan = null; for (const m of this.all) m.visible = false; }
  }
  _leave(player) {
    this.on = false;
    player.laneMin = 0; player.laneMax = 2; player.off = player.turn = 0; player.ground = 0;
  }

  _set(mesh, i, x, y, d, rx, ry, sx, sz) {
    this._q.setFromEuler(this._e.set(rx, ry, 0));
    mesh.setMatrixAt(i, this._m.compose(this._v.set(x, y, -d), this._q, this._s.set(sx, 1, sz)));
  }
  // The parts that lie still.
  _layout(f) {
    const p = this.plan;
    let n = 0;
    for (const [from, wide] of [[f.from - 1, 0], [f.b, 1]]) {
      const len = (f.ramp + 1) / WAY;
      for (let i = 0; i < WAY; i++) {
        const d = from + (i + 0.5) * len, slope = (offsetAt(f, d + len / 2) - offsetAt(f, d - len / 2)) / len;
        const x = LANES[f.lane] - (wide ? f.side * 1.1 : 0) + offsetAt(f, d);
        this._set(this.ways, n++, x, LIFT, d, 0, -Math.atan(slope), wide ? 4.7 : 2.3, len * Math.hypot(1, slope));
      }
    }
    this.fixed = n;
    this.ways.count = n + p.planks.length;
    this.ways.instanceMatrix.needsUpdate = true;
    const mid = f.side * (FORK.off + 1.1), at = f.b + Math.max(16, 0.62 * f.ramp);
    this.tugAt = at;
    this.tug.position.set(mid + f.side * 1.6, -0.2, -at);
    this.rope.position.set(mid + f.side * 0.8, 0.35, -(f.b + at - 3.2) / 2);
    const dx = f.side * 1.6, dz = at - 3.2 - f.b;
    this.rope.rotation.y = -Math.atan2(dx, dz);
    this.rope.scale.set(1, 1, Math.hypot(dx, dz));
    this.signs[f.side].position.set(0, 0, -f.from);
    this.arrows[f.side].position.set(LANES[f.lane], 0, -(f.from - 0.55 * f.v));
    for (const m of [this.segs, this.ends, this.ways, this.tug, this.rope, this.signs[f.side], this.arrows[f.side]]) m.visible = true;
  }

  // The barges move with the sea, every frame a fork is in view.
  draw(t) {
    const f = this.forks[this.k], p = this.plan;
    if (!f || !p) return;
    const mid = f.side * (FORK.off + 1.1);
    let n = 0, e = 0;
    for (const b of p.barges) {
      const c = Math.max(1, Math.round((b.to - b.from) / SEG)), len = (b.to - b.from) / c;
      for (let i = 0; i < c && n < SEGS; i++) {
        const d = b.from + i * len, y0 = towHeight(f, p.barges, d + 0.01, t), y1 = towHeight(f, p.barges, d + len - 0.01, t);
        const tilt = Math.atan((y1 - y0) / len);
        this._set(this.segs, n++, mid, (y0 + y1) / 2, d + len / 2, tilt, 0, 1, len / SEG);
        if (i === 0) this._set(this.ends, e++, mid, y0, d, tilt, Math.PI, 1, 1);
        if (i === c - 1) this._set(this.ends, e++, mid, y1, d + len, tilt, 0, 1, 1);
      }
    }
    this.segs.count = n; this.ends.count = e;
    n = this.fixed;
    for (const k of p.planks) {
      const y0 = towHeight(f, p.barges, k.from - 0.3, t), y1 = towHeight(f, p.barges, k.to + 0.3, t), len = k.to - k.from + 1.2;
      this._set(this.ways, n++, LANES[k.lane] + f.side * FORK.off, (y0 + y1) / 2 + 0.06, (k.from + k.to) / 2, Math.atan((y1 - y0) / len), 0, 1.7, len);
    }
    this.segs.instanceMatrix.needsUpdate = this.ends.instanceMatrix.needsUpdate = this.ways.instanceMatrix.needsUpdate = true;
    this.tug.position.y = -0.15 + 0.1 * Math.sin(t * 1.4);
    this.tug.rotation.z = 0.04 * Math.sin(t * 1.1);
  }
}
