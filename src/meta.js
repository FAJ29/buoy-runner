// Progress that lasts between runs: coin bank, shop, missions, Daily Run,
// first-run hints and the save backup code. Everything lives in localStorage.
import { BOTS } from './bots.js';

const P = 'buoyRunner.';
export const KEYS = {
  bank: P + 'bank', owned: P + 'owned', equip: P + 'equip', missions: P + 'missions',
  upgrades: P + 'upgrades',
  hints: P + 'hints', daily: P + 'daily', stats: P + 'stats', trophies: P + 'trophies',
};

const read = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

// ---------- seeded random numbers (same seed, same course) ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const randomSeed = () => (Math.random() * 2 ** 31) >>> 0 || 1;
export function hashSeed(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0 || 1;
}

// ---------- coin bank ----------
export const bank = {
  get: () => Math.max(0, Math.floor(Number(read(KEYS.bank, 0)) || 0)),
  add(n) { const v = this.get() + Math.max(0, Math.floor(n)); write(KEYS.bank, v); return v; },
  spend(n) { const v = this.get(); if (v < n) return false; write(KEYS.bank, v - n); return true; },
};

// ---------- shop ----------
// Cosmetics only. The first colours and trails are one or two runs away; gold and rainbow are for showing off.
export const SHOP = {
  beacon: [
    { id: 'red', name: 'Red', price: 0, color: '#ff2a1a' },
    { id: 'green', name: 'Green', price: 500, color: '#2bff6a' },
    { id: 'cyan', name: 'Cyan', price: 800, color: '#1ee8ff' },
    { id: 'purple', name: 'Purple', price: 1200, color: '#b04bff' },
    { id: 'gold', name: 'Gold', price: 5000, color: '#ffd21a' },
  ],
  trail: [
    { id: 'none', name: 'None', price: 0, colors: [] },
    { id: 'bubbles', name: 'Bubbles', price: 1200, colors: ['#e8fbff', '#9fe3ff'] },
    { id: 'sparks', name: 'Sparks', price: 2000, colors: ['#ffb02e', '#ff6a00'] },
    { id: 'mint', name: 'Mint', price: 2000, colors: ['#7dffc8', '#2bd99a'] },
    { id: 'rainbow', name: 'Rainbow', price: 12000, colors: ['#ff3b3b', '#ffa12b', '#ffe14d', '#3bdc6a', '#3ba7ff', '#9a5cff'] },
  ],
};
// Bots: Engineer is free, the rest are unlocked with banked coins (prices in bots.js).
export const SKIN_PRICE = Object.fromEntries(Object.entries(BOTS).map(([name, b]) => [name, b.price]));
export const skins = {
  owned: (name) => (SKIN_PRICE[name] || 0) === 0 || shop.owned().has('skin:' + name),
  buy(name) {
    if (this.owned(name)) return true;
    if (!bank.spend(SKIN_PRICE[name])) return false;
    const o = shop.owned(); o.add('skin:' + name); write(KEYS.owned, [...o]);
    return true;
  },
};

// Upgrades. Power-ups have five levels: each adds 15% to how long the power-up lasts, and the magnet also
// reaches further. The jet ski has three: each lets its hull take one more container in a ride.
// The air tank (go under) has three too: each gives 0.15 s more to swipe for the roofs, and coins for the air left.
// The first two levels are cheap; the last ones are the long goal. Upgrades count on the leaderboard:
// everyone earns them by running, and none of them forgives a crash.
export const UPGRADE_KEYS = ['speed', 'shield', 'magnet', 'double'];
const POWER_PRICES = [600, 1500, 4000, 9000, 18000];
export const UPGRADES = { speed: POWER_PRICES, shield: POWER_PRICES, magnet: POWER_PRICES, double: POWER_PRICES, jet: [3000, 8000, 16000], air: [2500, 6000, 12000] };
export const upgrades = {
  all() { const u = read(KEYS.upgrades, {}); return u && typeof u === 'object' ? u : {}; },
  level(k) { return Math.max(0, Math.min(UPGRADES[k].length, Math.floor(Number(this.all()[k]) || 0))); },
  price(k) { return UPGRADES[k][this.level(k)] ?? null; },
  durMult(k) { return 1 + 0.15 * this.level(k); },
  jetHull() { return this.level('jet'); },
  airTime() { return 0.15 * this.level('air'); },
  magnetBonus() { return 0.8 * this.level('magnet'); },
  // Returns 'bought' | 'poor' | 'max'.
  buy(k) {
    const price = this.price(k);
    if (price === null) return 'max';
    if (!bank.spend(price)) return 'poor';
    const u = this.all(); u[k] = this.level(k) + 1; write(KEYS.upgrades, u);
    return 'bought';
  },
};

