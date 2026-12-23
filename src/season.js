// Seasons: which one it is today, its looks as plain numbers, and its missions. No three.js in here,
// so tools/season-test.mjs can run it in Node. The models are in winter.js.
//
// A season changes only what you see beside the walkway and which seasonal missions are open. It never
// touches the course: the same seed deals the same obstacles and coins in every season.
//
// To add one: give it months, an odds table, a sky and missions here, and its models in a file of its own.

const P = 'buoyRunner.';
const KEY = P + 'season', ITEMS = P + 'seasonItems';
const read = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

// Every seasonal reward is multiplied by this and rounded to 5 coins: one number to turn when shop prices change.
export const REWARD_SCALE = 1;

export const SEASONS = [{
  id: 'winter', name: 'Winter harbor', icon: '❄', months: [12, 1, 2],
  // Percent of each stretch, as in ODDS in scenery.js. A zone not named here keeps its usual mix.
  odds: {
    coast: { cabins: 38, open: 24, sjark: 16, hjell: 14, lighthouse: 8 },
    sea: { open: 50, island: 18, sjark: 14, lighthouse: 10, sailboat: 8 },
    solar: { solar: 34, open: 44, turbine: 9, sailboat: 7, island: 6 },
    harbour: { barges: 32, open: 20, cabins: 18, crane: 18, sjark: 12 },
  },
  // The midday colours and the sun's direction: a low, pale sun over cold water.
  sky: { zen: 0x4f86bd, hor: 0xd9e4ea, sun: 0xffe6c4, hemiSky: 0xe6f0fa, hemiGnd: 0x5b7f96, deep: 0x0d4a6b, shallow: 0x3a8fa8, cloudShade: 0xa9bccd, dir: [-7, 7, 4] },
  // Dusk turns blue and violet instead of red: the long blue hour of the north.
  sunset: { zen: 0x4666a8, hor: 0xf0bfa6, sun: 0xffb98a, hemiSky: 0xe6d3dc, cloudLit: 0xf6cdb8, cloudShade: 0x7f7fa6 },
  dusk: { zen: 0x1a2a5e, hor: 0x7f86bd, sun: 0xb99ad0, hemiSky: 0xa8b2e2, cloudLit: 0x9a93c4, cloudShade: 0x353b68, deep: 0x10284f, shallow: 0x3a5a8c },
  deck: { deck: '#a8998a', seam: '#83776b' },      // frosted planks
  tod: 0.15,            // a run starts in the afternoon of a short day: sunset at about 540 m, night at 900 m
  flakes: 90,           // a few flakes in the air at all times (a snow spell has 320)
  item: { id: 'scarf', name: 'Striped scarf', at: 5 },      // earned with this many missions, kept for good
  // scope 'run': within one run. scope 'total': adds up over the season. key: a counter from main.js.
  missions: [
    { id: 'lan8', key: 'lanterns', scope: 'run', target: 8, reward: 60, text: 'Light 8 lanterns in one run' },
    { id: 'night', key: 'night', scope: 'run', target: 300, reward: 60, unit: ' m', text: 'Run 300 m in the dark in one run' },
    { id: 'days', key: 'days', scope: 'total', target: 5, reward: 100, text: 'Play on 5 winter days' },
    { id: 'quay', key: 'dist', scope: 'run', target: 1450, reward: 100, unit: ' m', text: 'Reach the shipping lane at 1450 m' },
    { id: 'snow', key: 'snows', scope: 'total', target: 3, reward: 100, text: 'Run out the far side of 3 snow spells' },
    { id: 'balls', key: 'snowballs', scope: 'total', target: 12, reward: 120, text: 'Have 12 giant snowballs roll past in the next lane' },
    { id: 'lan20', key: 'lanterns', scope: 'run', target: 20, reward: 150, text: 'Light 20 lanterns in one run' },
    { id: 'lan120', key: 'lanterns', scope: 'total', target: 120, reward: 200, text: 'Light 120 lanterns this winter' },
  ],
}];

// The season on a date, or null.
export const seasonOn = (date) => SEASONS.find((s) => s.months.includes(date.getMonth() + 1)) || null;
// December and the January after it are the same winter: the year is the one the season began in.
export function seasonKey(s, date) {
  const m = date.getMonth() + 1, wraps = s.months[0] > s.months[s.months.length - 1];
  return `${s.id}-${date.getFullYear() - (wraps && m < s.months[0] ? 1 : 0)}`;
}

