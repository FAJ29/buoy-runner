// A ghost is a recording of a run: how far the bot was at every second, and each lane change, jump and
// slide with the distance it happened at. Keyed by distance, a jump always lands on the obstacle it was
// made for. It is about 3 bytes a second, so a whole run fits in a challenge link.
// Nothing here draws or needs the browser's page: tools/ghost-test.mjs runs it in Node too.
import { PHYS } from './config.js';

const FORMAT = 2, UNIT = 4;                       // distances are kept in quarter metres
const MAX_SECS = 1800, MAX_EVENTS = 8192, MAX_BYTES = 6000;
const LEFT = 0, RIGHT = 1, JUMP = 2, SLIDE = 3, BOOST = 4, LEVEL = 5, GRAV = 6;
// BOOST: a stronger launch. LEVEL: the ground is higher or lower (seabed, container roof). GRAV: gravity of the launch that follows.
export const EVENT = { LEFT, RIGHT, JUMP, SLIDE, BOOST, LEVEL, GRAV };

// ---------- recording (called every frame of a run: it creates no objects) ----------
export class Recorder {
  constructor() {
    this.dist = new Int32Array(MAX_SECS + 1);
    this.evD = new Int32Array(MAX_EVENTS);
    this.evK = new Uint8Array(MAX_EVENTS);
    this.evP = new Int16Array(MAX_EVENTS);
    this.reset();
  }

  reset() {
    this.n = 0; this.ev = 0; this.t = 0; this.d = 0; this.full = false;
    this.lane = 1; this.vy = 0; this.sliding = 0; this.level = 0; this.gravK = 1;
  }

  _add(kind, d, param = 0) {
    if (this.ev >= MAX_EVENTS) { this.full = true; return; }
    this.evD[this.ev] = Math.round(d * UNIT); this.evK[this.ev] = kind; this.evP[this.ev] = param;
    this.ev++;
  }

  // dt: game seconds (slow motion counts as slow). lift: height of the wave under the bot.
  sample(dt, d, player, lift) {
    if (this.full || !(dt > 0)) return;
    const t = this.t + dt;
    while (this.n + 1 <= t) {
      if (this.n >= MAX_SECS) { this.full = true; return; }
      this.dist[this.n] = Math.round((this.d + (d - this.d) * (this.n + 1 - this.t) / dt) * UNIT);
      this.n++;
    }
    this.t = t; this.d = d;
    while (this.lane !== player.lane) { const s = player.lane > this.lane ? 1 : -1; this.lane += s; this._add(s > 0 ? RIGHT : LEFT, d); }
    const level = Math.max(-127, Math.min(127, Math.round((player.ground - lift) * UNIT)));
    if (level !== this.level) { this.level = level; this._add(LEVEL, d, level); }
    if (player.gravK !== this.gravK) { this.gravK = player.gravK; if (this.gravK !== 1) this._add(GRAV, d, Math.round(this.gravK * UNIT)); }
    if (!player.grounded && player.vy > 0 && player.vy > this.vy + 1) {
      if (player.vy > PHYS.jumpV - 2.5 && player.vy <= PHYS.jumpV + 0.1) this._add(JUMP, d);
      else this._add(BOOST, d, Math.min(255, Math.round(player.vy * UNIT)));
    }
    if (player.sliding > this.sliding + 1e-6) this._add(SLIDE, d);
    this.vy = player.grounded ? 0 : player.vy;
    this.sliding = player.sliding;
  }

  // The recording as text for a link or the database, or '' if there is nothing worth racing.
  encode(course, skin) {
    if (this.t < 3 || this.full) return '';
    const out = [FORMAT];
    for (let i = 0; i < 3; i++) out.push(parseInt(course.slice(i * 2, i * 2 + 2), 16));
    out.push(skin & 255);
    put(out, Math.round(this.t * 100)); put(out, Math.round(this.d * UNIT)); put(out, this.ev);
    let last = 0, step = 0;
    for (let i = 0; i < this.n; i++) { const s = this.dist[i] - last; put(out, zig(s - step)); step = s; last = this.dist[i]; }
    last = 0;
    for (let i = 0; i < this.ev; i++) {
      put(out, (this.evD[i] - last) * 8 + this.evK[i]); last = this.evD[i];
      if (this.evK[i] >= BOOST) put(out, zig(this.evP[i]));
    }
    const sum = check(out, out.length);
    out.push(sum >> 8, sum & 255);
    if (out.length > MAX_BYTES) return '';
    let s = '';
    for (const b of out) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
}

const zig = (v) => (v < 0 ? -v * 2 - 1 : v * 2);
const zag = (v) => (v & 1 ? -(v + 1) / 2 : v / 2);
function put(out, v) { while (v > 127) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); }
function check(b, n) { let a = 1, c = 0; for (let i = 0; i < n; i++) { a = (a + b[i]) % 251; c = (c + a) % 251; } return a * 256 + c; }

