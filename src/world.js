// Sky, sea, lights and the floating walkway. Walkway tiles and the
// decorative buoys are recycled as the player moves, so nothing is
// created during play.
import * as THREE from 'three';
import { box, longBox, cyl, cone, merged, vcMaterial } from './geo.js';

const TILE = 24;
const TILES = 8;
import { WATER_Y } from './water.js';

function tileGeometry() {
  const p = [];
  p.push(longBox(7.4, 0.35, TILE, '#c99258', 0, -0.175, -TILE / 2, 8));
  for (let z = 0; z < TILE; z += 1.5) p.push(box(7.4, 0.012, 0.06, '#8e5e33', 0, 0.006, -z));
  for (const x of [-1.1, 1.1]) p.push(longBox(0.08, 0.014, TILE, '#f4f4ee', x, 0.008, -TILE / 2, 8));
  for (const s of [-1, 1]) {
    p.push(longBox(0.1, 0.1, TILE, '#ff6a00', s * 3.6, 0.85, -TILE / 2, 8));
    for (let z = 0; z < TILE; z += 6) p.push(box(0.16, 0.9, 0.16, '#f4f4ee', s * 3.6, 0.45, -z - 1));
    // Pontoon drums under the deck, half in the water.
    for (let z = 0; z < TILE; z += 6) {
      p.push(cyl(0.5, 5, z % 12 ? '#f4f4ee' : '#ff6a00', s * 2.8, -0.6, -z - 3, 10, Math.PI / 2));
    }
  }
  return merged(p);
}

function buoyGeometry() {
  return merged([
    cyl(0.55, 0.6, '#ffffff', 0, 0.3, 0, 10),
    cyl(0.35, 1.1, '#ffffff', 0, 1.15, 0, 8),
    cone(0.36, 0.45, '#ffffff', 0, 1.92, 0, 8),
    cyl(0.12, 0.2, '#ffe08a', 0, 2.25, 0, 6),
  ]);
}

function lampGeometry() {
  const p = [];
  for (const s of [-1, 1]) for (let z = 0; z < TILE; z += 6) p.push(new THREE.SphereGeometry(0.12, 8, 6).translate(s * 3.6, 0.99, -z - 1));
  return merged(p.map((g) => { g.deleteAttribute('uv'); return g; }));
}

export class World {
  constructor(scene, quality) {
    this.scene = scene;
    this.hemi = new THREE.HemisphereLight(0xe8f6ff, 0x3a7f99, 2.2);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3dd, 2.4);
    this.sunDir = new THREE.Vector3(-5, 12, 4).normalize();
    scene.add(this.sun, this.sun.target);
    const c = this.sun.shadow.camera;
    c.left = -10; c.right = 10; c.top = 15; c.bottom = -9; c.near = 1; c.far = 60;
    this.sun.shadow.bias = -0.0012;
    this.sun.shadow.normalBias = 0.02;
    this.setShadows(quality.shadowSize || 0);

    // Lamps on the rail posts: plain caps by day, glowing at night.
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.lampBase = new THREE.Color(0xffd98a);
    const lg = lampGeometry();

    const tg = tileGeometry();
    this.tiles = [];
    for (let i = 0; i < TILES; i++) {
      const m = new THREE.Mesh(tg, vcMaterial);
      m.receiveShadow = true;
      m.frustumCulled = false; // bent tiles can leave their unbent bounds
      const lamps = new THREE.Mesh(lg, this.lampMat);
      lamps.frustumCulled = false;
      m.add(lamps);
      scene.add(m);
      this.tiles.push(m);
    }

    this.buoyCount = 16;
    this.buoys = new THREE.InstancedMesh(buoyGeometry(), vcMaterial, this.buoyCount);
    this.buoyData = [];
    const red = new THREE.Color('#e8322e'), green = new THREE.Color('#1fa35a');
    for (let i = 0; i < this.buoyCount; i++) {
      this.buoys.setColorAt(i, i % 2 ? red : green);
      this.buoyData.push({ x: 0, z: 0, phase: Math.random() * 6 });
    }
    this.buoys.frustumCulled = false;
    scene.add(this.buoys);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
    this.reset(0);
  }

  // size 0 turns shadows off; otherwise the shadow map is size x size.
  setShadows(size) {
    const on = size > 0;
    this.sun.castShadow = on;
    if (on && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  setNight(n) {
    this.lampMat.color.copy(this.lampBase).multiplyScalar(0.85 + n * 5.5);
  }

  reset(z) {
    this.tiles.forEach((t, i) => { t.position.z = z + TILE - i * TILE; });
    this.buoyData.forEach((b, i) => this._placeBuoy(b, z + 20 - i * 10));
  }

  _placeBuoy(b, z) {
    const side = Math.random() < 0.5 ? -1 : 1;
    b.x = side * (7 + Math.random() * 22);
    b.z = z;
  }

  update(dt, playerZ, t) {
    for (const tile of this.tiles) {
      if (tile.position.z - TILE > playerZ + 12) tile.position.z -= TILE * TILES;
    }
    for (let i = 0; i < this.buoyCount; i++) {
      const b = this.buoyData[i];
      if (b.z > playerZ + 15) this._placeBuoy(b, b.z - 10 * this.buoyCount);
      this._v.set(b.x, WATER_Y - 0.3 + Math.sin(t * 1.6 + b.phase) * 0.12, b.z);
      this._e.set(Math.sin(t * 1.3 + b.phase) * 0.08, 0, Math.cos(t * 1.1 + b.phase) * 0.08);
      this._q.setFromEuler(this._e);
      this.buoys.setMatrixAt(i, this._m.compose(this._v, this._q, this._s));
    }
    this.buoys.instanceMatrix.needsUpdate = true;

    this.sun.target.position.set(0, 0, playerZ - 4);
    this.sun.position.copy(this.sunDir).multiplyScalar(30).add(this.sun.target.position);
  }
}
