// All sound is generated with Web Audio: no audio files, nothing to license.
// Call unlock() from a user gesture (iOS needs that), tick() every frame for the music.

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note number to Hz

// Two-bar loop in A minor, eighth-note steps.
const BASS = [45, 45, 57, 45, 48, 48, 60, 48, 43, 43, 55, 43, 40, 40, 52, 47];
const LEAD = [69, 72, 76, 72, 67, 72, 76, 79, 67, 71, 74, 71, 64, 67, 71, 76];

// Menu track: a calm four-bar loop in C major (C, Am, F, G), eighth-note steps at 84 bpm.
const MENU_CHORDS = [[48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59]];
const MENU_ARP = [0, 2, 3, 1, 2, 3, 2, 1];
const MENU_MELODY = [76, null, 79, null, 76, 74, 72, null, 72, null, 76, null, 74, null, 69, null,
  69, null, 72, null, 74, 72, 69, null, 67, null, 71, 74, 79, null, 74, null];
const FADE = 1.2;

// Ambience per zone: the filter on the looping noise (type, frequency, Q), its level, a soft hum.
const AMB = {
  open:    { type: 'lowpass', f: 520, q: 0.5, v: 0.10, swell: 1, rate: 0.6 },
  coast:   { type: 'lowpass', f: 700, q: 0.5, v: 0.12, swell: 1, rate: 0.8 },
  solar:   { type: 'lowpass', f: 560, q: 0.5, v: 0.09, swell: 1, rate: 0.5 },
  wind:    { type: 'bandpass', f: 800, q: 0.6, v: 0.13, swell: 1, rate: 1.3 },
  harbour: { type: 'lowpass', f: 420, q: 0.5, v: 0.08, swell: 1, rate: 0.6, hum: 98, humV: 0.03 },
  oil:     { type: 'lowpass', f: 340, q: 0.6, v: 0.08, swell: 1, rate: 0.5, hum: 73, humV: 0.05 },
  ice:     { type: 'bandpass', f: 2300, q: 1.8, v: 0.06, swell: 1, rate: 1.7 },
  deep:    { type: 'lowpass', f: 260, q: 0.7, v: 0.12, swell: 1, rate: 0.35, hum: 110, humV: 0.02 },
  under:   { type: 'lowpass', f: 330, q: 0.8, v: 0.16, swell: 1, rate: 0.3, hum: 82, humV: 0.03 },
  gut:     { type: 'lowpass', f: 210, q: 1.0, v: 0.14, swell: 1, rate: 1.2, hum: 65, humV: 0.04 },
};   // seconds for the crossfade between the menu and run tracks

export class GameAudio {
  constructor(settings) {
    this.s = settings;   // { master, music, sfx, muted } (0..1), shared with the settings screen
    this.ctx = null;
    this.musicOn = false;
    this.energy = 0;      // 0..1, raises tempo and adds the lead line
    this.combo = 0;
    this.lastCoin = 0;
  }

  // True once the browser lets sound play (after the first tap).
  get running() { return !!this.ctx && this.ctx.state === 'running'; }

