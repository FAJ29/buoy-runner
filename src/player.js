// Buoy Bot: movement, hitbox, procedural animation and power-up effects.
// The GLB faces +Z; it is turned around so it runs toward -Z. A body yaw of 0
// therefore faces the menu camera (in front), and a yaw of PI faces the chase camera.
import * as THREE from 'three';
import { LANES, PHYS, SKINS, POWERS } from './config.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const TAU = Math.PI * 2;

// One-shot body animations. Each only changes how the bot looks, never its hitbox or lane.
const ACTS = {
  intro: 1.5,      // face the camera, wave, spin round
  spin: 0.45,      // power-up: full turn, glancing at the camera halfway
  look: 1.0,       // near miss: look back over a shoulder, hold, turn back
  wave: 1.2,       // menu idle
  flip: 0.55,      // jump: full turn in the air, so the visor faces the camera halfway
  glance: 0.9,     // running: look back at the camera and wave
};
const ROLL_C = 0.72;  // body centre height the roll turns around

export class Player {
  constructor(scene, gltfScene, quality) {
    this.root = new THREE.Group();
    this.squash = new THREE.Group();
    this.root.add(this.squash);
    // The roller turns the body around its middle (for the roll); at rest it changes nothing.
    this.roller = new THREE.Group();
    this.roller.position.y = ROLL_C;
    this.squash.add(this.roller);
    this.model = gltfScene;
    this.model.rotation.y = Math.PI;
    this.model.position.y = -ROLL_C;
    this.roller.add(this.model);
    scene.add(this.root);
    this.model.traverse((o) => {
      if (o.isMesh) o.castShadow = !o.material.transparent;
    });

    this.skins = {};
    for (const s of SKINS) this.skins[s] = this.model.getObjectByName('Skin_' + s);
    const pivot = (n) => {
      const o = this.model.getObjectByName(n);
      if (!o) console.warn('Buoy Bot: missing part', n);
      return o ? { o, rest: o.rotation.clone(), scale: o.scale.clone() } : null;
    };
    this.hipL = pivot('Hip_L');
    this.hipR = pivot('Hip_R');
    this.armL = pivot('ArmPivot_L');
    this.armR = pivot('ArmPivot_R');
    this.beacon = pivot('Beacon');
    this.lamp = pivot('BeaconLamp');
    this.visorBar = pivot('VisorBar');

    this._buildEffects();
    this.box = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
    this.reset();
  }