export const SHOP_LABEL = { beacon: 'Beacon colour', trail: 'Trail' };

export const shop = {
  owned() { const o = read(KEYS.owned, []); return new Set(Array.isArray(o) ? o : []); },
  isOwned(cat, item) { return item.price === 0 || this.owned().has(cat + ':' + item.id); },
  equipped() {
    const e = read(KEYS.equip, {}) || {};
    const out = {};
    for (const cat of Object.keys(SHOP)) {
      const item = SHOP[cat].find((i) => i.id === e[cat]);
      out[cat] = item && this.isOwned(cat, item) ? item : SHOP[cat][0];
    }
    return out;
  },
  equip(cat, item) {
    const e = read(KEYS.equip, {}) || {};
    e[cat] = item.id;
    write(KEYS.equip, e);
  },
  // Returns 'equipped' | 'bought' | 'poor'.
  choose(cat, item, mayBuy = true) {
    if (!this.isOwned(cat, item)) {
      if (!mayBuy) return bank.get() >= item.price ? 'ask' : 'poor';
      if (!bank.spend(item.price)) return 'poor';
      const o = this.owned(); o.add(cat + ':' + item.id); write(KEYS.owned, [...o]);
      this.equip(cat, item);
      return 'bought';
    }
    this.equip(cat, item);
    return 'equipped';
  },
};

// ---------- missions ----------
// scope 'run': must be done within one run. scope 'total': adds up over runs.
const MISSION_TYPES = [
  { key: 'coins', scope: 'run', text: (n) => `Grab ${n} coins in one run`, base: 60, step: 30 },
  { key: 'dist', scope: 'run', text: (n) => `Run ${n} m in one run`, base: 500, step: 250 },
  { key: 'near', scope: 'run', text: (n) => `Get ${n} close calls in one run`, base: 3, step: 2 },
  { key: 'powers', scope: 'run', text: (n) => `Pick up ${n} power-ups in one run`, base: 2, step: 1 },
  { key: 'jumps', scope: 'run', text: (n) => `Jump ${n} times in one run`, base: 15, step: 8 },
  { key: 'slides', scope: 'run', text: (n) => `Slide ${n} times in one run`, base: 10, step: 6 },
  { key: 'smashes', scope: 'run', text: (n) => `Smash ${n} obstacles in one run`, base: 3, step: 2 },
  { key: 'coins', scope: 'total', text: (n) => `Collect ${n} coins in total`, base: 300, step: 200 },
  { key: 'dist', scope: 'total', text: (n) => `Run ${n} m in total`, base: 3000, step: 2000 },
  { key: 'runs', scope: 'total', text: (n) => `Play ${n} runs`, base: 5, step: 3 },
];

function makeMission(level, avoid) {
  const pool = MISSION_TYPES.map((t, i) => i).filter((i) => !avoid.includes(i));
  const type = pool[(Math.random() * pool.length) | 0];
  const t = MISSION_TYPES[type];
  const lv = level + ((Math.random() * 2) | 0);
  const target = t.base + t.step * lv;
  return { type, target, progress: 0, reward: 100 + 40 * lv };
}

