// The run's music. It is written here as notes and played with Web Audio, so there are no audio files.
// It listens to the run: layers come in with speed, the flow multiplier and close calls, and the drone,
// the kraken, the wave ride and a crash each have their own part.
//
// hear() once per frame tells it what is going on; step() is called by audio.js for every eighth note,
// a little ahead of time. Levels change on a bar line, scenes on the next beat, so nothing cuts in off the beat.
import { DIVE, GUT } from './ride.js';

const HZ = Array.from({ length: 128 }, (_, n) => 440 * 2 ** ((n - 69) / 12));   // MIDI note number to Hz
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Chords: bass note, then three notes for the pad and the arpeggio.
const Am = [45, 57, 60, 64], C = [48, 55, 60, 64], G = [43, 55, 59, 62], Em = [40, 55, 59, 64];
const F = [41, 57, 60, 65], E = [40, 56, 59, 64], Bb = [46, 58, 62, 65];

// A part is a list of 2-bar phrases: a chord per half bar, and a melody in eighth notes (0 = rest).
const THEME = { chords: [Am, C, G, Em], lead: [69, 72, 76, 72, 67, 72, 76, 79, 67, 71, 74, 71, 64, 67, 71, 76] };
const ANSWER = { chords: [F, G, Am, C], lead: [65, 69, 72, 77, 67, 71, 74, 79, 76, 72, 69, 72, 76, 79, 76, 72] };
const TURN = { chords: [F, G, E, E], lead: [77, 76, 74, 72, 74, 71, 67, 71, 68, 71, 76, 71, 68, 71, 74, 76] };
const PARTS = {
  run: [THEME, THEME, ANSWER, THEME, ANSWER, TURN],
  wave: [
    { chords: [C, G, Am, F], lead: [72, 76, 79, 84, 79, 74, 71, 74, 72, 76, 81, 76, 77, 81, 84, 81] },
    { chords: [F, G, C, C], lead: [81, 77, 72, 77, 83, 79, 74, 79, 84, 79, 76, 79, 84, 0, 79, 0] },
  ],
  drone: [
    { chords: [Am, Am, Bb, Am], lead: [69, 0, 69, 70, 69, 0, 64, 0, 70, 0, 70, 72, 69, 0, 64, 0] },
    { chords: [Am, Am, Bb, E], lead: [69, 0, 69, 70, 72, 0, 69, 0, 74, 0, 72, 70, 68, 64, 68, 71] },
  ],
  // Under the sea everything above about 650 Hz is filtered off (audio.js, "the ear"), so this stays low.
  kraken: [
    { chords: [Am, Am, Bb, E], lead: [57, 0, 0, 58, 57, 0, 52, 0, 58, 0, 0, 60, 56, 0, 52, 0] },
  ],
  gut: [
    { chords: [Am, Am, Bb, Bb], lead: [69, 0, 75, 0, 72, 0, 0, 66, 70, 0, 76, 0, 73, 0, 0, 64] },
  ],
};

// How much is going on (0..1) before each layer joins: snare and thin melody, pad and full melody,
// fast hats and arpeggio, second voice and cymbals.
const LAYERS = [0.13, 0.32, 0.52, 0.72];