  _buildEffects() {
    const fx = (this.fx = {});
    const add = (o) => { this.root.add(o); o.visible = false; return o; };

    fx.shield = add(new THREE.Group());
    fx.shield.add(new THREE.Mesh(
      new THREE.SphereGeometry(1.25, 24, 16),
      new THREE.MeshBasicMaterial({ color: POWERS.shield.color, transparent: true, opacity: 0.2,
        depthWrite: false, blending: THREE.AdditiveBlending }),
    ));
    fx.shield.add(new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.28, 1),
      new THREE.MeshBasicMaterial({ color: '#9fe3ff', wireframe: true, transparent: true, opacity: 0.45, depthWrite: false }),
    ));
    fx.shield.position.y = 0.85;

    fx.magnet = add(new THREE.Group());
    for (const [i, c] of [[0, POWERS.magnet.color], [1, '#7a5cff']]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05 + i * 0.12, 0.04, 6, 40), new THREE.MeshBasicMaterial({ color: c }));
      ring.rotation.x = Math.PI / 2;
      fx.magnet.add(ring);
    }
    fx.magnet.position.y = 0.75;

    fx.double = add(new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.25, 40),
      new THREE.MeshBasicMaterial({ color: POWERS.double.color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
    ));
    fx.double.rotation.x = -Math.PI / 2;
    fx.double.position.y = 0.03;

    const n = 36;
    this.streaks = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = 1.3 + Math.random() * 2.2;
      this.streaks.push({ x: Math.cos(a) * r, y: 0.9 + Math.sin(a) * r * 0.7, z: -Math.random() * 14, len: 1 + Math.random() * 2 });
    }
    fx.speed = add(new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)),
      new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }),
    ));
    fx.speed.frustumCulled = false;

    // Dizzy stars circling the beacon.
    fx.stars = add(new THREE.Group());
    const starMat = new THREE.MeshBasicMaterial({ color: '#ffe14d' });
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), starMat);
      fx.stars.add(s);
    }
    fx.stars.position.y = 1.85;
  }

  // Shop cosmetic: colour of the beacon lamp. Materials are cloned so nothing else changes colour.
  setBeacon(color) {
    if (!this.lamp) return;
    this.lamp.o.traverse((m) => {
      if (!m.isMesh) return;
      if (!m.userData.ownMat) { m.material = m.material.clone(); m.userData.ownMat = true; }
      m.material.color?.set(color);
      if (m.material.emissive) m.material.emissive.set(color);
    });
  }

  setSkin(name) {
    for (const [k, o] of Object.entries(this.skins)) if (o) o.visible = k === name;
  }

  reset() {
    this.lane = 1;
    this.x = 0; this.y = 0; this.z = 0; this.vy = 0;
    this.ground = 0;           // height of the surface under the bot (a wave ride lifts it)
    this.rising = false;       // on the way up from under the jetty: through the deck, not onto it
    this.gravK = 1;            // gravity until the next landing (the launch from under the jetty sets it)
    this.laneMin = 0; this.laneMax = 2;       // lanes there are here (the tow has two: fork.js)
    this.lx = 0;               // x within the lanes; x = lx + off
    this.off = 0; this.turn = 0;              // side shift of the way it is on, and how steeply that way veers
    this.grounded = true;
    this.sliding = 0;
    this.jumpBuffer = 0;
    this.phase = 0;
    this.land = 0;
    this.stretch = 0;
    this.dead = false;
    this.act = null;
    this.actT = 0;
    this.yaw = 0;
    this.pulse = 0;
    this.blinkIn = 2 + Math.random() * 3;
    this.blink = 0;
    this.idleWaveIn = 3;
    this.root.rotation.set(0, 0, 0);
    this.root.position.set(0, 0, 0);
    this.squash.scale.set(1, 1, 1);
    this.squash.position.set(0, 0, 0);
    this.squash.rotation.set(0, 0, 0);
    this.roller.rotation.set(0, 0, 0);
    this.slideStyle = 'slide';
    this.rollA = 0;
    this.jumps = 0;
    this.glanceIn = 9 + Math.random() * 6;
    // Reactions the game sets each frame: what to look at (world x, z, seconds left), wind and surf.
    this.look = { on: 0, x: 0, z: 0 };
    this.react = { wind: 0, surf: 0 };
    this.lookK = 0;
    if (this.visorBar) this.visorBar.o.visible = true;
    this._updateBox();
  }

  play(act, opts = {}) {
    this.act = act;
    this.actT = 0;
    this.actOpts = opts;
  }

  pulseBeacon() { this.pulse = 1; }

  move(dir) {
    const lane = clamp(this.lane + dir, this.laneMin, this.laneMax);
    if (lane === this.lane) return false;
    this.lane = lane;
    return true;
  }

  jump() {
    if (this.grounded) {
      this.vy = PHYS.jumpV;
      this.grounded = false;
      this.sliding = 0;
      this.stretch = 0.16;
      // Every third jump or so, a full turn in the air shows the face to the camera.
      if (!this.act && ++this.jumps % 3 === 0) this.play('flip');
      return true;
    }
    this.jumpBuffer = 0.15;
    return false;
  }

  slide() {
    if (!this.grounded) this.vy = Math.min(this.vy, -PHYS.jumpV * 1.2); // fast drop
    if (!(this.sliding > 0)) this.slideStyle = Math.random() < 0.5 ? 'slide' : 'roll';   // looks only; hitbox is the same
    if (this.act === 'flip' || this.act === 'glance') this.act = null;
    this.sliding = PHYS.slideTime;
  }

  _updateBox() {
    const b = this.box;
    const h = this.sliding > 0 && this.grounded ? PHYS.slideH : PHYS.standH;
    b.minX = this.x - PHYS.halfW; b.maxX = this.x + PHYS.halfW;
    b.minY = this.y; b.maxY = this.y + h;
    b.minZ = this.z - PHYS.halfD; b.maxZ = this.z + PHYS.halfD;
  }

  // mode: 'run' | 'idle' | 'intro' | 'dead' | 'dizzy' | 'celebrate'. Returns true on landing.
  update(dt, speed, mode, powers, t) {
    let landed = false;
    if (mode === 'run') {
      this.lx = damp(this.lx, LANES[this.lane], PHYS.laneSnap, dt);
      this.x = this.lx + this.off;
      if (!this.grounded) {
        this.vy -= PHYS.gravity * this.gravK * dt;
        this.y += this.vy * dt;
        if (this.vy <= 0) this.rising = false;
        if (this.y <= this.ground && !this.rising) {
          this.y = this.ground; this.vy = 0; this.gravK = 1; this.grounded = true; this.land = 0.12; landed = true;
          if (this.jumpBuffer > 0) { this.jumpBuffer = 0; this.jump(); }
        }
      }
      this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
      if (this.grounded) { this.y = this.ground; this.sliding = Math.max(0, this.sliding - dt); }
      this.phase += dt * (6 + speed * 0.32);
    } else if (this.y > this.ground) {
      this.vy -= PHYS.gravity * dt;
      this.y = Math.max(this.ground, this.y + this.vy * dt);
      if (this.y === this.ground) this.vy = 0;
    }
    this.land = Math.max(0, this.land - dt);
    this.stretch = Math.max(0, this.stretch - dt);
    this.pulse = Math.max(0, this.pulse - dt * 3);
    if (this.act) {
      this.actT += dt;
      if (this.actT >= (ACTS[this.act] || 0)) {
        this.act = null;
        this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)); // a full turn ends where it began
      }
    }
    this.root.position.set(this.x, this.y, this.z);
    this._animate(dt, mode, speed, t);
    this._effects(dt, speed, powers, t, mode);
    this._updateBox();
    return landed;
  }

  _animate(dt, mode, speed, t) {
    const s = Math.sin(this.phase);
    // One pose object, reset every frame instead of made new.
    const p = this._pose || (this._pose = {});
    p.legL = 0; p.legR = 0; p.swingL = 0; p.swingR = 0; p.liftL = 0; p.liftR = 0; p.bob = 0;
    p.sx = 1; p.sy = 1; p.tilt = 0; p.lean = 0; p.yaw = 0;

    if (mode === 'idle') {
      p.bob = Math.sin(t * 2) * 0.04;
      p.liftL = p.liftR = 0.1 + Math.sin(t * 2) * 0.08;
      p.yaw = Math.sin(t * 0.7) * 0.45;                   // looking around
      p.tilt = Math.sin(t * 0.9) * 0.05;
      this.idleWaveIn -= dt;
      if (this.idleWaveIn <= 0 && !this.act) { this.play('wave'); this.idleWaveIn = 5 + Math.random() * 3; }
    } else if (mode === 'run' || mode === 'intro') {
      const pump = 0.35 + 0.45 * clamp((speed - 10) / 25, 0, 1);  // arms pump harder when fast
      if (!this.grounded) {
        p.legL = p.legR = -0.6; p.liftL = p.liftR = 0.7; p.lean = -0.1;
      } else if (this.sliding > 0 && this.slideStyle === 'slide') {
        // Feet-first slide: lying back along the deck, legs out front, arms up for balance.
        p.lean = -1.2; p.legL = p.legR = -1.1; p.liftL = p.liftR = 1.2; p.sy = 0.95;
      } else if (this.sliding > 0) {
        // Tucked forward roll.
        p.sx = p.sy = 0.5; p.legL = p.legR = -1.3; p.liftL = p.liftR = -0.3; p.swingL = p.swingR = -0.8;
      } else if (mode === 'run') {
        p.legL = s * 0.75; p.legR = -s * 0.75;
        p.swingL = p.swingR = s * pump;
        p.bob = Math.abs(Math.cos(this.phase)) * 0.07;
        p.lean = 0.06 + 0.06 * clamp((speed - 10) / 25, 0, 1);
      }
      if (this.stretch > 0) { p.sy = 1.18; p.sx = 0.9; }
      if (this.land > 0) { p.sy = Math.min(p.sy, 0.84); p.sx = Math.max(p.sx, 1.1); }
      if (mode === 'run' && this.grounded && !(this.sliding > 0) && !this.act) {
        this.glanceIn -= dt;
        if (this.glanceIn <= 0) { this.play('glance'); this.glanceIn = 10 + Math.random() * 8; }
      }
      const laneOff = LANES[this.lane] - this.lx;
      p.tilt = laneOff * -0.2;                            // lean into lane changes
      if (this.grounded && !(this.sliding > 0)) { p.liftL += Math.max(0, laneOff) * 0.45; p.liftR += Math.max(0, -laneOff) * 0.45; }   // outside arm swings out
      p.yaw = laneOff * -0.18 - Math.atan(this.turn);
      const r = this.react;
      if (mode === 'run' && this.grounded && !(this.sliding > 0)) {
        const w = r.surf;
        if (w > 0.02) {
          // Riding the wave: surf stance, knees bent, arms out for balance, swaying with the crest.
          p.liftL += (1.05 + Math.sin(t * 2.3) * 0.12 - p.liftL) * w; p.liftR += (1.05 - Math.sin(t * 2.3) * 0.12 - p.liftR) * w;
          p.swingL *= 1 - w; p.swingR *= 1 - w;
          p.legL = p.legL * (1 - w) - 0.4 * w; p.legR = p.legR * (1 - w) - 0.2 * w;
          p.tilt += Math.sin(t * 1.7) * 0.14 * w; p.yaw += 0.45 * w; p.bob *= 1 - w; p.lean += 0.08 * w;
        }
        p.tilt += r.wind * 0.22;                          // lean into the wind (or the current)
      }
    } else if (mode === 'dizzy') {
      p.tilt = Math.sin(t * 4.2) * 0.16;
      p.lean = Math.cos(t * 3.1) * 0.08;
      p.yaw = Math.sin(t * 1.7) * 0.25;
      p.liftL = -0.25 + Math.sin(t * 4) * 0.15;
      p.liftR = -0.25 + Math.cos(t * 4) * 0.15;
      p.legL = Math.sin(t * 4.2) * 0.15; p.legR = -p.legL;
    } else if (mode === 'celebrate') {
      const hop = Math.abs(Math.sin(t * 5));
      p.bob = hop * 0.55;
      p.liftL = p.liftR = 1.35 + Math.sin(t * 14) * 0.2;
      p.legL = p.legR = -0.4 * hop;
      p.sy = 1 + (hop - 0.5) * 0.12;
    }

    // One-shot actions on top of the base pose.
    if (this.act) {
      const u = this.actT / ACTS[this.act];
      if (this.act === 'intro') {
        if (this.actT < 0.75) {                            // wave at the camera
          p.yaw = 0;
          p.liftR = 1.35 + Math.sin(this.actT * 20) * 0.35;
          p.liftL = 0.15;
          p.bob = Math.abs(Math.sin(this.actT * 8)) * 0.08;
          p.legL = p.legR = 0; p.swingL = p.swingR = 0;
        } else {                                           // then spin round to face the track
          const k = smooth((this.actT - 0.75) / 0.6);
          p.yaw = k * TAU;
          p.liftL = p.liftR = 0.6 * (1 - k);
          p.bob = Math.sin(k * Math.PI) * 0.25;
        }
      } else if (this.act === 'spin') {
        p.yaw += smooth(u) * TAU;
        p.liftL = p.liftR = 0.9;
      } else if (this.act === 'look') {
        // Turn most of the way round (the visor faces the chase camera), hold ~0.35 s, turn back.
        const k = u < 0.3 ? smooth(u / 0.3) : u < 0.65 ? 1 : smooth((1 - u) / 0.35);
        p.yaw += (this.actOpts.side || 1) * 2.8 * k;
      } else if (this.act === 'flip') {
        p.yaw += smooth(u) * TAU;
        p.liftL = p.liftR = 1.1;
      } else if (this.act === 'glance') {
        // Turn to the camera, a quick wave, turn back.
        const k = u < 0.25 ? smooth(u / 0.25) : u < 0.75 ? 1 : smooth((1 - u) / 0.25);
        p.yaw += Math.PI * 0.85 * k;
        if (u > 0.25 && u < 0.75) p.liftR = 1.35 + Math.sin(this.actT * 22) * 0.35;
      } else if (this.act === 'wave') {
        p.liftR = 1.35 + Math.sin(this.actT * 18) * 0.35;
        p.yaw *= 1 - Math.sin(Math.PI * u);              // turn to face the camera while waving
      }
    }
    // Turn the visor towards something worth seeing (a whale, the kraken, the drone, a ship's horn).
    this.lookK = damp(this.lookK, this.look.on > 0 && !this.act && mode === 'run' && !(this.sliding > 0) ? 1 : 0, 6, dt);
    if (this.lookK > 0.01) {
      const ahead = this.z - this.look.z, dx = this.look.x - this.x;
      p.yaw += clamp(-Math.atan2(dx, Math.max(ahead, 2)), -1.1, 1.1) * this.lookK;
    }
    this.look.on = Math.max(0, this.look.on - dt);
    const yawTarget = p.yaw;

    const k = 18;
    const sq = this.squash;
    sq.scale.x = sq.scale.z = damp(sq.scale.x, p.sx, k, dt);
    sq.scale.y = damp(sq.scale.y, p.sy, k, dt);
    sq.position.y = damp(sq.position.y, p.bob, k, dt);
    if (mode !== 'dead') {
      const fast = this.sliding > 0 || Math.abs(sq.rotation.x) > 0.5 ? 22 : 10;   // drop into and out of the slide quickly
      sq.rotation.z = damp(sq.rotation.z, p.tilt, 10, dt);
      sq.rotation.x = damp(sq.rotation.x, -p.lean, fast, dt);
    }
    // Roll: spin forward around the body's middle; afterwards settle on the nearest upright turn.
    if (mode === 'run' && this.sliding > 0 && this.grounded && this.slideStyle === 'roll') {
      this.rollA -= dt * (9 + speed * 0.25);
    } else {
      const rest = Math.round(this.rollA / TAU) * TAU;
      this.rollA = damp(this.rollA, rest, 16, dt);
    }
    this.roller.rotation.x = this.rollA;
    // Spins must not be smoothed away, so yaw follows the target directly during actions.
    this.yaw = this.act === 'spin' || this.act === 'intro' || this.act === 'flip' ? yawTarget : damp(this.yaw, yawTarget, 10, dt);
    this.model.rotation.y = Math.PI + this.yaw;

    const set = (q, axis, v) => { if (q) q.o.rotation[axis] = damp(q.o.rotation[axis], q.rest[axis] + v, k, dt); };
    set(this.hipL, 'x', p.legL);
    set(this.hipR, 'x', p.legR);
    set(this.armL, 'y', p.swingL);
    set(this.armR, 'y', p.swingR);
    set(this.armL, 'z', p.liftL);
    set(this.armR, 'z', -p.liftR);
    if (this.beacon) {
      // The beacon lags behind the body: it tips away from a lane change and back on a jump.
      const laneLag = mode === 'run' ? LANES[this.lane] - this.lx : 0;
      this.beacon.o.rotation.y = this.beacon.rest.y + t * 2.5;
      this.beacon.o.rotation.z = damp(this.beacon.o.rotation.z, this.beacon.rest.z + clamp(laneLag * 0.45, -0.6, 0.6), 9, dt);
      this.beacon.o.rotation.x = damp(this.beacon.o.rotation.x, this.beacon.rest.x + clamp(this.vy * 0.035, -0.45, 0.45), 9, dt);
    }
    if (this.lamp) this.lamp.o.scale.setScalar(1 + this.pulse * 0.7);

    // Visor: blink every few seconds; flicker when dizzy.
    if (this.visorBar) {
      this.blinkIn -= dt;
      if (this.blinkIn <= 0) { this.blink = 0.14; this.blinkIn = 2.5 + Math.random() * 3.5; }
      this.blink = Math.max(0, this.blink - dt);
      this.visorBar.o.scale.y = this.visorBar.scale.y * (this.blink > 0 ? 0.15 : 1);
      this.visorBar.o.visible = mode === 'dizzy' ? Math.sin(t * 23) + Math.sin(t * 37) > -0.6 : true;
    }
  }

  _effects(dt, speed, powers, t, mode) {
    const fx = this.fx;
    const blink = (left) => left > 2 || Math.sin(t * 20) > 0; // flash in the last 2 s
    fx.shield.visible = powers.shield > 0 && blink(powers.shield);
    fx.shield.scale.setScalar(1 + Math.sin(t * 6) * 0.04);
    fx.shield.rotation.y = t * 0.8;
    fx.magnet.visible = powers.magnet > 0 && blink(powers.magnet);
    fx.magnet.rotation.y = t * 3;
    fx.magnet.children[0].rotation.y = Math.sin(t * 4) * 0.3;
    fx.magnet.children[1].rotation.x = Math.PI / 2 + Math.cos(t * 4) * 0.3;
    fx.double.visible = powers.double > 0 && blink(powers.double);
    fx.double.scale.setScalar(1 + Math.sin(t * 8) * 0.08);
    fx.speed.visible = powers.speed > 0;
    if (fx.speed.visible) {
      const pos = fx.speed.geometry.attributes.position.array;
      this.streaks.forEach((st, i) => {
        st.z += dt * speed * 1.4;
        if (st.z > 4) st.z -= 18;
        const k = i * 6;
        pos[k] = st.x; pos[k + 1] = st.y; pos[k + 2] = st.z; pos[k + 3] = st.x; pos[k + 4] = st.y; pos[k + 5] = st.z + st.len;
      });
      fx.speed.geometry.attributes.position.needsUpdate = true;
    }
    fx.stars.visible = mode === 'dizzy';
    if (fx.stars.visible) {
      fx.stars.position.y = 1.85 + this.squash.position.y;
      fx.stars.children.forEach((s, i) => {
        const a = t * 3 + (i * TAU) / 4;
        s.position.set(Math.cos(a) * 0.55, Math.sin(t * 5 + i) * 0.08, Math.sin(a) * 0.55);
        s.rotation.y = t * 6;
      });
    }
  }
}
