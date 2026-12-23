// Sky, sea, lights and the floating walkway. Walkway tiles and the
// decorative buoys are recycled as the player moves, so nothing is
// created during play.
import * as THREE from 'three';
import { box, longBox, cyl, cone, merged, vcMaterial, paintGeo } from './geo.js';

const TILE = 24;
const TILES = 8;
import { WATER_Y, seaMaterial } from './water.js';
import { zoneAt, pieceAt, BEAT } from './scenery.js';
import { SEASON } from './season.js';
import { deckSnow, archBulbs } from './winter.js';

const WINTER = SEASON?.id === 'winter';

// Pieces that leave the water beside the walkway free, so a buoy may float anywhere in their beat.
const CLEAR = new Set(['open', 'turbine', 'sailboat', 'jelly']);

// Deck looks, one per biome. Same shape and size, so lanes and collisions never change.
const DECKS = {
  wood: { deck: '#c99258', seam: '#8e5e33', seamGap: 1.5, lane: '#f4f4ee', rail: '#ff6a00', post: '#f4f4ee', drumA: '#ff6a00', drumB: '#f4f4ee' },
  quay: { deck: '#a3abb4', seam: '#6f7780', seamGap: 3, lane: '#ffd23a', rail: '#ffc928', post: '#2a2e36', drumA: '#7d858e', drumB: '#7d858e' },
  steel: { deck: '#66717c', seam: '#47515b', seamGap: 0.75, lane: '#f4f4ee', rail: '#d83a2e', post: '#ffc928', drumA: '#3d454e', drumB: '#ffc928' },
  bone: { deck: '#e6d8bf', seam: '#a8957a', seamGap: 1.2, lane: '#ff5a7a', rail: '#7a1e34', post: '#efe4cf', drumA: '#c98a8a', drumB: '#a86a6e' },   // inside the kraken
  ice: { deck: '#e2f2fa', seam: '#a5d6ee', seamGap: 2.25, lane: '#5aa9d6', rail: '#3b7fb8', post: '#ffffff', drumA: '#ffffff', drumB: '#cfe9f6' },
};
export const DECK_FOR = { harbour: 'quay', oil: 'steel', ice: 'ice', gut: 'bone' };
// In winter the two harbor stretches have strings of light over the deck.
if (WINTER) { Object.assign(DECKS.wood, SEASON.deck); DECKS.pier = DECKS.wood; DECK_FOR.coast = 'pier'; }
const ARCHES = new Set(WINTER ? ['pier', 'quay'] : []);

