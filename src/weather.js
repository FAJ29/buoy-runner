// Rain and snow: falling particles around the camera. The sky, fog and light change is in atmosphere.js.
import * as THREE from 'three';

const RAIN_N = 260, SNOW_N = 320;
const BOX = { x: 9, y: 7, z0: -2, z1: -24 };   // camera space: in front of the lens
const rnd = (a, b) => a + Math.random() * (b - a);

// A soft round flake: without a picture, points are drawn as squares.
function flakeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 3, 16, 16, 15);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.55, 'rgba(255,255,255,0.85)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

export class Weather {
  constructor(scene, camera, world) {
    this.scene = scene;
    this.world = world;
    this.type = null;
    this.amount = { rain: 0, snow: 0 };
    this.flash = 0;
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
      new THREE.PointsMaterial({ color: '#ffffff', size: 0.15, map: flakeTexture(), transparent: true, opacity: 0, depthWrite: false }),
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
    // cover: 0..1, under the sea or inside the kraken, where nothing falls. Set by main.js.
    const open = 1 - (this.cover || 0), ar = this.amount.rain * open, as = this.amount.snow * open;

    this.flash = Math.max(0, this.flash - dt * 3);

    this.rain.visible = ar > 0.02;
    if (this.rain.visible) {
      this.rain.material.opacity = 0.55 * ar;
      const pos = this.rain.geometry.attributes.position.array;
      const fall = 26 * dt, rush = (6 + speed * 0.5) * dt;
      this.drops.forEach((p, i) => {
        p.y -= fall; p.z += rush;
        if (p.y < -BOX.y || p.z > BOX.z0) { p.y = rnd(0, BOX.y); p.z = rnd(BOX.z1, BOX.z0 - 4); p.x = rnd(-BOX.x, BOX.x); }
        const k = i * 6;             // written one by one: an array per drop per frame is waste to collect
        pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z; pos[k + 3] = p.x - 0.05; pos[k + 4] = p.y + 0.75; pos[k + 5] = p.z - 0.3;
      });
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    // drift: a few flakes in the open air all season (main.js sets it). Looks only: no fog, no snowballs.
    const drift = as > 0.25 ? 0 : (this.drift || 0) * (1 - ar), few = drift > 0;
    this.snow.visible = as > 0.02 || drift > 0.02;
    if (this.snow.visible) {
      this.snow.geometry.setDrawRange(0, few ? this.driftN : SNOW_N);
      this.snow.material.opacity = few ? 0.8 * drift : 0.95 * as;
      const pos = this.snow.geometry.attributes.position.array;
      const fall = 2.4 * dt, rush = (3 + speed * 0.35) * dt;
      this.flakes.forEach((p, i) => {
        p.y -= fall; p.z += rush; p.x += Math.sin(t * 1.3 + p.ph) * 0.6 * dt;
        if (p.y < -BOX.y || p.z > BOX.z0) { p.y = rnd(0, BOX.y); p.z = rnd(BOX.z1, BOX.z0 - 4); p.x = rnd(-BOX.x, BOX.x); }
        const k = i * 3;
        pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z;
      });
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
  }
}