  unlock() {
    // iOS: Web Audio follows the ring/silent switch unless the page says it is media playback
    // (Safari 17+). Without this, a phone on silent stays quiet even after the first tap.
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) { /* older Safari */ }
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
      // Everything passes one low-pass "ear": open on the surface, closed down under the sea.
      this.ear = ctx.createBiquadFilter();
      this.ear.type = 'lowpass'; this.ear.frequency.value = 20000; this.ear.Q.value = 0.7;
      this.master.connect(this.ear).connect(comp).connect(ctx.destination);
      this.canPan = typeof ctx.createStereoPanner === 'function';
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
      this._buildAmbience();
      this.tracks = {};
      for (const name of ['menu', 'run']) {
        const bus = ctx.createGain();
        bus.gain.value = name === this.want ? 1 : 0;
        bus.connect(this.musicBus);
        this.tracks[name] = { bus, step: 0, next: ctx.currentTime + 0.1, until: name === this.want ? Infinity : 0 };
      }
    }
    // iOS reports 'interrupted' after a call or the app going to the background; resume that too.
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed' && !this.paused) this.ctx.resume().catch(() => {});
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
    if (p) this.ctx.suspend().catch(() => {});
    else this.ctx.resume().catch(() => {});
  }

  // ---------- building blocks ----------
  // pan: -1 left .. 1 right, so a sound comes from the lane it happens in.
  _out(bus, pan) {
    if (!pan || !this.canPan) return bus;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    p.connect(bus);
    return p;
  }

  _tone(freq, dur, { type = 'square', vol = 0.2, to = null, at = 0, attack = 0.005, bus = this.sfxBus, pan = 0 } = {}) {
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
    o.connect(g).connect(this._out(bus, pan));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  _noise(dur, { vol = 0.3, freq = 1200, to = null, q = 1, type = 'bandpass', at = 0, bus = this.sfxBus, pan = 0 } = {}) {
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
    src.connect(f).connect(g).connect(this._out(bus, pan));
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

  flow(level) { this._tone(NOTE(72 + level * 3), 0.1, { vol: 0.09, type: 'triangle' }); this._tone(NOTE(79 + level * 3), 0.16, { vol: 0.08, at: 0.07, type: 'triangle' }); }
  splash(big, pan = 0) {
    this._noise(big ? 1.1 : 0.25, { freq: big ? 1800 : 2600, to: 300, vol: big ? 0.32 : 0.07, q: 0.6, pan });
    if (big) this._tone(70, 0.9, { to: 38, vol: 0.2, type: 'sine' });
  }
  whale() { this._tone(180, 1.4, { to: 420, vol: 0.1, type: 'sine' }); this._tone(420, 1.0, { to: 240, vol: 0.08, type: 'sine', at: 0.9 }); }
  near() { this._tone(NOTE(79), 0.08, { vol: 0.08 }); this._tone(NOTE(86), 0.12, { vol: 0.08, at: 0.06 }); }

  milestone() {
    [72, 76, 79, 84].forEach((n, i) => this._tone(NOTE(n), 0.18, { type: 'square', vol: 0.09, at: i * 0.09 }));
  }

  newBest() {
    [67, 72, 76, 79, 76, 79, 84].forEach((n, i) =>
      this._tone(NOTE(n), i === 6 ? 0.5 : 0.14, { type: 'square', vol: 0.1, at: i * 0.11 }));
  }

  horn(pan = 0) {
    this._tone(NOTE(43), 0.9, { type: 'sawtooth', vol: 0.12, attack: 0.05, pan });
    this._tone(NOTE(46), 0.9, { type: 'sawtooth', vol: 0.09, attack: 0.05, pan });
    this._tone(NOTE(43), 0.7, { type: 'sawtooth', vol: 0.12, attack: 0.05, at: 1.0, pan });
  }

  shipHit(pan = 0) {
    this._noise(0.9, { freq: 600, to: 60, vol: 0.55, type: 'lowpass', pan: pan * 0.5 });
    this._noise(0.7, { freq: 3000, to: 500, vol: 0.25, q: 0.5, at: 0.05, pan });
  }

  thunder(pan = 0) {
    this._noise(0.25, { freq: 3500, to: 900, vol: 0.4, q: 0.5, pan });
    this._noise(1.6, { freq: 400, to: 60, vol: 0.6, type: 'lowpass', at: 0.08 });
  }

  gulls() {
    [0, 0.18, 0.5].forEach((at, i) => this._tone(1400 - i * 150, 0.16, { type: 'sawtooth', to: 900, vol: 0.05, at }));
  }

  // An obstacle rushing past in the next lane.
  pass(pan, big) { this._noise(big ? 0.4 : 0.22, { freq: big ? 500 : 900, to: big ? 1600 : 2600, vol: big ? 0.09 : 0.05, q: 0.9, pan }); }
  // Acid hitting the bridge: a hiss and a drip.
  hiss(pan) { this._noise(0.7, { freq: 5000, to: 2500, vol: 0.1, q: 0.6, pan }); this._tone(900, 0.12, { to: 300, vol: 0.06, type: 'sine', pan }); }

  // ---------- ambience ----------
  // One looping noise through a filter, and a soft hum, set per zone; small sounds on top (bubbles,
  // a heartbeat inside the kraken, a clank on the oil field). Built once, never rebuilt in a run.
  _buildAmbience() {
    const ctx = this.ctx;
    this.amb = ctx.createGain(); this.amb.gain.value = 0; this.amb.connect(this.sfxBus);
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    this.ambF = ctx.createBiquadFilter(); this.ambF.type = 'lowpass'; this.ambF.frequency.value = 500; this.ambF.Q.value = 0.5;
    this.ambG = ctx.createGain(); this.ambG.gain.value = 0;
    src.connect(this.ambF).connect(this.ambG).connect(this.amb);
    src.start();
    const hum = ctx.createOscillator(); hum.type = 'triangle'; hum.frequency.value = 98;
    this.humG = ctx.createGain(); this.humG.gain.value = 0;
    hum.connect(this.humG).connect(this.amb);
    hum.start();
    this.hum = hum;
    this.ambZone = null; this.ambT = 0; this.ambNext = 0; this.ear0 = 20000;
  }

  // zone: scenery zone name, or 'under' / 'gut'. on: false in menus (quieter). Call every frame.
  ambience(zone, under, gut, on, t) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.amb) return;
    const now = ctx.currentTime;
    const key = gut > 0.5 ? 'gut' : under > 0.5 ? 'under' : AMB[zone] ? zone : 'open';
    const z = AMB[key];
    if (key !== this.ambZone) {
      this.ambZone = key;
      this.ambF.type = z.type;
      this.ambF.frequency.setTargetAtTime(z.f, now, 0.6);
      this.ambF.Q.setTargetAtTime(z.q, now, 0.6);
      this.hum.frequency.setTargetAtTime(z.hum || 98, now, 0.8);
      this.humG.gain.setTargetAtTime(z.humV || 0, now, 0.8);
    }
    // Only on a change: a call per frame gives the sound thread 60 automation events a second to work through.
    if (on !== this.ambOn) { this.ambOn = on; this.amb.gain.setTargetAtTime(on ? 1 : 0.5, now, 0.5); }
    // The sea breathes: the wash swells and falls; wind comes in gusts.
    if (now > this.ambT) {
      this.ambT = now + 0.25;
      const swell = z.swell ? 0.55 + 0.45 * Math.sin(t * (z.rate || 0.7)) * Math.sin(t * 0.23 + 1) : 1;
      this.ambG.gain.setTargetAtTime(z.v * swell, now, 0.3);
    }
    // The ear: muffled under the sea, a little less inside the kraken.
    const shut = Math.max(under, gut * 0.75);
    const ear = 20000 * Math.pow(650 / 20000, shut);
    if (Math.abs(ear - this.ear0) > this.ear0 * 0.05) { this.ear0 = ear; this.ear.frequency.setTargetAtTime(ear, now, 0.08); }
    // Small sounds now and then.
    if (on && now > this.ambNext) {
      if (key === 'gut') {
        this.ambNext = now + 0.95;
        this._tone(68, 0.16, { type: 'sine', to: 42, vol: 0.32, bus: this.amb });
        this._noise(0.1, { freq: 160, vol: 0.18, type: 'lowpass', bus: this.amb });
        this._tone(62, 0.16, { type: 'sine', to: 40, vol: 0.22, at: 0.26, bus: this.amb });
      } else if (key === 'under') {
        this.ambNext = now + 0.25 + Math.random() * 0.6;
        this._tone(500 + Math.random() * 700, 0.07, { type: 'sine', to: 1400 + Math.random() * 900, vol: 0.035, pan: Math.random() * 1.6 - 0.8, bus: this.amb });
      } else if (key === 'oil' || key === 'harbour') {
        this.ambNext = now + 2.5 + Math.random() * 4;
        this._tone(key === 'oil' ? 260 : 190, 0.5, { type: 'triangle', to: key === 'oil' ? 230 : 170, vol: 0.03, pan: Math.random() > 0.5 ? 0.7 : -0.7, bus: this.amb });
      } else if (key === 'ice') {
        this.ambNext = now + 3 + Math.random() * 5;
        this._noise(0.35, { freq: 3200, to: 900, vol: 0.05, q: 2, pan: Math.random() * 1.6 - 0.8, bus: this.amb });     // ice cracking far off
      } else this.ambNext = now + 5;
    }
  }

  click() { this._tone(NOTE(81), 0.05, { vol: 0.05, type: 'triangle' }); }

  // ---------- music ----------
  // track: 'menu' or 'run'. Switching crossfades; the run track restarts from its first beat.
  startMusic(track = 'run') {
    this.musicOn = true;
    if (this.want === track) return;
    this.want = track;
    const ctx = this.ctx;
    if (!ctx || !this.tracks) return;
    const t = ctx.currentTime;
    for (const [name, tr] of Object.entries(this.tracks)) {
      tr.bus.gain.cancelScheduledValues(t);
      tr.bus.gain.setValueAtTime(tr.bus.gain.value, t);
      if (name === track) {
        tr.bus.gain.linearRampToValueAtTime(1, t + FADE);
        if (tr.until < t) { tr.step = 0; tr.next = t + 0.05; }
        tr.until = Infinity;
      } else {
        tr.bus.gain.linearRampToValueAtTime(0, t + FADE);
        tr.until = Math.min(tr.until, t + FADE);
      }
    }
  }
  stopMusic() {
    this.musicOn = false;
    this.want = null;
    if (this.tracks) for (const tr of Object.values(this.tracks)) { tr.until = 0; tr.bus.gain.cancelScheduledValues(0); tr.bus.gain.value = 0; }
  }

  tick() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.musicOn || !this.tracks) return;
    const now = ctx.currentTime;
    for (const name in this.tracks) {       // for..in: no array of entries made every frame
      const tr = this.tracks[name];
      if (tr.until <= now) continue;
      const stepDur = name === 'run' ? 60 / (108 + 34 * this.energy) / 2 : 60 / 84 / 2;
      if (tr.next < now - 0.2) tr.next = now + 0.05; // after a stall
      while (tr.next < now + 0.15 && tr.next < tr.until) {
        if (name === 'run') this._musicStep(tr.step % 16, tr.next - now, stepDur, tr.bus);
        else this._menuStep(tr.step % 32, tr.next - now, stepDur, tr.bus);
        tr.step++;
        tr.next += stepDur;
      }
    }
  }

  // Kept in the 130 Hz to 2 kHz range that phone speakers actually play, and never silent for a
  // whole step, so it does not seem to cut in and out on a phone.
  _menuStep(i, at, dur, bus) {
    const chord = MENU_CHORDS[Math.floor(i / 8)];
    if (i % 8 === 0) {
      this._tone(NOTE(chord[0]), dur * 7.5, { type: 'triangle', vol: 0.26, at, attack: 0.04, bus });            // bass, an octave up
      for (const n of chord.slice(1)) this._tone(NOTE(n), dur * 7.8, { type: 'triangle', vol: 0.06, at, attack: 0.5, bus });  // pad
      this._noise(dur * 8, { freq: 700, to: 300, vol: 0.06, type: 'lowpass', at, bus });                        // a wave washing in
    }
    if (i % 4 === 2) this._tone(NOTE(chord[0]), dur * 1.5, { type: 'triangle', vol: 0.16, at, bus });
    this._tone(NOTE(chord[MENU_ARP[i % 8]] + 12), dur * 1.4, { type: 'square', vol: 0.045, at, bus });       // plucky arpeggio
    if (i % 4 === 2) this._noise(0.08, { freq: 2200, vol: 0.06, q: 0.8, at, bus });                             // soft clap
    if (i % 2 === 1) this._noise(0.05, { freq: 6000, vol: 0.04, type: 'highpass', at, bus });                  // shaker
    const m = MENU_MELODY[i];
    if (m) this._tone(NOTE(m), dur * 1.8, { type: 'triangle', vol: 0.17, at, attack: 0.02, bus });
  }

  _musicStep(i, at, dur, bus) {
    this._tone(NOTE(BASS[i]), dur * 0.9, { type: 'triangle', vol: 0.32, at, bus });
    if (i % 4 === 0) this._tone(150, 0.14, { type: 'sine', to: 45, vol: 0.55, at, bus });            // kick
    if (i % 4 === 2) this._noise(0.12, { freq: 1800, vol: 0.22, q: 0.7, at, bus });                  // snare
    this._noise(0.035, { freq: 8000, vol: i % 2 ? 0.05 : 0.08, type: 'highpass', at, bus });          // hat
    if (this.energy > 0.15 && (i % 2 === 0 || this.energy > 0.6)) {
      this._tone(NOTE(LEAD[i]), dur * 0.8, { type: 'square', vol: 0.05 + 0.04 * this.energy, at, bus });
    }
  }
}
