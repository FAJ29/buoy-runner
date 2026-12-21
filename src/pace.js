// Keeps the frame rate steady. The scene can be drawn at 60-100% of the screen's resolution with no new
// buffer and no shader change (post.scale). When frames run late this lowers the scale within a few frames,
// remembers what the phone can hold (also in the next run and the next launch), and tries a sharper
// picture again only at the start of a run, after clean runs. No imports: tools/pace-test.mjs runs it in Node.

export const PACE = { floor: 0.6, heavy: 0.8, step: 0.1, frame: 1000 / 60, late: 1.35 };
const SHORT = 12, SHORT_LATE = 4;        // 4 late frames in 12: a slowdown, not a single hitch
const LONG = 120, LONG_LATE = 8;         // or a slow drip: 8 late frames in 2 seconds
const round = (v) => Math.round(v * 100) / 100;
const within = (v, max) => (v >= PACE.floor && v <= max ? round(v) : max);

export class Pace {
  // saved: what save() returned last time, or anything else for a fresh start.
  constructor(saved) {
    const s = saved && typeof saved === 'object' ? saved : {};
    this.normal = within(s.normal, 1);                    // the scale this phone holds in ordinary play
    this.heavy = Math.min(within(s.heavy, PACE.heavy), this.normal);   // and in a heavy moment (an impact, a wet lens)
    this.need = Math.min(16, Math.max(2, s.need | 0));    // clean runs before the next try at a sharper picture
    this.clean = Math.max(0, s.clean | 0);
    this.target = PACE.frame;                             // ms per frame the screen allows (see setInterval)
    this.trying = false;
    this.drops = 0; this.secs = 0; this.fast = 0;
    this.before = this.save();
    this.wasHeavy = false;
    this._clear();
  }

  save() { return { normal: this.normal, heavy: this.heavy, need: this.need, clean: this.clean }; }
  scale(heavy) { return heavy ? this.heavy : this.normal; }
  get atFloor() { return (this.wasHeavy ? this.heavy : this.normal) <= PACE.floor + 1e-6; }
  get capped() { return this.target > 25; }

  // The time between two frames when nothing is drawn. iPhones in Low Power Mode allow only 30 a second:
  // there a 33 ms frame is on time, and a lower resolution would only blur the picture.
  // Found out only now: what this run lowered was for nothing, so it is put back.
  setInterval(ms) {
    const was = this.capped;
    this.target = ms > 28 && ms < 40 ? 1000 / 30 : PACE.frame;
    if (this.capped && !was && this.drops) { this.normal = this.before.normal; this.heavy = this.before.heavy; this.drops = 0; }
    this._clear();
  }

  _clear() { this.n = 0; this.late = 0; this.ln = 0; this.llate = 0; this.skip = 3; }

  // Call when a run starts.
  startRun() {
    if (this.secs > 20) {
      if (this.drops) {
        this.clean = 0;
        if (this.trying) this.need = Math.min(16, this.need * 2);     // the try failed: wait longer before the next
      } else {
        this.clean++;
        if (this.trying) this.need = 2;
      }
      this.trying = false;
    }
    if (!this.trying && this.clean >= this.need && (this.normal < 1 || this.heavy < PACE.heavy)) {
      this.normal = round(Math.min(1, this.normal + PACE.step));
      this.heavy = round(Math.min(PACE.heavy, this.normal, this.heavy + PACE.step));
      this.clean = 0;
      this.trying = true;
    }
    this.drops = 0; this.secs = 0;
    this.before = this.save();
    this._clear();
  }

  // One frame of play took ms. Returns true when the scale was lowered.
  frame(ms, heavy) {
    if (ms > 250) { this._clear(); return false; }        // a pause or a trip to the background
    this.secs += ms / 1000;
    if (heavy !== this.wasHeavy) { this.wasHeavy = heavy; this._clear(); }
    if (this.skip > 0) { this.skip--; return false; }     // frames already on their way at the old scale
    if (this.capped && ms < 22) { if (++this.fast > 30) this.setInterval(0); } else this.fast = 0;   // Low Power Mode went off
    const late = ms > this.target * PACE.late;
    this.n++; this.ln++;
    if (late) { this.late++; this.llate++; }
    const quick = this.late >= SHORT_LATE;
    if (quick || this.llate >= LONG_LATE) {
      const was = this.scale(heavy), v = round(Math.max(PACE.floor, was - (quick ? PACE.step : PACE.step / 2)));
      if (heavy) this.heavy = v; else { this.normal = v; this.heavy = Math.min(this.heavy, v); }
      this._clear();
      if (v < was) { this.drops++; return true; }
      return false;
    }
    if (this.n >= SHORT) { this.n = 0; this.late = 0; }
    if (this.ln >= LONG) { this.ln = 0; this.llate = 0; }
    return false;
  }

  // The quality ladder changed the full resolution (ratios before and after): keep the real size about the same.
  rescale(before, after) {
    this.normal = within(Math.min(1, this.normal * before / after), 1);
    this.heavy = Math.min(PACE.heavy, this.normal);
    this._clear();
  }
}
