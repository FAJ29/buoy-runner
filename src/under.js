// Go under. A glowing hole in the deck is also a door: slide into it and the bot drops to the seabed,
// runs between the piles on one breath, and at the next opening a swipe up lets go: a buoy floats, so it
// shoots out of the water and lands on a row of container roofs. Missing that swipe costs only the roofs:
// the bot still floats up through the opening.
//
// The trip does not touch the course: a hole at one distance always leads to the same tunnel and the same roofs.
import * as THREE from 'three';
import { LANES, HIT, PHYS } from './config.js';
import { rng } from './meta.js';
import { box, longBox, cyl, cone, blob, tube, merged, vcMaterial } from './geo.js';

// Times are in seconds at the course's speed where the hole is, so a trip lasts the same at any speed.
export const UNDER = {
  floor: -5,                    // seabed level; the deck is 0
  time: 4.2,                    // from the hole to the next opening: one breath
  rows: [1.1, 2.0, 2.9],        // when the rows of piles come
  arm: 0.95,                    // a swipe up counts from this long before the opening
  peak: 5.5, pop: 1.6,          // how high it shoots out: with the swipe, and without
  coinStep: 0.12,               // time between two coins (at least 2.2 m)
};
const ROOF = HIT.stack.y1 + 0.05, BOX = 2 * HIT.stack.hd;
const RISE = Math.sqrt(2 * PHYS.gravity * (UNDER.peak - UNDER.floor));
const FLIGHT = RISE / PHYS.gravity + Math.sqrt(2 * (UNDER.peak - ROOF) / PHYS.gravity);      // from the launch to the roofs
const LEAD = 0.19;              // the launch starts this long before the opening, to pass the deck in its middle
const LATE = 0.12;              // no swipe by this long after it: it floats up by itself

// The roofs, in metres after the launch, at speed v: three lanes to land on, then one side lane, then the middle again.
// Whoever stays on a roof that ends drops to the deck, in a lane that has a way on.
export function roofPlan(v) {
  const land = FLIGHT * v, pad = land - 0.35 * v, n = Math.ceil(1.1 * v / BOX), m = Math.max(1, Math.round(1.3 * v / BOX));
  const side = pad + n * BOX, mid = side + m * BOX - 0.45 * v;
  return { land, pad, n, side, m, mid, end: mid + m * BOX };
}
const OUT = 0.8;                // clear deck after the last roof
// Metres from the hole to where the normal course goes on.
export const tripLength = (v) => (UNDER.time - LEAD + OUT) * v + roofPlan(v).end;

function seabedGeometry() {
  const P = 24, R = rng(77), p = [];
  for (let i = -1; i < 6; i++) {
    const z0 = -i * P;
    p.push(longBox(90, 0.2, P, '#c9b27c', 0, -0.1, z0 - P / 2, 6));
    for (const x of [-1.1, 1.1]) p.push(longBox(0.09, 0.03, P, '#f4ecd0', x, 0.01, z0 - P / 2, 6));
    for (const s of [-1, 1]) {
      for (let z = 3; z < P; z += 6) {
        // The jetty's own piles stand outside the lanes, with weed at the foot.
        p.push(cyl(0.24, 5, '#6b5138', s * 3.75, 2.4, z0 - z, 8), cyl(0.27, 1.1, '#4f7d4a', s * 3.75, 0.55, z0 - z, 8));
      }
      for (let k = 0; k < 3; k++) {
        const x = s * (5.5 + R() * 8), z = z0 - R() * P, h = 1.4 + R() * 1.8;
        p.push(blob(0.7 + R(), 0.4 + R() * 0.5, 0.7 + R(), '#7d8a86', x, 0.1, z, 0, R() * 3, 0, 8));
        p.push(tube([[x + 0.9, 0, z], [x + 1.1, h * 0.5, z + 0.2], [x + 0.8, h, z]], [0.12, 0.1, 0.03], '#3f8f5a', { radial: 4, steps: 5 }));
      }
    }
  }
  return merged(p);
}

