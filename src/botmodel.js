// The Buoy Bot, built in code from smooth shapes (v55). It keeps every part name and pivot of the
// Blender model it replaces, so player.js moves it the same way: ArmPivot_L/R, Hip_L/R, Beacon,
// BeaconLamp, VisorBar and one Skin_* group per skin. Materials come from the Blender file, so
// colours, the beacon colour from the shop and the glowing visor work as before.
// Model space: feet on y = 0, face toward +Z, about 1.4 m to the top of the body.
import * as THREE from 'three';
import { outfits } from './botgear.js';

// Body outlines, [radius, height] from the bottom up. The body is round, a little deeper than wide.
export const BOT_SHAPES = {
  // Egg: a buoy that narrows to a rounded crown.
  egg: [[0, 0.3], [0.3, 0.31], [0.45, 0.4], [0.52, 0.58], [0.53, 0.8], [0.5, 1.0], [0.44, 1.16], [0.34, 1.3], [0.18, 1.38], [0, 1.41]],
  // Nun buoy: a can with soft rims and a domed top, like a helmet.
  nun: [[0, 0.3], [0.38, 0.31], [0.47, 0.35], [0.51, 0.44], [0.51, 0.98], [0.505, 1.04], [0.48, 1.14], [0.43, 1.24], [0.34, 1.33], [0.2, 1.4], [0, 1.43]],
};
const DEPTH = 0.9;          // z scale of the body

function radiusAt(pts, y) {
  for (let i = 1; i < pts.length; i++) {
    if (y <= pts[i][1]) { const [r0, y0] = pts[i - 1], [r1, y1] = pts[i]; return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-6, y1 - y0); }
  }
  return 0;
}
// Smooth the outline with a curve so the lathe has no creases.
function smoothOutline(pts, n = 28) {
  const c = new THREE.SplineCurve(pts.map(([r, y]) => new THREE.Vector2(r, y)));
  return c.getPoints(n).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
}
const lathe = (pts, seg = 28, phiStart = 0, phiLen = Math.PI * 2) => new THREE.LatheGeometry(pts, seg, phiStart, phiLen).scale(1, 1, DEPTH);
const ball = (rx, ry, rz, x, y, z, seg = 16) => new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)).scale(rx, ry, rz).translate(x, y, z);
function tubeGeo(pts, radii, radial = 10, steps = 10) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, steps, 1, radial, false);
  // TubeGeometry has one radius: rescale each ring around the curve to taper it.
  const pos = g.attributes.position, P = new THREE.Vector3(), Q = new THREE.Vector3();
  for (let s = 0; s <= steps; s++) {
    const u = s / steps, f = u * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f)), r = radii[i] + (radii[i + 1] - radii[i]) * (f - i);
    curve.getPoint(u, P);
    for (let k = 0; k <= radial; k++) { const j = s * (radial + 1) + k; Q.fromBufferAttribute(pos, j).sub(P).multiplyScalar(r); pos.setXYZ(j, P.x + Q.x, P.y + Q.y, P.z + Q.z); }
  }
  g.computeVertexNormals();
  return g;
}
const capsule = (r, len, x, y, z, rx = 0, rz = 0) => new THREE.CapsuleGeometry(r, len, 4, 12).rotateX(rx).rotateZ(rz).translate(x, y, z);
// A rounded box (flat faces, soft rim).
function rbox(w, h, d, x, y, z, r = Math.min(w, h, d) * 0.3) {
  const g = new THREE.BoxGeometry(2, 2, 2, 3, 3, 3), p = g.attributes.position, nrm = g.attributes.normal;
  const hx = w / 2, hy = h / 2, hz = d / 2;
  r = Math.min(r, hx * 0.99, hy * 0.99, hz * 0.99);
  const map = (v, half) => (Math.abs(v) > 0.99 ? Math.sign(v) * half : Math.sign(v) * (half - r));
  const v = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(map(p.getX(i), hx), map(p.getY(i), hy), map(p.getZ(i), hz));
    c.set(Math.max(-(hx - r), Math.min(hx - r, v.x)), Math.max(-(hy - r), Math.min(hy - r, v.y)), Math.max(-(hz - r), Math.min(hz - r, v.z)));
    n.subVectors(v, c).normalize();
    p.setXYZ(i, c.x + n.x * r, c.y + n.y * r, c.z + n.z * r); nrm.setXYZ(i, n.x, n.y, n.z);
  }
  return g.translate(x, y, z);
}
const merge = (gs) => {
  // All parts of one mesh share a material, so only positions and normals are needed.
  for (const g of gs) { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); }
  const ng = gs.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = ng.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
  let o = 0;
  for (const g of ng) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
};

