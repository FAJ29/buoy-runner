// Small helpers that bake several coloured primitives into one geometry,
// so each walkway tile or obstacle is a single draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function paint(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function place(g, color, x, y, z, rx = 0, ry = 0, rz = 0) {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, color);
}

export const box = (w, h, d, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
  place(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);

// Box split along its length (Z), so long pieces bend smoothly in the curved world.
export const longBox = (w, h, d, color, x, y, z, segs) =>
  place(new THREE.BoxGeometry(w, h, d, 1, 1, segs), color, x, y, z);

export const cyl = (r, h, color, x = 0, y = 0, z = 0, seg = 12, rx = 0, rz = 0) =>
  place(new THREE.CylinderGeometry(r, r, h, seg), color, x, y, z, rx, 0, rz);

export const cone = (r, h, color, x = 0, y = 0, z = 0, seg = 12, rx = 0, rz = 0) =>
  place(new THREE.ConeGeometry(r, h, seg), color, x, y, z, rx, 0, rz);

export function merged(parts) {
  const g = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}

// One shared material for every vertex-coloured mesh.
export const vcMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