// open: -1 or 1 leaves out the rail on that side, for the places where the jetty forks (fork.js).
function tileGeometry(style = 'wood', open = 0) {
  const c = DECKS[style];
  const p = [];
  p.push(longBox(7.4, 0.35, TILE, c.deck, 0, -0.175, -TILE / 2, 8));
  for (let z = 0; z < TILE; z += c.seamGap) p.push(box(7.4, 0.012, 0.06, c.seam, 0, 0.006, -z));
  for (const x of [-1.1, 1.1]) p.push(longBox(0.08, 0.014, TILE, c.lane, x, 0.008, -TILE / 2, 8));
  for (const s of [-1, 1]) {
    // A round hand rail (split along its length so it bends with the track) on round posts.
    if (s !== open) p.push(paintGeo(new THREE.CylinderGeometry(0.055, 0.055, TILE, 8, 8).rotateX(Math.PI / 2).translate(s * 3.6, 0.85, -TILE / 2), c.rail));
    if (s !== open) for (let z = 0; z < TILE; z += 6) p.push(cyl(0.075, 0.9, c.post, s * 3.6, 0.45, -z - 1, 8));
    // Pontoon drums under the deck, half in the water.
    for (let z = 0; z < TILE; z += 6) {
      p.push(cyl(0.5, 5, z % 12 ? c.drumB : c.drumA, s * 2.8, -0.6, -z - 3, 10, Math.PI / 2));
    }
  }
  if (WINTER && style !== 'ice' && style !== 'bone') deckSnow(p, TILE, ARCHES.has(style));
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

function lampGeometry(arches = false, open = 0) {
  const p = arches ? archBulbs() : [];
  for (const s of [-1, 1]) if (s !== open) for (let z = 0; z < TILE; z += 6) p.push((arches ? new THREE.SphereGeometry(0.12, 8, 6).toNonIndexed() : new THREE.SphereGeometry(0.12, 8, 6)).translate(s * 3.6, 0.99, -z - 1));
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
    const lg = this.lampGeo = lampGeometry();
    this.archGeo = ARCHES.size ? lampGeometry(true) : lg;

    this.tileGeos = {};
    for (const k of Object.keys(DECKS)) this.tileGeos[k] = tileGeometry(k);
    // Open on the left (-) or on the right (+), where the jetty forks (fork.js).
    for (const k of Object.keys(DECKS)) { this.tileGeos[k + '-'] = tileGeometry(k, -1); this.tileGeos[k + '+'] = tileGeometry(k, 1); }
    this.lampGeos = { '': lg, '-': lampGeometry(false, -1), '+': lampGeometry(false, 1) };
    this.opens = () => 0;     // opens(d0, d1): side of the rail that is open there, set by main.js
    this.side = () => 0;      // side(d): side of the water that a tow takes up, set by main.js
    // One hidden copy of each biome's deck, so spawner.warm() draws it at Play. Without it, the first
    // harbour, oil or ice tile uploads its geometry in the middle of a run.
    for (const [k, geo] of [...Object.entries(this.tileGeos), ['lamp-', this.lampGeos['-']], ['lamp+', this.lampGeos['+']]]) {
      if (k === 'wood' && !WINTER) continue;       // the plain deck is on screen at the start, except in winter
      const w = new THREE.Mesh(geo, k.startsWith('lamp') ? this.lampMat : vcMaterial);
      w.visible = false;
      w.frustumCulled = false;
      w.position.y = -50;
      scene.add(w);
    }
    if (this.archGeo !== lg) for (const geo of [lg, this.archGeo]) { const w = new THREE.Mesh(geo, this.lampMat); w.visible = false; w.position.y = -50; scene.add(w); }
    const tg = this.tileGeos.wood;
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
    this.buoys = new THREE.InstancedMesh(buoyGeometry(), seaMaterial(false), this.buoyCount);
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
    this.tiles.forEach((t, i) => { t.position.z = z + TILE - i * TILE; this._style(t); });
    this.buoyData.forEach((b, i) => this._placeBuoy(b, z + 20 - i * 10));
  }

  // A tile takes the deck look of the biome at its far end.
  _style(tile) {
    const s = this.opens(-tile.position.z, TILE - tile.position.z), open = s < 0 ? '-' : s > 0 ? '+' : '';
    const k = DECK_FOR[zoneAt(TILE - tile.position.z)] || 'wood', g = this.tileGeos[k + open], l = ARCHES.has(k) && !open ? this.archGeo : this.lampGeos[open];
    if (tile.geometry !== g) tile.geometry = g;
    if (tile.children[0].geometry !== l) tile.children[0].geometry = l;
  }

  _placeBuoy(b, z) {
    const side = -this.side(-z, 12) || (Math.random() < 0.5 ? -1 : 1);
    // Beside a solar island, an island, a rig and the like, keep the buoy close to the walkway so it never sits on top.
    const free = CLEAR.has(pieceAt(Math.floor((-z - 4) / BEAT))) && CLEAR.has(pieceAt(Math.floor((-z + 4) / BEAT)));
    b.x = side * (free ? 7 + Math.random() * 22 : 6 + Math.random() * 1.6);
    b.z = z;
  }

  update(dt, playerZ, t, x = 0) {
    for (const tile of this.tiles) {
      if (tile.position.z - TILE > playerZ + 12) { tile.position.z -= TILE * TILES; this._style(tile); }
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

    this.sun.target.position.set(x, 0, playerZ - 4);      // the shadow follows the bot to the tow
    this.sun.position.copy(this.sunDir).multiplyScalar(30).add(this.sun.target.position);
  }
}