export const missions = {
  // Kept in memory: a run updates it twice a second, and reading and writing storage that often costs frames.
  // It is written when a mission is done, at the end of a run, and on pause (flush).
  live: null,
  state() {
    let s = this.live || read(KEYS.missions, null);
    if (!s || !Array.isArray(s.active) || s.active.length !== 3 || s.active.some((m) => !MISSION_TYPES[m.type])) {
      s = { level: 0, done: 0, active: [] };
      while (s.active.length < 3) s.active.push(makeMission(0, s.active.map((m) => m.type)));
      write(KEYS.missions, s);
    }
    return (this.live = s);
  },
  flush() { if (this.live) write(KEYS.missions, this.live); },
  text(m) { return MISSION_TYPES[m.type].text(m.target); },
  scope(m) { return MISSION_TYPES[m.type].scope; },
  // A run starts: progress on one-run missions goes back to zero.
  startRun() {
    const s = this.state();
    for (const m of s.active) if (this.scope(m) === 'run') m.progress = 0;
    write(KEYS.missions, s);
  },
  // run: the run's counters so far; delta: what was added since the last call (for totals).
  // Returns the missions finished by this update (already paid into the bank).
  update(run, delta) {
    const s = this.state();
    const done = [];
    s.active.forEach((m, i) => {
      const t = MISSION_TYPES[m.type];
      m.progress = t.scope === 'run' ? Math.max(m.progress, run[t.key] || 0) : m.progress + (delta[t.key] || 0);
      if (m.progress >= m.target) {
        done.push({ text: t.text(m.target), reward: m.reward });
        bank.add(m.reward);
        s.done++;
        if (s.done % 3 === 0) s.level++;
        s.active[i] = makeMission(s.level, s.active.map((x) => x.type));
      }
    });
    if (done.length || delta.runs) write(KEYS.missions, s);
    return done;
  },
};

// ---------- Daily Run ----------
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const DAILY_BONUS = 50;
export const daily = {
  seed: () => hashSeed('buoy-daily-' + today()),
  state() {
    const s = read(KEYS.daily, null);
    return s && s.date === today() ? s : { date: today(), best: 0, rewarded: false };
  },
  // Records a finished Daily Run. Returns { best, isBest, bonus }.
  finish(score) {
    const s = this.state();
    const isBest = score > s.best;
    if (isBest) s.best = Math.floor(score);
    let bonus = 0;
    if (!s.rewarded) { s.rewarded = true; bonus = DAILY_BONUS; bank.add(bonus); }
    write(KEYS.daily, s);
    return { best: s.best, isBest, bonus };
  },
};

// ---------- lifetime stats ----------
const STAT_ZERO = { bosses: 0, runs: 0, dist: 0, coins: 0, secs: 0, near: 0, smashes: 0, powers: 0, jumps: 0, slides: 0, lifeSaves: 0,
  bestDist: 0, bestCoins: 0, bestFlow: 1, bestStreak: 0, bestNear: 0, nightDist: 0, storms: 0, snows: 0, dailyDays: 0, lastDaily: '',
  revives: 0, ramps: 0, rides: 0, krakens: 0, guts: 0, swings: 0, zaps: 0, unders: 0, roofs: 0, tows: 0, keepers: 0 };
