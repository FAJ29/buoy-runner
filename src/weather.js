// Rain and snow: falling particles around the camera, plus a sky, fog and light change.
import * as THREE from 'three';

const LOOK = {
  clear: { sky: new THREE.Color(0x9fd8f2), near: 55, far: 150, light: 1 },
  rain: { sky: new THREE.Color(0x6f8796), near: 35, far: 115, light: 0.62 },
  snow: { sky: new THREE.Color(0xdbe5ee), near: 30, far: 105, light: 0.9 },
};

const RAIN_N = 260, SNOW_N = 320;
const BOX = { x: 9, y: 7, z0: -2, z1: -24 };   // camera space: in front of the lens
const rnd = (a, b) => a + Math.random() * (b - a);

export class Weather {
  constructor(scene, camera, world) {
    this.scene = scene;
    this.world = world;
    this.type = null;
    this.amount = { rain: 0, snow: 0 };
    this.flash = 0;
    this.baseHemi = world.hemi ? world.hemi.intensity : 0;
    this.baseSun = world.sun ? world.sun.intensity : 0;
    if (!camera.parent) scene.add(camera);   // the particles ride along with the camera

    const rp = new Float32Array(RAIN_N * 6);
    this.rain = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(rp, 3)),
      new THREE.LineBasicMaterial({ color: '#d8ecff', transparent: true, opacity: 0, depthWrite: false }),
    );
    this.drops = Array.from({ length: RAIN_N }, () => ({ x: rnd(-BOX.x, BOX.x), y: rnd(-BOX.y, BOX.y), z: rnd(BOX.z1, BOX.z0) }));
    const sp = new Float32Array(SNOW_N * 3);
    this.snow = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(sp, 3)),
      new THREE.PointsMaterial({ color: '#ffffff', size: 0.11, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.flakes = Array.from({ length: SNOW_N }, () => ({ x: rnd(-BOX.x, BOX.x), y: rnd(-BOX.y, BOX.y), z: rnd(BOX.z1, BOX.z0), ph: rnd(0, 6) }));
    for (const o of [this.rain, this.snow]) { o.frustumCulled = false; o.visible = false; o.renderOrder = 5; camera.add(o); }
    this._c = new THREE.Color();
  }

  // type: 'rain' | 'snow' | null. instant skips the fade (menu, new run).
  set(type, instant = false) {
    this.type = type;
    if (instant) { this.amount.rain = type === 'rain' ? 1 : 0; this.amount.snow = type === 'snow' ? 1 : 0; }
  }

  lightning() { this.flash = 1; }

  update(dt, speed, t) {
    const k = Math.min(1, dt * 0.8);
    for (const w of ['rain', 'snow']) this.amount[w] += ((this.type === w ? 1 : 0) - this.amount[w]) * k;
    const ar = this.amount.rain, as = this.amount.snow;

    // Sky, fog and light: blend clear toward the active weather.
    const c = this._c.copy(LOOK.clear.sky).lerp(LOOK.rain.sky, ar).lerp(LOOK.snow.sky, as);
    this.flash = Math.max(0, this.flash - dt * 3);
    if (this.flash > 0) c.lerp(new THREE.Color(0xf4f6ff), this.flash * 0.8);
    this.scene.background.copy(c);
    this.scene.fog.color.copy(c);
    this.scene.fog.near = LOOK.clear.near + (LOOK.rain.near - LOOK.clear.near) * ar + (LOOK.snow.near - LOOK.clear.near) * as;
    this.scene.fog.far = LOOK.clear.far + (LOOK.rain.far - LOOK.clear.far) * ar + (LOOK.snow.far - LOOK.clear.far) * as;
    const light = 1 + (LOOK.rain.light - 1) * ar + (LOOK.snow.light - 1) * as + this.flash * 0.6;
    if (this.world.sun) this.world.sun.intensity = this.baseSun * light;
    if (this.world.hemi) this.world.hemi.intensity = this.baseHemi * light;

    this.rain.visible = ar > 0.02;
    if (this.rain.visible) {
      this.rain.material.opacity = 0.55 * ar;
      const pos = this.rain.geometry.attributes.position.array;
      const fall = 26 * dt, rush = (6 + speed * 0.5) * dt;
      this.drops.forEach((p, i) => {
        p.y -= fall; p.z += rush;
        if (p.y < -BOX.y || p.z > BOX.z0) { p.y = rnd(0, BOX.y); p.z = rnd(BOX.z1, BOX.z0 - 4); p.x = rnd(-BOX.x, BOX.x); }
        pos.set([p.x, p.y, p.z, p.x - 0.05, p.y + 0.75, p.z - 0.3], i * 6);
      });
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    this.snow.visible = as > 0.02;
    if (this.snow.visible) {
      this.snow.material.opacity = 0.95 * as;
      const pos = this.snow.geometry.attributes.position.array;
      const fall = 2.4 * dt, rush = (3 + speed * 0.35) * dt;
      this.flakes.forEach((p, i) => {
        p.y -= fall; p.z += rush; p.x += Math.sin(t * 1.3 + p.ph) * 0.6 * dt;
        if (p.y < -BOX.y || p.z > BOX.z0) { p.y = rnd(0, BOX.y); p.z = rnd(BOX.z1, BOX.z0 - 4); p.x = rnd(-BOX.x, BOX.x); }
        pos.set([p.x, p.y, p.z], i * 3);
      });
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
  }
}