// The season this launch is played in. The models are built once at load, so it does not change until the
// next launch. ?season=winter shows one at any time of year, ?season=none shows the plain game.
function pick() {
  if (typeof location === 'undefined') return null;
  const q = new URLSearchParams(location.search).get('season');
  if (q) return SEASONS.find((s) => s.id === q) || null;
  return (read(P + 'settings', {}) || {}).seasonOff ? null : seasonOn(new Date());
}
export const SEASON = pick();

const pay = (m) => Math.round(m.reward * REWARD_SCALE / 5) * 5;

// One season's missions. All are open at once, so none can block the others.
export class SeasonMissions {
  constructor(season, bank, now = () => new Date()) {
    this.season = season; this.bank = bank; this.now = now;
    this.live = null;       // kept in memory in a run, like the ordinary missions
  }

  state() {
    const key = seasonKey(this.season, this.now());
    let s = this.live || read(KEY, null);
    if (!s || s.key !== key || !s.got || !s.sum) s = { key, got: {}, sum: {}, lastDay: '' };      // a new winter starts afresh
    return (this.live = s);
  }

  flush() { if (this.live) write(KEY, this.live); }
  done() { const s = this.state(); return this.season.missions.filter((m) => s.got[m.id]).length; }

  // run: this run's counters; delta: what was added since the last call. Returns what was finished, already paid.
  update(run, delta) {
    const s = this.state(), out = [];
    for (const m of this.season.missions) {
      if (s.got[m.id]) continue;
      const v = m.scope === 'run' ? run[m.key] || 0 : (s.sum[m.id] || 0) + (delta[m.key] || 0);
      s.sum[m.id] = m.scope === 'run' ? Math.max(s.sum[m.id] || 0, v) : v;       // for a one-run mission: the best try so far
      if (v < m.target) continue;
      s.got[m.id] = 1;
      this.bank.add(pay(m));
      out.push({ text: m.text, reward: pay(m) });
    }
    const it = this.season.item;
    if (out.length && this.done() >= it.at && !items.has(it.id)) { items.add(it.id); out.item = it; }
    if (out.length) this.flush();
    return out;
  }

  // Call once per finished run: counts the day the first time it is played on.
  day() {
    const s = this.state(), d = this.now().toDateString();
    if (s.lastDay === d) return 0;
    s.lastDay = d;
    return 1;
  }

  list() {
    const s = this.state();
    return this.season.missions.map((m) => ({ ...m, reward: pay(m), got: !!s.got[m.id], progress: Math.min(m.target, Math.floor(s.sum[m.id] || 0)) }));
  }

  // The open mission nearest to its target, for the menu line.
  next() {
    let best = null;
    for (const m of this.list()) if (!m.got && (!best || m.progress / m.target > best.progress / best.target)) best = m;
    return best;
  }
}

// Things earned in a season. They stay when it is over.
export const items = {
  get() { const v = read(ITEMS, {}); return v && typeof v === 'object' ? v : {}; },
  has(id) { return id in this.get(); },
  add(id) { const v = this.get(); v[id] = 1; write(ITEMS, v); },
  worn(id) { return this.get()[id] === 1; },
  wear(id, on) { const v = this.get(); if (id in v) { v[id] = on ? 1 : 0; write(ITEMS, v); } },
};

// ---------- lanterns ----------
// One stands at the rail every 60 m or so, on the left or on the right. Run past in the lane beside it and
// it lights. Where they stand depends on the distance only: they are for missions, and pay no coins or points.
export const LANTERN = { first: 60, every: 62, reach: 1.1, lead: 6 };
const h = (n) => { const s = Math.sin(n * 91.7 + 47.3) * 43758.5453; return s - Math.floor(s); };
export const lanternAt = (n) => LANTERN.first + n * LANTERN.every + h(n) * 22;
// Dealt in pairs, one on each side, so there are never more than two in a row on one side.
export const lanternSide = (n) => ((h((n >> 1) + 500) < 0.5) === (n % 2 === 0) ? -1 : 1);