// ---------- reading ----------
// The text comes from a link or from another player, so every number is checked. Returns null if anything is off.
export function decode(text) {
  if (typeof text !== 'string' || text.length < 12 || text.length > Math.ceil(MAX_BYTES * 4 / 3) + 4 || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  let raw;
  try { raw = atob(text.replace(/-/g, '+').replace(/_/g, '/')); } catch { return null; }
  const b = Uint8Array.from(raw, (c) => c.charCodeAt(0)), end = b.length - 2;
  if (end < 8 || b[0] !== FORMAT || check(b, end) !== b[end] * 256 + b[end + 1]) return null;
  let i = 5, bad = false;
  const get = () => {
    let v = 0, m = 1;
    for (let k = 0; k < 5; k++) { if (i >= end) { bad = true; return 0; } const x = b[i++]; v += (x & 127) * m; if (x < 128) return v; m *= 128; }
    bad = true; return 0;
  };
  const course = [b[1], b[2], b[3]].map((x) => x.toString(16).padStart(2, '0')).join('');
  const secs = get() / 100, total = get() / UNIT, count = get(), n = Math.floor(secs + 1e-9);
  if (bad || secs < 3 || secs > MAX_SECS || count > MAX_EVENTS || total < 1 || total > secs * 130) return null;
  const dist = new Float32Array(n + 1);            // dist[s]: metres after s seconds
  let sum = 0, step = 0;
  for (let s = 1; s <= n; s++) {
    if (bad) return null;
    step += zag(get()); sum += step;
    if (step < 0 || step > 130 * UNIT) return null;
    dist[s] = sum / UNIT;
  }
  const evD = new Float32Array(count), evK = new Uint8Array(count), evP = new Float32Array(count);
  sum = 0;
  for (let e = 0; e < count; e++) {
    const v = get();
    evK[e] = v % 8; sum += Math.floor(v / 8); evD[e] = sum / UNIT;
    if (evK[e] > GRAV) return null;
    if (evK[e] >= BOOST) evP[e] = Math.max(-32, Math.min(64, zag(get()) / UNIT));
  }
  if (bad || i !== end) return null;
  return { course, skin: b[4], secs, total, dist, evD, evK, evP, count };
}

// Metres run after t seconds: a smooth curve through the recorded seconds.
export function distanceAt(tr, t) {
  if (t >= tr.secs) return tr.total;
  if (t <= 0) return 0;
  const D = tr.dist, n = D.length - 1, i = Math.floor(t);
  if (i >= n) return D[n] + (tr.total - D[n]) * (t - n) / Math.max(0.01, tr.secs - n);
  const u = t - i, a = D[i], b = D[i + 1], v = b - a;
  const m0 = i > 0 ? Math.min((b - D[i - 1]) / 2, 2 * v) : v, m1 = i + 2 <= n ? Math.min((D[i + 2] - a) / 2, 2 * v) : v;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * b + (u3 - u2) * m1;
}

// Plays the recorded moves up to distance d on a Player. from: the next event. Returns the new next event.
export function applyEvents(tr, from, d, player) {
  let i = from;
  for (; i < tr.count && tr.evD[i] <= d; i++) {
    const k = tr.evK[i];
    if (k === LEFT) player.move(-1);
    else if (k === RIGHT) player.move(1);
    else if (k === JUMP || k === BOOST) {
      player.grounded = false; player.sliding = 0; player.stretch = 0.16;
      player.vy = k === JUMP ? PHYS.jumpV : tr.evP[i];
      if (k === BOOST) { player.rising = true; player.play('flip'); }      // up through the deck, not onto it
    } else if (k === SLIDE) player.slide();
    else if (k === GRAV) player.gravK = Math.max(0.25, Math.min(4, tr.evP[i]));
    else { if (tr.evP[i] < player.level) { player.grounded = false; player.vy = Math.min(0, player.vy); } player.level = tr.evP[i]; }
  }
  return i;
}
