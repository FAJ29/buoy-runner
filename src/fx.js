// Pooled particles (splinters, splash, sparks) in one instanced mesh.
import * as THREE from 'three';

const COLORS = new Map();

export class Particles {
  // glow > 0: unlit and brighter than white, so the particles bloom.
  constructor(scene, cap = 90, { glow = 0, round = false } = {}) {
    this.cap = cap;
    this.mesh = new THREE.InstancedMesh(
      round ? new THREE.IcosahedronGeometry(0.62, 0) : new THREE.BoxGeometry(1, 1, 1),   // round: drops and bubbles; boxes: splinters
      glow ? new THREE.MeshBasicMaterial({ color: new THREE.Color(glow, glow, glow) }) : new THREE.MeshLambertMaterial({ color: '#ffffff' }),
      cap,
    );
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parts = Array.from({ length: cap }, () => ({ life: 0 }));
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < cap; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, this._c.set('#ffffff'));
    }
    this.zero = zero;
    scene.add(this.mesh);
    this.next = 0;
  }

  // Burst of n particles at (x, y, z).
  burst(x, y, z, n, color, { speed = 6, up = 6, size = 0.18, life = 1.1, spread = 1, grav = 22 } = {}) {
    // Colour strings are parsed once and kept: parsing one on every burst makes garbage.
    let c = COLORS.get(color);
    if (!c) { c = new THREE.Color(color); COLORS.set(color, c); }
    this._c.copy(c);
    for (let k = 0; k < n; k++) {
      const i = this.next = (this.next + 1) % this.cap;
      const p = this.parts[i];
      p.x = x + (Math.random() - 0.5) * spread;
      p.y = y + Math.random() * 0.4;
      p.z = z + (Math.random() - 0.5) * spread;
      p.vx = (Math.random() - 0.5) * 2 * speed;
      p.vy = up * (0.5 + Math.random());
      p.vz = (Math.random() - 0.5) * 2 * speed;
      p.rx = Math.random() * 6; p.ry = Math.random() * 6;
      p.spin = (Math.random() - 0.5) * 16;
      p.size = size * (0.6 + Math.random() * 0.8);
      p.life = p.max = life * (0.7 + Math.random() * 0.6);
      p.grav = grav;
      this.mesh.setColorAt(i, this._c);
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    this.parts.forEach((p, i) => { p.life = 0; this.mesh.setMatrixAt(i, this.zero); });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.cap; i++) {
      const p = this.parts[i];
      if (p.life <= 0) continue;
      any = true;
      p.life -= dt;
      if (p.life <= 0) { this.mesh.setMatrixAt(i, this.zero); continue; }
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < -0.7) { p.y = -0.7; p.vy *= -0.2; p.vx *= 0.6; p.vz *= 0.6; }
      p.rx += p.spin * dt; p.ry += p.spin * 0.7 * dt;
      const s = p.size * Math.min(1, p.life / (p.max * 0.4));
      this._q.setFromEuler(this._e.set(p.rx, p.ry, 0));
      this.mesh.setMatrixAt(i, this._m.compose(this._p.set(p.x, p.y, p.z), this._q, this._s.set(s, s, s)));
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
