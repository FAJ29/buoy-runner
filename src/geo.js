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

// ---------- smooth shapes for living things (v52) ----------
// Machines and cargo stay hard-edged boxes. Animals are built from these two: an egg, and a tube
// that follows a path and changes thickness along it. Both shade smoothly and merge with the boxes.

// An ellipsoid with radii rx, ry, rz.
export const blob = (rx, ry, rz, color, x = 0, y = 0, z = 0, rotX = 0, rotY = 0, rotZ = 0, seg = 12) => {
  const g = new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.7)));
  g.scale(rx, ry, rz);
  return place(g, color, x, y, z, rotX, rotY, rotZ);
};

// The top half of an ellipsoid (a dome, open below).
export const dome = (rx, ry, rz, color, x = 0, y = 0, z = 0, seg = 12) => {
  const g = new THREE.SphereGeometry(1, seg, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(rx, ry, rz);
  return place(g, color, x, y, z);
};

// A tube through pts ([x, y, z] each) whose radius follows radii (spread evenly along the path).
// flat squeezes the cross-section along `side` (1 = round). Both ends close to a point.
export function tube(pts, radii, color, { radial = 8, steps = 12, flat = 1, side = [0, 0, 1] } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const rAt = (u) => {
    const f = u * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f)), k = f - i;
    return radii[i] + (radii[i + 1] - radii[i]) * (k * k * (3 - 2 * k));
  };
  const pos = [], uv = [], idx = [];
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3();
  const ref = new THREE.Vector3(side[0], side[1], side[2]);
  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    curve.getPoint(u, P); curve.getTangent(u, T);
    // A steady frame: "side" is as close to world Z as the path allows, so fins and bellies stay put.
    N.copy(ref).addScaledVector(T, -ref.dot(T));
    if (N.lengthSq() < 1e-4) N.set(1, 0, 0).addScaledVector(T, -T.x);
    N.normalize();
    B.crossVectors(T, N).normalize();
    const r = s === 0 || s === steps ? Math.min(rAt(u), 0.02) : rAt(u);
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2, c = Math.cos(a) * r * flat, d = Math.sin(a) * r;
      pos.push(P.x + N.x * c + B.x * d, P.y + N.y * c + B.y * d, P.z + N.z * c + B.z * d);
      uv.push(k / radial, u);
    }
  }
  for (let s = 0; s < steps; s++) for (let k = 0; k < radial; k++) {
    const a = s * (radial + 1) + k, b = a + 1, c = a + radial + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color);
}

// A lumpy boulder: an ellipsoid whose surface moves in and out in slow bumps (rough 0..0.4).
// For rock, ice and sand. seed gives each one its own shape.
export const rock = (rx, ry, rz, color, x = 0, y = 0, z = 0, seed = 1, rough = 0.22, seg = 12) => {
  const g = new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.7)));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i), b = p.getY(i), c = p.getZ(i);
    const n = Math.sin(a * 2.3 + seed) * Math.cos(b * 2.9 + seed * 1.7) + Math.sin(c * 3.1 + seed * 0.6 + a * 1.4) * 0.6;
    const k = 1 + n * rough * 0.6;
    p.setXYZ(i, a * k, b * k, c * k);
  }
  g.scale(rx, ry, rz);
  return place(g, color, x, y, z);
};