// The last runs, newest last, for the chart on the numbers page. Twelve are kept.
export const history = {
  get() { const h = read(P + 'runs', []); return Array.isArray(h) ? h : []; },
  add(run) {
    const h = this.get();
    h.push({ t: Date.now(), score: Math.floor(run.score || 0), dist: Math.floor(run.dist || 0), coins: Math.floor(run.coins || 0), rev: run.revives ? 1 : 0 });
    write(P + 'runs', h.slice(-12));
  },
};
export const stats = {
  get() { return Object.assign({}, STAT_ZERO, read(KEYS.stats, {}) || {}); },
  // run: counters of the run that just ended. Returns the new totals.
  record(run) {
    const s = this.get();
    s.runs++;
    for (const k of ['dist', 'coins', 'secs', 'near', 'smashes', 'powers', 'jumps', 'slides', 'lifeSaves', 'nightDist', 'storms', 'snows', 'bosses', 'revives', 'ramps', 'rides', 'krakens', 'guts', 'swings', 'zaps', 'unders', 'roofs', 'tows', 'keepers']) s[k] += Math.max(0, Math.floor(run[k] || 0));
    s.bestDist = Math.max(s.bestDist, Math.floor(run.dist));
    s.bestCoins = Math.max(s.bestCoins, run.coins);
    s.bestFlow = Math.max(s.bestFlow, run.flow);
    s.bestStreak = Math.max(s.bestStreak, run.streak);
    s.bestNear = Math.max(s.bestNear, run.near);
    if (s.lastDaily !== today()) { s.lastDaily = today(); s.dailyDays++; }
    write(KEYS.stats, s);
    return s;
  },
};

