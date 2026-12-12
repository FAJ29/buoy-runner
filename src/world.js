// Sky, sea, lights and the floating walkway. Walkway tiles and the
// decorative buoys are recycled as the player moves, so nothing is
// created during play.
import * as THREE from 'three';
import { box, longBox, cyl, cone, merged, vcMaterial } from './geo.js';

const TILE = 24;
const TILES = 8;
const SKY = 0x9fd8f2;
const WATER_Y = -0.7;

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

function waterTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#2b8fb8';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(255,255,255,${0.08 + Math.random() * 0.18})`;
    g.lineWidth = 1 + Math.random() * 2;
    const x = Math.random() * 256, y = Math.random() * 256, w = 10 + Math.random() * 30;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + w / 2, y - 4, x + w, y);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(30, 30);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class World {
  constructor(scene, quality) {
    this.scene = scene;
    scene.background = new THREE.Color(SKY);
    scene.fog = new THREE.Fog(SKY, 55, 150);

    this.hemi = new THREE.HemisphereLight(0xe8f6ff, 0x3a7f99, 2.2);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3dd, 2.4);
    this.sun.position.set(-5, 12, 4);
    scene.add(this.sun, this.sun.target);
    if (quality.shadows) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(1024, 1024);
      const c = this.sun.shadow.camera;
      c.left = -9; c.right = 9; c.top = 14; c.bottom = -8; c.near = 1; c.far = 40;
      this.sun.shadow.bias = -0.0015;
    }

    this.waterTex = waterTexture();
    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 300, 6, 60), // subdivided so it can bend
      new THREE.MeshLambertMaterial({ map: this.waterTex }),
    );
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = WATER_Y;
    scene.add(this.water);

    const tg = tileGeometry();
    this.tiles = [];
    for (let i = 0; i < TILES; i++) {
      const m = new THREE.Mesh(tg, vcMaterial);
      m.receiveShadow = quality.shadows;
      m.frustumCulled = false; // bent tiles can leave their unbent bounds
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
    this.water.position.set(0, WATER_Y, playerZ - 100);
    // Keep the ripples fixed in the world while the plane follows the player.
    this.waterTex.offset.set(t * 0.01, -this.water.position.z / 10 + t * 0.02);

    for (let i = 0; i < this.buoyCount; i++) {
      const b = this.buoyData[i];
      if (b.z > playerZ + 15) this._placeBuoy(b, b.z - 10 * this.buoyCount);
      this._v.set(b.x, WATER_Y - 0.3 + Math.sin(t * 1.6 + b.phase) * 0.12, b.z);
      this._e.set(Math.sin(t * 1.3 + b.phase) * 0.08, 0, Math.cos(t * 1.1 + b.phase) * 0.08);
      this._q.setFromEuler(this._e);
      this.buoys.setMatrixAt(i, this._m.compose(this._v, this._q, this._s));
    }
    this.buoys.instanceMatrix.needsUpdate = true;

    this.sun.position.set(-5, 12, playerZ + 4);
    this.sun.target.position.set(0, 0, playerZ - 3);
  }
}
