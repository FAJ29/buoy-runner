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

// ---------- engineered shapes (v54) ----------
// Machines are not boxes either: steel has rounded edges, hulls are curved, sails fill with wind.

// A box with rounded edges of radius r (default: a fifth of its smallest side).
// The faces stay flat; only a narrow rim curves, so it still reads as a crate, a deck or a hull block.
const _rb = new Map();
export function rbox(w, h, d, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, r = Math.min(w, h, d) * 0.2) {
  const g = new THREE.BoxGeometry(2, 2, 2, 3, 3, 3);
  const p = g.attributes.position, nrm = g.attributes.normal;
  const hx = w / 2, hy = h / 2, hz = d / 2;
  r = Math.min(r, hx * 0.99, hy * 0.99, hz * 0.99);
  // Grid lines at ±1/3 move to the start of the rounded rim.
  const map = (v, half) => (Math.abs(v) > 0.99 ? Math.sign(v) * half : Math.sign(v) * (half - r));
  const v = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(map(p.getX(i), hx), map(p.getY(i), hy), map(p.getZ(i), hz));
    c.set(Math.max(-(hx - r), Math.min(hx - r, v.x)), Math.max(-(hy - r), Math.min(hy - r, v.y)), Math.max(-(hz - r), Math.min(hz - r, v.z)));
    n.subVectors(v, c).normalize();
    p.setXYZ(i, c.x + n.x * r, c.y + n.y * r, c.z + n.z * r);
    nrm.setXYZ(i, n.x, n.y, n.z);
  }
  return place(g, color, x, y, z, rx, ry, rz);
}

// A boat hull: deck at y = 0, keel below, bow toward -Z. Rounded bilge, a fine bow, a flat transom.
export function hull(len, beam, depth, color, x = 0, y = 0, z = 0, { stations = 10, ring = 10, bow = 0.62 } = {}) {
  const pos = [], idx = [];
  const half = (u) => (u < bow ? 0.82 + 0.18 * Math.sin((u / bow) * Math.PI / 2) : Math.pow(Math.max(0, Math.cos(((u - bow) / (1 - bow)) * Math.PI / 2)), 0.75));
  for (let s = 0; s <= stations; s++) {
    const u = s / stations, zz = len / 2 - u * len, b = (beam / 2) * Math.max(0.02, half(u)), dd = depth * (u > 0.8 ? 1 - 0.45 * (u - 0.8) / 0.2 : 1);
    // Half an ellipse below the deck, then straight back across the deck.
    for (let k = 0; k <= ring; k++) { const a = (k / ring) * Math.PI; pos.push(Math.cos(a) * b, -Math.sin(a) * dd, zz); }
    pos.push(0, 0, zz);
  }
  const R = ring + 2;
  for (let s = 0; s < stations; s++) for (let k = 0; k < R; k++) {
    const a = s * R + k, b2 = s * R + ((k + 1) % R), c2 = a + R, d2 = b2 + R;
    idx.push(a, c2, b2, b2, c2, d2);
  }
  // Transom: a fan at the stern.
  const ctr = pos.length / 3; pos.push(0, -depth * 0.45, len / 2);
  for (let k = 0; k < R; k++) idx.push(ctr, k, (k + 1) % R);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return place(g, color, x, y, z);
}

// A sail or any thin sheet, seen from both sides: corners a, b (foot), c, d (head; d = c for a
// triangle), each [x, y, z]. It bellies out by `bulge` along `dir` in the middle.
export function sheet(a, b, c, d, color, bulge = 0, dir = [1, 0, 0], nu = 4, nv = 5) {
  const pos = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, f = bulge * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 1.15));
    for (let q = 0; q < 3; q++) {
      const lo = a[q] + (b[q] - a[q]) * u, hi = d[q] + (c[q] - d[q]) * u;
      pos.push(lo + (hi - lo) * v + dir[q] * f);
    }
  }
  const W = nu + 1;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const p0 = j * W + i, p1 = p0 + 1, p2 = p0 + W, p3 = p2 + 1;
    idx.push(p0, p1, p2, p1, p3, p2);
  }
  const front = new THREE.BufferGeometry();
  front.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  front.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  front.setIndex(idx);
  front.computeVertexNormals();
  const back = front.clone();
  const bi = back.index.array;
  for (let i = 0; i < bi.length; i += 3) { const t = bi[i + 1]; bi[i + 1] = bi[i + 2]; bi[i + 2] = t; }
  const bn = back.attributes.normal;
  for (let i = 0; i < bn.count; i++) bn.setXYZ(i, -bn.getX(i), -bn.getY(i), -bn.getZ(i));
  const g = mergeGeometries([front, back], false);
  front.dispose(); back.dispose();
  return paint(g, color);
}

// A cylinder between two points (struts, braces, legs, booms).
export function strut(a, b, r, color, seg = 8, r2 = r) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r2, r, len, seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return paint(g, color);
}
export { paint as paintGeo };
