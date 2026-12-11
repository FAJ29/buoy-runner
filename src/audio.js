// All sound is generated with Web Audio: no audio files, nothing to license.
// Call unlock() from a user gesture (iOS needs that), tick() every frame for the music.

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note number to Hz

// Two-bar loop in A minor, eighth-note steps.
const BASS = [45, 45, 57, 45, 48, 48, 60, 48, 43, 43, 55, 43, 40, 40, 52, 47];
const LEAD = [69, 72, 76, 72, 67, 72, 76, 79, 67, 71, 74, 71, 64, 67, 71, 76];

export class GameAudio {
  constructor(settings) {
    this.s = settings;   // { master, music, sfx, muted } (0..1), shared with the settings screen
    this.ctx = null;
    this.musicOn = false;
    this.energy = 0;      // 0..1, raises tempo and adds the lead line
    this.combo = 0;
    this.lastCoin = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.master = ctx.createGain();
      this.musicBus = ctx.createGain();
      this.sfxBus = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.master.connect(comp).connect(ctx.destination);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.applyLevels();
      // iOS: play a silent buffer inside the gesture to open the audio path.
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, 22050);
      src.connect(ctx.destination);
      src.start(0);
      this.step = 0;
      this.nextStep = ctx.currentTime + 0.1;
    }
    if (this.ctx.state === 'suspended' && !this.paused) this.ctx.resume();
  }

  applyLevels() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.s.muted ? 0 : this.s.master, t, 0.03);
    this.musicBus.gain.setTargetAtTime(this.s.music * 0.45, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(this.s.sfx, t, 0.03);
  }

  setPaused(p) {
    this.paused = p;
    if (!this.ctx) return;
    if (p) this.ctx.suspend();
    else this.ctx.resume();
  }

  // ---------- building blocks ----------
  _tone(freq, dur, { type = 'square', vol = 0.2, to = null, at = 0, attack = 0.005, bus = this.sfxBus } = {}) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  _noise(dur, { vol = 0.3, freq = 1200, to = null, q = 1, type = 'bandpass', at = 0, bus = this.sfxBus } = {}) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  // ---------- sound effects ----------
  jump() { this._tone(320, 0.16, { to: 720, vol: 0.13 }); }
  land() { this._noise(0.08, { freq: 300, vol: 0.12, type: 'lowpass' }); }
  slide() { this._noise(0.3, { freq: 2400, to: 400, vol: 0.18, q: 0.8 }); }
  lane() { this._noise(0.12, { freq: 900, to: 2600, vol: 0.1, q: 1.5 }); }

  coin(now) {
    this.combo = now - this.lastCoin < 0.5 ? Math.min(this.combo + 1, 14) : 0;
    this.lastCoin = now;
    const f = NOTE(84 + this.combo);
    this._tone(f, 0.09, { type: 'square', vol: 0.07 });
    this._tone(f * 1.5, 0.12, { type: 'triangle', vol: 0.06, at: 0.05 });
  }

  power(type) {
    const seq = {
      speed: [60, 64, 67, 72, 76, 79],
      shield: [55, 62, 67, 74],
      magnet: [64, 63, 64, 71, 76],
      double: [72, 76, 72, 79, 84],
    }[type] || [60, 67, 72];
    seq.forEach((n, i) => this._tone(NOTE(n), 0.12, { type: 'square', vol: 0.09, at: i * 0.055 }));
  }

  smash() {
    this._noise(0.35, { freq: 1800, to: 200, vol: 0.35, q: 0.6 });
    this._tone(520, 0.25, { type: 'triangle', to: 130, vol: 0.12 });
  }

  crash() {
    this._noise(0.6, { freq: 900, to: 80, vol: 0.5, type: 'lowpass' });
    this._tone(180, 0.5, { type: 'sawtooth', to: 40, vol: 0.18 });
  }

  near() { this._tone(NOTE(79), 0.08, { vol: 0.08 }); this._tone(NOTE(86), 0.12, { vol: 0.08, at: 0.06 }); }

  milestone() {
    [72, 76, 79, 84].forEach((n, i) => this._tone(NOTE(n), 0.18, { type: 'square', vol: 0.09, at: i * 0.09 }));
  }

  newBest() {
    [67, 72, 76, 79, 76, 79, 84].forEach((n, i) =>
      this._tone(NOTE(n), i === 6 ? 0.5 : 0.14, { type: 'square', vol: 0.1, at: i * 0.11 }));
  }

  horn() {
    this._tone(NOTE(43), 0.9, { type: 'sawtooth', vol: 0.12, attack: 0.05 });
    this._tone(NOTE(46), 0.9, { type: 'sawtooth', vol: 0.09, attack: 0.05 });
    this._tone(NOTE(43), 0.7, { type: 'sawtooth', vol: 0.12, attack: 0.05, at: 1.0 });
  }

  shipHit() {
    this._noise(0.9, { freq: 600, to: 60, vol: 0.55, type: 'lowpass' });
    this._noise(0.7, { freq: 3000, to: 500, vol: 0.25, q: 0.5, at: 0.05 });
  }

  click() { this._tone(NOTE(81), 0.05, { vol: 0.05, type: 'triangle' }); }

  // ---------- music ----------
  startMusic() { this.musicOn = true; }
  stopMusic() { this.musicOn = false; }

  tick() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.musicOn) return;
    const bpm = 108 + 34 * this.energy;
    const stepDur = 60 / bpm / 2;
    if (this.nextStep < ctx.currentTime - 0.2) this.nextStep = ctx.currentTime + 0.05; // after a stall
    while (this.nextStep < ctx.currentTime + 0.15) {
      this._musicStep(this.step % 16, this.nextStep - ctx.currentTime, stepDur);
      this.step++;
      this.nextStep += stepDur;
    }
  }

  _musicStep(i, at, dur) {
    const bus = this.musicBus;
    this._tone(NOTE(BASS[i]), dur * 0.9, { type: 'triangle', vol: 0.32, at, bus });
    if (i % 4 === 0) this._tone(150, 0.14, { type: 'sine', to: 45, vol: 0.55, at, bus });            // kick
    if (i % 4 === 2) this._noise(0.12, { freq: 1800, vol: 0.22, q: 0.7, at, bus });                  // snare
    this._noise(0.035, { freq: 8000, vol: i % 2 ? 0.05 : 0.08, type: 'highpass', at, bus });          // hat
    if (this.energy > 0.15 && (i % 2 === 0 || this.energy > 0.6)) {
      this._tone(NOTE(LEAD[i]), dur * 0.8, { type: 'square', vol: 0.05 + 0.04 * this.energy, at, bus });
    }
  }
}