// ---------- trophies ----------
// test(s, r): s = lifetime stats after the run, r = the run itself.
export const TROPHIES = [
  { id: 'first', icon: '⚓', name: 'Sea legs', text: 'Finish your first run', reward: 20, test: (s) => s.runs >= 1 },
  { id: 'd500', icon: '🏃', name: 'Half a kilometre', text: 'Run 500 m in one run', reward: 30, test: (s, r) => r.dist >= 500 },
  { id: 'd1500', icon: '🏅', name: 'Long walk', text: 'Run 1500 m in one run', reward: 75, test: (s, r) => r.dist >= 1500 },
  { id: 'd3000', icon: '🏆', name: 'Marathon buoy', text: 'Run 3000 m in one run', reward: 200, test: (s, r) => r.dist >= 3000 },
  { id: 'c100', icon: '🪙', name: 'Pocket money', text: 'Grab 100 coins in one run', reward: 50, test: (s, r) => r.coins >= 100 },
  { id: 'c1000', icon: '💰', name: 'Treasure chest', text: 'Collect 1000 coins in total', reward: 100, test: (s) => s.coins >= 1000 },
  { id: 'streak30', icon: '🧲', name: 'Coin magnet', text: 'Get a coin streak of 30', reward: 50, test: (s, r) => r.streak >= 30 },
  { id: 'near10', icon: '😬', name: 'Daredevil', text: 'Get 10 close calls in one run', reward: 75, test: (s, r) => r.near >= 10 },
  { id: 'flow5', icon: '🔥', name: 'In the flow', text: 'Reach the ×5 flow multiplier', reward: 60, test: (s, r) => r.flow >= 5 },
  { id: 'smash10', icon: '💥', name: 'Wrecking buoy', text: 'Smash 10 obstacles in one run', reward: 60, test: (s, r) => r.smashes >= 10 },
  { id: 'night', icon: '🌙', name: 'Night owl', text: 'Run 400 m in the dark in one run', reward: 60, test: (s, r) => r.nightDist >= 400 },
  { id: 'storm', icon: '⛈', name: 'Storm chaser', text: 'Run right through a rain storm', reward: 60, test: (s, r) => r.storms >= 1 },
  { id: 'snow', icon: '❄', name: 'Snow day', text: 'Run right through a snow spell', reward: 60, test: (s, r) => r.snows >= 1 },
  { id: 'life', icon: '🛟', name: 'Second wind', text: 'Get saved by a life ring', reward: 40, test: (s, r) => r.lifeSaves >= 1 },
  { id: 'boss', icon: '🚁', name: 'Drone down', text: 'Outlast the rogue drone', reward: 100, test: (s, r) => r.bosses >= 1 },
  { id: 'boss5', icon: '🛡', name: 'Air defence', text: 'Outlast 5 rogue drones in total', reward: 200, test: (s) => s.bosses >= 5 },
  { id: 'gut', icon: '🐙', name: 'Swallowed whole', text: 'Get through the kraken and out again', reward: 150, test: (s, r) => r.guts >= 1 },
  { id: 'under', icon: '🤿', name: 'One breath', text: 'Go under the jetty and shoot out onto the roofs', reward: 75, test: (s, r) => r.roofs >= 1 },
  { id: 'roof25', icon: '📦', name: 'Roof runner', text: 'Land on the container roofs 25 times in total', reward: 200, test: (s) => s.roofs >= 25 },
  { id: 'tow3', icon: '⛓', name: 'Tow rider', text: 'Cross 3 tows in one run', reward: 120, test: (s, r) => r.tows >= 3 },
  { id: 'keeper', icon: '🦀', name: 'Lights out', text: 'Beat the Keeper with its own flares', reward: 300, test: (s, r) => r.keepers >= 1 },
  { id: 'hard1000', icon: '🦾', name: 'Hard as nails', text: 'Run 4000 m in one run', reward: 150, test: (s, r) => r.dist >= 4000 },
  { id: 'daily3', icon: '📅', name: 'Regular', text: 'Play on 3 different days', reward: 100, test: (s) => s.dailyDays >= 3 },
  { id: 'runs50', icon: '🎽', name: 'Commuter', text: 'Play 50 runs', reward: 100, test: (s) => s.runs >= 50 },
  { id: 'km50', icon: '🌊', name: 'Ocean crosser', text: 'Run 50 km in total', reward: 300, test: (s) => s.dist >= 50000 },
  { id: 'skins', icon: '👕', name: 'Full wardrobe', text: 'Own the first four bots', reward: 150, test: () => ['Racer', 'Astronaut', 'Explorer'].every((k) => skins.owned(k)) },
  { id: 'crew', icon: '⛑', name: 'All hands', text: 'Own every bot', reward: 2000, test: () => Object.keys(SKIN_PRICE).every((k) => skins.owned(k)) },
];
export const trophies = {
  got() { const t = read(KEYS.trophies, {}); return t && typeof t === 'object' && !Array.isArray(t) ? t : {}; },
  // Unlocks whatever the run earned, pays the rewards, returns the new trophies.
  check(s, r) {
    const got = this.got(), fresh = [];
    for (const t of TROPHIES) {
      if (got[t.id]) continue;
      let ok = false;
      try { ok = !!t.test(s, r); } catch { ok = false; }
      if (ok) { got[t.id] = today(); bank.add(t.reward); fresh.push(t); }
    }
    if (fresh.length) write(KEYS.trophies, got);
    return fresh;
  },
};

// ---------- first-run hints ----------
export const hints = {
  seen() { const h = read(KEYS.hints, []); return new Set(Array.isArray(h) ? h : []); },
  mark(type) { const h = this.seen(); h.add(type); write(KEYS.hints, [...h]); },
};

// ---------- save backup ----------
export function exportSave() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(P)) data[k] = localStorage.getItem(k);
  }
  return 'BUOY1-' + btoa(unescape(encodeURIComponent(JSON.stringify(data))));
}
// Throws with a readable message if the code is not valid.
export function importSave(code) {
  const c = String(code || '').trim();
  if (!c.startsWith('BUOY1-')) throw new Error('That is not a Buoy Runner save code.');
  let data;
  try { data = JSON.parse(decodeURIComponent(escape(atob(c.slice(6))))); } catch { throw new Error('The save code is damaged or incomplete.'); }
  if (!data || typeof data !== 'object') throw new Error('The save code is damaged or incomplete.');
  const entries = Object.entries(data).filter(([k, v]) => k.startsWith(P) && typeof v === 'string');
  if (!entries.length) throw new Error('The save code has nothing in it.');
  for (const [k, v] of entries) localStorage.setItem(k, v);
  return entries.length;
}