// orig: the Blender bot, used only for its materials. shape: a key of BOT_SHAPES.
export function buildBot(orig, shape = 'egg') {
  const outline = BOT_SHAPES[shape];
  const R = (y) => radiusAt(outline, y);
  const top = outline[outline.length - 1][1];
  const surfZ = (y, extra = 0) => (R(y) + extra) * DEPTH;      // front of the body at height y
  const mat = (name) => {
    const o = orig.getObjectByName(name);
    return o && o.material ? o.material : new THREE.MeshStandardMaterial({ color: '#ff00ff' });
  };
  const root = new THREE.Group();
  root.name = 'BuoyBot';
  // origin: where the parent group sits in model space. pivot: this part's own pivot (else the parent's).
  const mesh = (name, geo, parent = root, origin = null, pivot = null, material = null) => {
    const o = origin || new THREE.Vector3(), c = pivot || o;
    geo.translate(-c.x, -c.y, -c.z);
    const m = new THREE.Mesh(geo, material || mat(name));
    m.name = name;
    m.position.subVectors(c, o);
    parent.add(m);
    return m;
  };
  const group = (name, at, parent = root) => { const g = new THREE.Group(); g.name = name; g.position.copy(at); parent.add(g); return g; };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // Body, float band and face.
  mesh('Body', lathe(smoothOutline(outline), 32));
  mesh('FloatBand', new THREE.TorusGeometry(R(0.74) + 0.015, 0.07, 10, 36).rotateX(Math.PI / 2).scale(1, 1, DEPTH).translate(0, 0.74, 0));
  const visorPts = [];
  for (let y = 1.0; y <= 1.245; y += 0.035) visorPts.push(new THREE.Vector2(R(y) + 0.018, y));
  mesh('Visor', lathe(visorPts, 20, -0.95, 1.9));
  // The glowing bar: one wide slit eye across the visor. Its pivot sits on its middle so a blink squashes it there.
  const barPts = [new THREE.Vector2(R(1.1) + 0.03, 1.1), new THREE.Vector2(R(1.12) + 0.034, 1.12), new THREE.Vector2(R(1.14) + 0.03, 1.14)];
  const barGeo = lathe(barPts, 14, -0.55, 1.1);
  mesh('VisorBar', barGeo, root, null, V(0, 1.12, surfZ(1.12)));

  // Arms: a round shoulder, a tapered arm and a mitten hand. Pivots as in the Blender bot.
  for (const [sx, side] of [[1, 'L'], [-1, 'R']]) {
    const at = V(sx * 0.47, 1.01, 0.08), piv = group('ArmPivot_' + side, at);
    const geo = merge([
      ball(0.12, 0.12, 0.12, sx * 0.49, 0.99, 0.08, 14),
      tubeGeo([[sx * 0.5, 0.98, 0.08], [sx * 0.64, 0.9, 0.1], [sx * 0.73, 0.78, 0.11]], [0.095, 0.085, 0.08]),
      ball(0.1, 0.11, 0.095, sx * 0.75, 0.72, 0.12, 14),
    ]);
    mesh('Arm_' + side, geo, piv, at);
  }
  // Legs: short round legs and soft boots.
  for (const [sx, side] of [[1, 'L'], [-1, 'R']]) {
    const at = V(sx * 0.21, 0.33, 0), hip = group('Hip_' + side, at);
    mesh('Leg_' + side, merge([capsule(0.1, 0.2, sx * 0.21, 0.22, 0)]), hip, at);
    mesh('Foot_' + side, merge([ball(0.15, 0.08, 0.21, sx * 0.21, 0.07, 0.05, 16)]), hip, at);
  }
  // Beacon on the crown.
  const bAt = V(0, top - 0.03, 0), beacon = group('Beacon', bAt);
  mesh('BeaconStem', merge([new THREE.CylinderGeometry(0.04, 0.05, 0.2, 10).translate(0, top + 0.07, 0)]), beacon, bAt);
  mesh('BeaconLamp', merge([ball(0.095, 0.095, 0.095, 0, top + 0.22, 0, 16)]), beacon, bAt, V(0, top + 0.22, 0));

  // ---------- skins ----------
  const hatY = (() => { let y = top; while (y > 0.9 && R(y) < 0.42) y -= 0.01; return y; })();   // where a hat sits snug
  const hatR = R(hatY) + 0.03;
  const skin = (name, parts) => {
    const g = group('Skin_' + name, V(0, 0, 0));
    for (const [pn, geo, material] of parts) mesh(pn, geo, g, null, null, material);
    g.visible = false;
    return g;
  };
  const dome = (rx, ry, rz, y) => new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(rx, ry, rz).translate(0, y, 0);
  const disc = (r, h, y, z = 0) => ball(r, h, r * DEPTH, 0, y, z, 24);
  const frontZ = (y) => surfZ(y);
  skin('Engineer', [
    ['HardHat', dome(hatR, 0.2 + (top - hatY) * 0.9, hatR * DEPTH, hatY)],
    ['HatBrim', disc(hatR + 0.08, 0.025, hatY + 0.005, 0.06)],
    ['HatRidge', tubeGeo([[0, hatY + 0.05, -hatR * DEPTH * 0.92], [0, hatY + 0.2 + (top - hatY) * 0.9, 0], [0, hatY + 0.05, hatR * DEPTH * 0.92]], [0.035, 0.05, 0.035], 8, 12)],
    ['ToolPouch', rbox(0.2, 0.18, 0.12, 0.25, 0.68, frontZ(0.68) - 0.02, 0.04)],
    ['PouchFlap', rbox(0.21, 0.05, 0.14, 0.25, 0.78, frontZ(0.68) - 0.01, 0.02)],
    ['Wrench', capsule(0.018, 0.18, 0.31, 0.78, frontZ(0.78) + 0.01)],
    ['WrenchHead', new THREE.TorusGeometry(0.035, 0.014, 6, 12, Math.PI * 1.5).translate(0.31, 0.9, frontZ(0.9) + 0.01)],
  ]);
  const helmetY = hatY - 0.04;
  skin('Astronaut', [
    ['BubbleHelmet', dome(0.56, 0.56, 0.56, helmetY)],
    ['HelmetCollar', new THREE.TorusGeometry(0.54, 0.06, 10, 36).rotateX(Math.PI / 2).translate(0, helmetY, 0)],
    ['AirPack', rbox(0.58, 0.58, 0.26, 0, 0.98, -surfZ(0.98) - 0.06, 0.1)],
    ['AirTank_L', capsule(0.085, 0.3, 0.16, 0.98, -surfZ(0.98) - 0.2)],
    ['AirTank_R', capsule(0.085, 0.3, -0.16, 0.98, -surfZ(0.98) - 0.2)],
    ['PackLight', ball(0.035, 0.035, 0.035, 0, 1.2, -surfZ(1.2) - 0.2, 8)],
  ]);
  skin('Explorer', [
    ['HatCrown', lathe(smoothOutline([[0, hatY + 0.17], [0.2, hatY + 0.15], [0.32, hatY + 0.13], [hatR - 0.02, hatY + 0.06], [hatR - 0.02, hatY]], 12), 24)],
    ['HatBand', new THREE.TorusGeometry(hatR - 0.01, 0.03, 8, 32).rotateX(Math.PI / 2).scale(1, 1, DEPTH).translate(0, hatY + 0.03, 0)],
    ['WideBrim', disc(hatR + 0.24, 0.03, hatY)],
    ['Backpack', rbox(0.6, 0.6, 0.3, 0, 0.9, -surfZ(0.9) - 0.04, 0.12)],
    ['Bedroll', capsule(0.09, 0.5, 0, 1.27, -surfZ(1.0) - 0.06, 0, Math.PI / 2)],
    ['PackFlap', rbox(0.62, 0.1, 0.33, 0, 1.17, -surfZ(0.9) - 0.04, 0.04)],
    ['PackPocket', rbox(0.38, 0.22, 0.12, 0, 0.78, -surfZ(0.9) - 0.2, 0.05)],
  ]);
  const shadeY = 1.12;
  const surf = (phi, y, off = 0) => [Math.sin(phi) * (R(y) + off), y, Math.cos(phi) * (R(y) + off) * DEPTH];
  // The racer's shell is a dome; points on it, for the stripe and vents that follow its curve.
  const shH = 0.16 + (top - hatY), shR = hatR, shD = hatR * DEPTH * 1.1, shZ = -0.03;
  const onShell = (x, u, off = 0.012) => {      // u from -1 (front) to 1 (back)
    const zr = shD * 0.97 * -u, k = Math.max(0, 1 - (x / shR) ** 2 - (zr / shD) ** 2);
    return [x, hatY + shH * Math.sqrt(k) + off, zr + shZ];
  };
  const along = (x, off) => [-0.85, -0.45, 0, 0.45, 0.85].map((u) => onShell(x, u, off));
  skin('Racer', [
    ['AeroShell', dome(shR, shH, shD, hatY).translate(0, 0, shZ)],
    ['AeroTail', ball(0.24, 0.09, 0.2, 0, hatY + 0.03, -shD + shZ - 0.04, 14)],
    ['RacingStripe', tubeGeo(along(0, 0.005), [0.03, 0.04, 0.04, 0.04, 0.03], 8, 14).scale(2.6, 1, 1)],
    ...[-0.27, -0.14, 0.14, 0.27].map((x, i) => ['Vent_' + i, tubeGeo(along(x, -0.004).slice(1, 4), [0.02, 0.026, 0.02], 6, 8)]),
    ['ShadesLens', lathe([new THREE.Vector2(R(shadeY - 0.09) + 0.04, shadeY - 0.09), new THREE.Vector2(R(shadeY) + 0.055, shadeY), new THREE.Vector2(R(shadeY + 0.1) + 0.04, shadeY + 0.1)], 18, -0.9, 1.8)],
    ['ShadesBar', lathe([new THREE.Vector2(R(shadeY + 0.1) + 0.04, shadeY + 0.1), new THREE.Vector2(R(shadeY + 0.13) + 0.045, shadeY + 0.13)], 18, -0.95, 1.9)],
    ['ShadesArm_L', tubeGeo([surf(0.88, shadeY + 0.11, 0.045), surf(1.25, shadeY + 0.11, 0.03), surf(1.6, shadeY + 0.1, 0.02)], [0.016, 0.016, 0.014], 6, 8)],
    ['ShadesArm_R', tubeGeo([surf(-0.88, shadeY + 0.11, 0.045), surf(-1.25, shadeY + 0.11, 0.03), surf(-1.6, shadeY + 0.1, 0.02)], [0.016, 0.016, 0.014], 6, 8)],
  ]);
  const more = outfits({ lathe, merge, ball, tubeGeo, capsule, rbox, dome, R, top, hatY, hatR, surfZ, DEPTH });
  for (const name in more) skin(name, more[name]);
  return root;
}
