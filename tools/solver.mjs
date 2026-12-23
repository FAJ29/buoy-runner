// The search that the fairness tests share. It plays the game's own jump, slide, lane-change and hitbox numbers
// (src/config.js) and looks for a way through a list of obstacles.
import { LANES, PHYS, HIT } from '../src/config.js';

const DT = 1 / 60, EVERY = 4, REACT = 0.2, GULL = 3;       // an input can come every 4th frame; gulls fly 3 m/s toward the bot

// obs: [{ t: type, x, at (m), h: hit box }]. v: speed. marks: [{ at, lane }]: be in that lane there. lanes: [first, last].
export function solve(obs, end, v, lane0, marks = [], lanes = [0, 2]) {
  const seen = new Set(), clampV = PHYS.jumpV * 1.2;
  const clear = (s) => {
    const h = s.slide > 0 && s.y <= 0 ? PHYS.slideH : PHYS.standH;
    for (const o of obs) {
      const near = o.t === 'gull' ? Math.min(3 * 40 / v, Math.max(0, 40 - (o.at - s.z)) * GULL / (v + GULL)) : 0, dz = o.at - near - s.z;
      if (Math.abs(dz) >= o.h.hd + PHYS.halfD || Math.abs(o.x - s.x) >= o.h.hw + PHYS.halfW) continue;
      if (s.y + h > o.h.y0 && s.y < o.h.y1) return false;
    }
    return true;
  };
  const stack = [{ z: 0, x: LANES[lane0], y: 0, vy: 0, slide: 0, lane: lane0, cool: 0, f: 0 }];
  while (stack.length) {
    const s = stack.pop();
    if (s.z > end) return true;
    const key = [s.f, s.lane, Math.round(s.x * 5), Math.round(s.y * 8), Math.round(s.vy), Math.round(s.slide * 15), Math.round(s.cool * 15)].join();
    if (seen.has(key)) continue;
    seen.add(key);
    for (const a of s.cool > 0 ? ['-'] : ['D', 'U', 'L', 'R', '-']) {
      const n = { ...s };
      if (a === 'L') { if (n.lane === lanes[0]) continue; n.lane--; }
      if (a === 'R') { if (n.lane === lanes[1]) continue; n.lane++; }
      if (a === 'U') { if (n.y > 0) continue; n.vy = PHYS.jumpV; n.y = 1e-4; n.slide = 0; }
      if (a === 'D') { if (n.y > 0) n.vy = Math.min(n.vy, -clampV); n.slide = PHYS.slideTime; }
      if (a !== '-') n.cool = REACT;
      let ok = true;
      for (let i = 0; i < EVERY && ok; i++) {
        const z0 = n.z;
        n.z += v * DT; n.f++; n.cool -= DT;
        n.x += (LANES[n.lane] - n.x) * (1 - Math.exp(-PHYS.laneSnap * DT));
        if (n.y > 0) { n.vy -= PHYS.gravity * DT; n.y += n.vy * DT; if (n.y <= 0) { n.y = 0; n.vy = 0; } }
        if (n.y <= 0) n.slide = Math.max(0, n.slide - DT);
        ok = clear(n);
        for (const m of marks) if (m.at > z0 && m.at <= n.z && Math.abs(LANES[m.lane] - n.x) > 0.8) ok = false;
      }
      if (ok) stack.push(n);
    }
  }
  return false;
}