// From above: a hole over all three lanes. From below: daylight.
function hatchGeometry() {
  const p = [box(6.8, 0.03, 4, '#0b2c40', 0, 0.02, 0), box(6.8, 0.02, 3.2, '#1a5f80', 0, 0.03, 0)];
  for (const s of [-1, 1]) p.push(box(6.8, 0.05, 0.1, '#ffc400', 0, 0.04, s * 2.05));
  return merged(p);
}
function shaftGeometry() {
  const p = [box(6.6, 0.04, 4, '#ffffff', 0, -0.4, 0)];
  const g = new THREE.CylinderGeometry(1, 1.25, 4.5, 4, 1, true).rotateY(Math.PI / 4).scale(4.6, 1, 2.8).translate(0, -2.7, 0);
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = g.attributes.position.getY(i) > -2.7 ? 0.42 : 0.04; col.set([k * 0.7, k, k], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  p.push(g);
  // Three arrows that point up, one per lane, in front of the light.
  for (const x of LANES) p.push(cone(0.42, 0.7, '#ffe14d', x, -2.6, 2.4, 4), cyl(0.13, 0.7, '#ffe14d', x, -3.2, 2.4, 6));
  return merged(p);
}

export class Under {
  constructor(scene, spawner) {
    this.spawner = spawner;
    this.seabed = new THREE.Mesh(seabedGeometry(), vcMaterial);
    this.seabed.receiveShadow = true;
    this.hatch = new THREE.Mesh(hatchGeometry(), vcMaterial);
    this.shaft = new THREE.Mesh(shaftGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    for (const m of [this.seabed, this.hatch, this.shaft]) { m.frustumCulled = false; m.visible = false; scene.add(m); }
    this.stacks = [];
    this.arm = UNDER.arm;       // main.js adds the air tank upgrade
    this.reset();
  }

  reset() {
    this.state = '';            // '' on the course, 'under', 'roof' (launched), 'pop' (floated up)
    this.a = 0;                 // 0..1: how far the picture is under water
    this.armed = false;
    this.landed = true;
    this.stacks.length = 0;
    this.at = this.v = this.t = 0;
    this.spawner.cut = null;
    this.seabed.visible = this.hatch.visible = this.shaft.visible = false;
  }

  // The bot slid into the hole o. v: the course's speed there. easy: the tutorial's trip, with one row of piles.
  enter(o, player, v, seed, easy = false) {
    const d = -o.z, S = this.spawner;
    const R = this.R = rng(((seed ^ 0x3b1d) + Math.round(d * 8) * 31 + o.lane * 7919) >>> 0 || 1);
    Object.assign(this, { state: 'under', armed: false, landed: false, v, t: 0, from: d, at: d + UNDER.time * v });
    this.launchAt = this.at - LEAD * v;
    this.end = d + tripLength(v);
    S.cutOut(d + 1.2, this.end);
    player.lane = o.lane;
    player.ground = UNDER.floor;
    player.grounded = false;
    player.sliding = 0;
    // Each row stands in the lane the bot is in; the coins show the free one beside it. Now and then
    // that one has a log to jump as well.
    let lane = o.lane, x = d + 0.55 * v;
    const rows = easy ? [1.7] : UNDER.rows;
    rows.forEach((at, i) => {
      const next = lane === 1 ? (R() < 0.5 ? 0 : 2) : 1, third = 3 - lane - next, z = d + at * v;
      S.put('pile', lane, -z, UNDER.floor);
      if (R() < 0.75 && !easy) S.put(R() < 0.5 ? 'pile' : 'log', third, -z, UNDER.floor);
      const jump = i > 0 && R() < 0.45;
      if (jump) S.put('log', next, -z, UNDER.floor);
      const to = i + 1 < rows.length ? z + 0.3 * v : this.at - 0.5 * v;
      this._coins(next, x, to, (c) => UNDER.floor + 0.9 + (jump ? Math.max(0, 1 - ((c - z) / (0.3 * v)) ** 2) : 0));
      x = to + 0.25 * v;
      lane = next;
    });
    this.hatch.position.z = this.shaft.position.z = -this.at;
  }

  _coins(lane, from, to, y) {
    const step = Math.max(2.2, UNDER.coinStep * this.v);
    for (let c = from; c < to; c += step) this.spawner._coin(LANES[lane], typeof y === 'number' ? y : y(c), -c, true);
  }

  // A swipe up. True: it is the one that lets go at the opening. False: too early, a normal jump.
  up(d) {
    if (this.state !== 'under' || d < this.at - this.arm * this.v) return false;
    this.armed = true;
    return true;
  }
  get window() { return this.state === 'under' && !this.armed; }
  get air() { return this.state === 'under' ? Math.max(0, Math.min(1, (this.at - this.d) / (this.at - this.from))) : 0; }
  // In the air after the launch: a swipe down must not drop it in front of the roofs.
  get flying() { return this.state === 'roof' && !this.landed; }

  _launch(d, player, speed, high) {
    // With a Speed boost the same curve is flown faster, so it always lands on the roofs.
    const k = speed / this.v, h = (high ? UNDER.peak : UNDER.pop) - player.y;
    player.vy = Math.sqrt(2 * PHYS.gravity * h) * k;
    player.gravK = k * k;
    player.rising = true;
    player.grounded = false;
    player.ground = 0;
    player.sliding = 0;
    this.state = high ? 'roof' : 'pop';
    this.landed = false;
    if (!high) { this.end = this.at + 1.6 * this.v; this.spawner.cut.to = this.end; return; }
    const S = this.spawner, v = this.v, r = roofPlan(v), e = this.R() < 0.5 ? 0 : 2;
    const row = (lane, from, n) => { for (let i = 0; i < n; i++) this.stacks.push(S.put('stack', lane, -(d + from + (i + 0.5) * BOX), 0)); };
    for (let l = 0; l < 3; l++) row(l, r.pad, r.n);
    row(e, r.side, r.m);
    row(1, r.mid, r.m);
    // Coins: up through the opening, then along the roofs.
    for (let t = 0.34; t < FLIGHT - 0.1; t += 0.11) S._coin(LANES[player.lane], UNDER.floor + RISE * t - PHYS.gravity * t * t / 2 + 0.8, -(d + t * v), true);
    const y = ROOF + 0.9;
    this._coins(1, d + r.land + 0.1 * v, d + r.side - 0.4 * v, y);
    this._coins(e, d + r.side - 0.15 * v, d + r.mid + 0.05 * v, y);
    this._coins(1, d + r.mid + 0.3 * v, d + r.end - 0.1 * v, y);
  }

  // Height of what is under the bot: a roof if it is above one, else the deck.
  _support(player) {
    if (player.y > ROOF - 0.35) for (const o of this.stacks) {
      if (o.on && !o.flying && o.type === 'stack' && Math.abs(o.z - player.z) < o.hit.hd + PHYS.halfD && Math.abs(o.cx - player.x) < o.hit.hw + 0.28) return ROOF;
    }
    return 0;
  }

  // Before the bot moves, every frame of a run. Returns 'roof' or 'pop' on the frame it leaves the water.
  update(d, player, speed, dt) {
    this.d = d;
    if (!this.state) return '';
    this.t += dt;
    let did = '';
    if (this.state === 'under') {
      player.ground = UNDER.floor;
      if (this.armed && d >= this.launchAt) { this._launch(d, player, speed, true); did = 'roof'; }
      else if (d >= this.at + LATE * this.v) { this._launch(d, player, speed, false); did = 'pop'; }
    } else {
      player.ground = this._support(player);
      // Off the end of a roof it falls; it does not snap down.
      if (player.grounded) {
        this.landed = true;
        if (player.y > player.ground + 0.3) { player.grounded = false; player.vy = 0; }
        else if (player.ground === 0 && d > this.end - OUT * this.v) { this.state = ''; this.stacks.length = 0; }
      }
    }
    return did;
  }

  // The picture, every frame.
  draw(player, dt) {
    const wet = this.state === 'under';
    this.a += ((wet ? 1 : 0) - this.a) * Math.min(1, dt * 11);
    if (this.a < 0.004) this.a = 0;
    this.seabed.visible = this.a > 0;
    this.seabed.position.set(0, UNDER.floor, Math.ceil(player.z / 24) * 24);
    const near = !!this.state && player.z > -this.at - 14;
    this.hatch.visible = near;
    this.shaft.visible = near && this.a > 0.05;
  }
}
