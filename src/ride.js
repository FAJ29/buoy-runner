// Wave ride: on a few stretches of the route a wave rises under the walkway, lifts the bot and
// carries it on a board for about ten seconds. No obstacles there (see quietZone in main.js), only
// coins that weave across the lanes. The lift is real: the bot's ground level goes up with the wave.
import * as THREE from 'three';
import { box, merged, vcMaterial } from './geo.js';

// Stretches at 700 m, 2400 m, 4100 m ... They never meet the drone's stretches (1500 m + 1700 k).
export const RIDE = { first: 700, every: 1700, length: 280, ramp: 34, height: 1.8, speed: 1.25, reward: 40 };
// Index of the ride stretch at distance d, or -1. pad widens the stretch at both ends.
export function rideAt(d, pad = 0) {
  const u = d - RIDE.first + pad;
  if (u < 0) return -1;
  const k = Math.floor(u / RIDE.every);
  return u - k * RIDE.every < RIDE.length + 2 * pad ? k : -1;
}
// 0..1: how far the wave has risen at distance d. It swells in and sinks away over RIDE.ramp metres.
export function rideLift(d) {
  const u = d - RIDE.first;
  if (u < 0) return 0;
  const x = u % RIDE.every;
  if (x >= RIDE.length) return 0;
  const a = Math.min(1, x / RIDE.ramp, (RIDE.length - x) / RIDE.ramp);
  return a * a * (3 - 2 * a);
}

// Cross current: stretches at 1150 m, 2850 m, 4550 m ... where the sea runs across the walkway and
// shoves the bot one lane sideways every few seconds. The side it comes from glows first.
// Clear of the wave rides (700 m + 1700 k) and the drone (1500 m + 1700 k).
export const CURRENT = { first: 1150, every: 1700, length: 300, warn: 1.0, gap: 2.6, reward: 30 };
export function currentAt(d) {
  const u = d - CURRENT.first;
  if (u < 0) return -1;
  const k = Math.floor(u / CURRENT.every);
  return u - k * CURRENT.every < CURRENT.length ? k : -1;
}

// Jet ski: stretches at 430 m, 2130 m, 3830 m ... The bot rides a jet ski at 1.45 times the speed and
// nothing can stop it: every obstacle it meets is a ramp that throws it into a flip.
export const JET = { first: 430, every: 1700, length: 220, speed: 1.45, ramp: 6, reward: 30 };
export function jetAt(d) {
  const u = d - JET.first;
  if (u < 0) return -1;
  const k = Math.floor(u / JET.every);
  return u - k * JET.every < JET.length ? k : -1;
}

export class JetSki {
  constructor(scene) {
    const W = '#f4f6f8', O = '#ff6a00', D = '#1d2530', B = '#19b7d6';
    this.mesh = new THREE.Mesh(merged([
      box(0.95, 0.34, 2.3, W, 0, 0.17, 0), box(0.7, 0.3, 0.7, W, 0, 0.2, -1.4), box(0.4, 0.22, 0.4, O, 0, 0.2, -1.9),
      box(0.99, 0.1, 2.3, O, 0, 0.08, 0), box(0.6, 0.16, 1.0, D, 0, 0.42, 0.35),
      box(0.12, 0.5, 0.12, D, 0, 0.6, -0.75), box(0.9, 0.09, 0.12, D, 0, 0.86, -0.75),
      box(0.99, 0.06, 0.5, B, 0, 0.3, -0.5),
    ]), vcMaterial);
    this.mesh.castShadow = true;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.roll = 0;
  }

  update(on, player, dt) {
    this.mesh.visible = on;
    if (!on) return;
    const lean = THREE.MathUtils.clamp((player.x - this.mesh.position.x) / Math.max(dt, 1e-3) * 0.06, -0.45, 0.45);
    this.roll += (lean - this.roll) * Math.min(1, dt * 8);
    this.mesh.position.set(player.x, player.y - 0.12, player.z);
    this.mesh.rotation.set(Math.min(0.5, Math.max(-0.5, -player.vy * 0.03)), 0, -this.roll);
  }
}

export class WaveRide {
  // waveGeo, waveMat: the breaker the scenery already uses, so no new shader is compiled.
  constructor(scene, waveGeo, waveMat) {
    this.wave = new THREE.Mesh(waveGeo, waveMat);
    this.wave.rotation.y = -Math.PI / 2;        // crest across the walkway, lip pointing ahead
    this.wave.frustumCulled = false;
    this.wave.visible = false;
    this.board = new THREE.Mesh(merged([
      box(0.62, 0.07, 2.1, '#fff3d6', 0, 0, 0), box(0.44, 0.07, 0.5, '#fff3d6', 0, 0, -1.2),
      box(0.62, 0.075, 0.22, '#ff6a00', 0, 0, -0.55), box(0.62, 0.075, 0.22, '#19b7d6', 0, 0, 0.55),
      box(0.06, 0.22, 0.4, '#ff6a00', 0, -0.13, 0.85),
    ]), vcMaterial);
    this.board.castShadow = true;
    this.board.visible = false;
    scene.add(this.wave, this.board);
    this.roll = 0;
  }

  // a: 0..1 lift. Keeps the wave under the bot and the board under its feet.
  update(a, player, dt) {
    const on = a > 0.002;
    this.wave.visible = this.board.visible = on;
    if (!on) return;
    const s = RIDE.height / 2.03;               // the wave is 2.03 high where the bot stands
    this.wave.scale.set(1.35, s * a, 1.7);
    this.wave.position.set(0, 0, player.z + 0.4);
    const lean = THREE.MathUtils.clamp((player.x - this.board.position.x) / Math.max(dt, 1e-3) * 0.07, -0.5, 0.5);
    this.roll += (lean - this.roll) * Math.min(1, dt * 8);
    this.board.position.set(player.x, player.y + 0.05, player.z);
    this.board.rotation.set(0, -this.roll * 0.5, -this.roll);
  }
}
