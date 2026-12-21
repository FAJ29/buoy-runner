// Plays pace.js against a pretend phone and checks that it stops a slowdown quickly, leaves single hitches
// alone, remembers between runs, recovers, and is not fooled by Low Power Mode.   Run: node tools/pace-test.mjs
import { Pace, PACE } from '../src/pace.js';
let bad = 0;
const check = (name, ok, info) => { console.log(ok ? 'ok  ' : 'FAIL', name, info ?? ''); if (!ok) bad++; };
// cost: what a full-resolution frame takes the graphics chip, in ms, at time t. 30% of it does not depend on resolution.
function run(p, cost, { secs = 90, refresh = 1000 / 60, heavy = () => false } = {}) {
  p.startRun();
  let late = 0, lastLate = 0;
  for (let t = 0; t < secs;) {
    const h = heavy(t), s = p.scale(h);
    const ms = Math.max(1, Math.ceil(cost(t) * (0.3 + 0.7 * s * s) / refresh - 1e-6)) * refresh;
    t += ms / 1000;
    if (ms > 25) { late++; lastLate = t; }
    p.frame(ms, h);
  }
  return { late, lastLate: +lastLate.toFixed(1), scale: p.normal, heavy: p.heavy };
}
const J = JSON.stringify;
{ const p = new Pace(), r = run(p, () => 14); check('fast phone keeps the full picture', r.late === 0 && r.scale === 1, J(r)); }
for (const c of [19, 24, 30]) {
  const p = new Pace(), a = run(p, () => c), b = run(p, () => c);
  check(`${c} ms phone settles within a second`, a.lastLate < 1, J(a));
  check(`${c} ms phone: the next run starts smooth`, b.late === 0, J(b));
  const q = new Pace(JSON.parse(J(p.save()))), d = run(q, () => c);
  check(`${c} ms phone: so does the next launch`, d.late === 0, J(d));
}
{ const p = new Pace(), r = run(p, (t) => (Math.floor(t * 60) % 180 === 0 ? 45 : 14)); check('a single hitch every 3 s changes nothing', r.scale === 1, J(r)); }
{ const p = new Pace(), h = (t) => t % 20 < 2, r = run(p, (t) => (h(t) ? 28 : 14), { heavy: h }); check('slow heavy moments lower only their own scale', r.scale === 1 && r.heavy < PACE.heavy, J(r)); }
{ const p = new Pace(); run(p, () => 24); const low = p.normal; let late = 0; for (let i = 0; i < 24; i++) late += run(p, () => 12, { secs: 60 }).late; check('a phone that cooled down gets its picture back', p.normal === 1 && p.heavy === PACE.heavy && late === 0, `${low} > ${p.normal}`); }
{ const p = new Pace(); run(p, () => 24); let late = 0; for (let i = 0; i < 30; i++) late += run(p, () => 24, { secs: 60 }).late; check('failed tries get rarer', late <= 40, `${late} late frames in 30 runs, waits ${p.need} runs`); }
{ const p = new Pace(); p.setInterval(33.4); const r = run(p, () => 12, { refresh: 1000 / 30 }); check('Low Power Mode does not blur the picture', r.scale === 1, J(r)); }
{ const p = new Pace(); run(p, () => 12, { refresh: 1000 / 30 }); p.setInterval(33.4); check('Low Power Mode found late: the picture is put back', p.normal === 1 && p.heavy === PACE.heavy); }
{ const p = new Pace(); p.setInterval(33.4); run(p, () => 12); check('Low Power Mode switched off is noticed', !p.capped); }
{ const p = new Pace({ normal: 'x', heavy: 9, need: -3 }); check('damaged save is ignored', p.normal === 1 && p.heavy === PACE.heavy && p.need === 2); }
process.exit(bad ? 1 : 0);