export class RunMusic {
  constructor(ctx, noise) {
    this.ctx = ctx;
    this.noise = noise;
    // Bass with a few overtones: a phone speaker plays nothing below about 200 Hz, the overtones it does.
    this.bassWave = ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.5, 0.3, 0.12, 0.06]));
    this.speed = 0; this.flow = 0; this.boost = 0; this.hurry = 0; this.fight = 0;
    this.near = 0; this.bosses = 0;
    this.reset();
  }

  // Back to the first bar, for a new run.
  reset() {
    this.want = this.scene = 'run';
    this.pos = 0;            // eighth notes since the scene began
    this.level = 0; this.calmBars = 0;
    this.boost = 0;          // close calls and beaten bosses: jumps up, then fades
    this.bpm = 108;
    this.nextAt = 0;         // when the next eighth note sounds
  }

  // Once per frame. charge: how close the kraken's mouth is while it eats the jetty (chargeAt in ride.js) or null.
  hear(g, boss, charge, dt) {
    this.speed = g.speed; this.flow = g.flow;
    this.boost = Math.max(0, this.boost - dt * 0.02);
    this.fight = boss.progress;
    this.hurry = charge ? clamp01(1 - charge.x / GUT.charge) : 0;
    if (g.nearMisses > this.near) { this.boost = Math.min(0.4, this.boost + 0.12); this.fill(); }
    if (g.bosses > this.bosses) { this.boost = 0.4; this.crashNext = true; }
    this.near = g.nearMisses; this.bosses = g.bosses;
    if (g.state === 'dying' || g.state === 'revive') this.want = 'down';
    else if (g.state === 'intro') this.want = 'run';
    else if (g.state === 'playing') {
      this.want = charge ? 'charge' : g.gutA > 0.5 ? 'gut'
        : g.diveK >= 0 && g.diveHits < DIVE.hits ? 'kraken'
          : boss.active ? 'drone' : g.rideA > 0 ? 'wave' : 'run';
    }
  }

  // 0..1 from speed, 11 to 42 m/s. It rises fastest early, where the run itself does.
  get drive() { return clamp01((this.speed - 11) / 31) ** 0.8; }
  get heat() { return Math.min(1, 0.62 * this.drive + 0.3 * this.flow / 4 + this.boost); }

  // Beats per minute this scene asks for.
  get tempo() { return this.scene === 'charge' ? 132 + 48 * this.hurry : this.scene === 'gut' ? 100 : 108 + 46 * this.drive; }

  // Seconds per eighth note. Within a scene the tempo glides; a new scene starts at its own (step()).
  get stepTime() {
    this.bpm += Math.max(-3, Math.min(3, this.tempo - this.bpm));
    return 30 / this.bpm;
  }

  // A close call: a drum hit and three quick rising notes of the chord that is playing, on the beat grid.
  fill() {
    const half = 15 / this.bpm;
    if (!this.bus || this.scene === 'down' || this.ctx.state !== 'running') return;
    let t = this.nextAt;
    while (t - half > this.ctx.currentTime + 0.01) t -= half;
    const up = this.flow > 2 ? 24 : 12;
    this._hit(t, 0.14, 0.26, 1800);
    for (let i = 0; i < 3; i++) this._note('square', this.chord[1 + i] + up, t + i * half, half * 1.6, 0.085);
  }

  // Plays the eighth note at time t, dur long.
  step(t, dur, bus) {
    this.bus = bus;
    this.nextAt = t + dur;
    if (this.want !== this.scene && (this.pos % 2 === 0 || this.want === 'down')) {
      if (this.scene === 'down' || this.want === 'drone' || this.want === 'kraken' || this.want === 'wave') this.crashNext = true;
      this.scene = this.want; this.pos = 0;
      this.bpm = this.tempo;
    }
    if (this.pos % 8 === 0) this._setLevel();
    const i = this.pos++;
    const part = PARTS[this.scene] || PARTS.run, phrase = part[(i >> 4) % part.length];
    this.chord = phrase.chords[(i % 16) >> 2];
    if (this.crashNext) { this.crashNext = false; this._hit(t, 1.1, 0.2, 5200, 'highpass'); }
    this['_' + this.scene](i, t, dur, this.chord, phrase.lead[i % 16]);
  }

  // Up at once; down one layer at a time, and only after two calmer bars.
  _setLevel() {
    let n = 0;
    while (n < LAYERS.length && this.heat >= LAYERS[n]) n++;
    if (n >= this.level) { this.level = n; this.calmBars = 0; }
    else if (++this.calmBars >= 2) { this.level--; this.calmBars = 0; }
  }

  // ---------- the parts ----------
  _run(i, t, dur, ch, lead) {
    const L = this.level;
    this._note(this.bassWave, ch[0] + (i % 4 === 2 ? 12 : 0), t, dur * 0.9, 0.3);
    if (i % 4 === 0 || (L >= 4 && i % 8 === 3)) this._kick(t);
    if (L >= 1 && i % 4 === 2) this._hit(t, 0.12, 0.22, 1800);
    this._hat(t, i % 2 ? 0.05 : 0.08);
    if (L >= 3) this._hat(t + dur / 2, 0.035);
    if (L === 0) { if (i % 2 === 0) this._note('triangle', ch[1 + (i >> 1) % 3] + 12, t, dur * 1.5, 0.09); }
    else if (lead && (L >= 2 || i % 2 === 0)) this._note('square', lead, t, dur * 0.8, 0.055 + 0.012 * L);
    if (L >= 2 && i % 4 === 0) this._pad(ch, t, dur * 3.9, 0.07);
    if (L >= 3) this._note('triangle', ch[1 + i % 3] + 24, t + dur / 2, dur * 0.5, 0.06);
    if (L >= 4 && lead) this._note('triangle', lead + 12, t, dur * 0.8, 0.05);
    if (L >= 4 && i % 32 === 0) this._hit(t, 1.1, 0.16, 5200, 'highpass');
  }

  // Wave ride: the same band in a major key, always at least nearly full.
  _wave(i, t, dur, ch, lead) {
    this.level = Math.max(3, this.level);
    this._run(i, t, dur, ch, lead);
  }

  // Drone: a hammering bass, toms and a siren-like tune. Near the end of the chase the drums double.
  _drone(i, t, dur, ch, lead) {
    this._note(this.bassWave, ch[0], t, dur * 0.45, 0.32);
    this._note(this.bassWave, ch[0] + 12, t + dur / 2, dur * 0.4, 0.2);
    if (i % 2 === 0) this._kick(t);
    if (i % 4 === 2) this._hit(t, 0.15, 0.26, 1500);
    if (i % 8 >= 6 || this.fight > 0.6) { this._tom(t, 190 - 12 * (i % 4)); this._tom(t + dur / 2, 170 - 12 * (i % 4)); }
    this._hat(t + dur / 2, 0.06);
    if (lead) {
      this._note('sawtooth', lead, t, dur * 0.85, 0.055);
      if (i >= 16) this._note('square', lead - 12, t, dur * 0.85, 0.04);
    }
    if (this.level >= 3) this._note('square', ch[1 + i % 3] + 12, t + dur / 2, dur * 0.4, 0.03);
  }

  // Kraken: slow and low.
  _kraken(i, t, dur, ch, lead) {
    if (i % 8 === 0) { this._note(this.bassWave, ch[0], t, dur * 6, 0.34, 0.03); this._kick(t); }
    if (i % 8 === 3 || i % 8 === 6) this._tom(t, 150);
    if (i % 8 === 4) { this._kick(t); this._hit(t, 0.3, 0.4, 420, 'lowpass'); }
    if (i % 2 === 1) this._note(this.bassWave, ch[0] + 12, t, dur * 0.5, 0.16);
    if (lead) this._note('sawtooth', lead, t, dur * 1.6, 0.15, 0.02);
  }

  // It is eating the jetty: a pulse and a drum roll that climb as the mouth comes closer.
  _charge(i, t, dur) {
    const h = this.hurry, up = Math.round(h * 7);
    this._note(this.bassWave, 45 + up, t, dur * 0.5, 0.32);
    this._note('sawtooth', 57 + up + (i % 2), t + dur / 2, dur * 0.5, 0.08 + 0.08 * h);
    if (i % 2 === 0) this._kick(t);
    this._hit(t, 0.1, 0.1 + 0.22 * h, 700);
    this._hit(t + dur / 2, 0.1, 0.05 + 0.2 * h, 700);
  }

  // Inside the kraken: no drums, the heartbeat (audio.js) is the pulse. Drips of notes over a low drone.
  _gut(i, t, dur, ch, lead) {
    if (i % 8 === 0) { this._note(this.bassWave, ch[0], t, dur * 7.6, 0.2, 0.2); this._note('triangle', ch[0] + 18, t, dur * 7.6, 0.1, 0.4); }
    if (lead) this._note('triangle', lead, t, dur * 2.2, 0.13);
    if (this.level >= 2 && i % 4 === 2) this._hit(t, 0.08, 0.1, 900);
  }

  // Crashed: the band stops. After two beats only a low pulse is left, waiting for the player's choice.
  _down(i, t, dur) {
    if (i >= 4 && i % 2 === 0) this._note(this.bassWave, 45, t, dur * 0.8, 0.16, 0.02);
  }

  // ---------- instruments ----------
  _env(vol, t, attack, dur) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.bus);
    return g;
  }

  // wave: an oscillator type, or a PeriodicWave.
  _note(wave, midi, t, dur, vol, attack = 0.006) { this._osc(wave, HZ[midi], 0, t, dur, vol, attack); }
  _kick(t) { this._osc('sine', 150, 45, t, 0.14, 0.5, 0.005); }
  _tom(t, hz) { this._osc('triangle', hz * 1.5, hz, t, 0.16, 0.24, 0.005); }
  _osc(wave, hz, to, t, dur, vol, attack) {
    const o = this.ctx.createOscillator();
    if (typeof wave === 'string') o.type = wave; else o.setPeriodicWave(wave);
    o.frequency.setValueAtTime(hz, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(this._env(vol, t, attack, dur));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  _pad(ch, t, dur, vol) { for (let n = 1; n < 4; n++) this._note('triangle', ch[n], t, dur, vol, 0.08); }
  _hat(t, vol) { this._hit(t, 0.035, vol, 8000, 'highpass'); }
  _hit(t, dur, vol, hz, type = 'bandpass') {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter();
    s.buffer = this.noise; s.loop = true;
    f.type = type; f.frequency.value = hz; f.Q.value = 0.7;
    s.connect(f).connect(this._env(vol, t, 0.002, dur));
    s.start(t, Math.random() * 0.8);
    s.stop(t + dur + 0.02);
  }
}
