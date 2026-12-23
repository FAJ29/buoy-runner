// Outfits of the newer bots (Diver, Skipper, Watchman), built in code on the nun buoy body of botmodel.js.
// Each part is [name, geometry, material]; parts of one colour are merged, so an outfit is a few draw calls.
import * as THREE from 'three';

const std = (color, roughness, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

// k: the shape helpers and sizes of buildBot().
export function outfits(k) {
  const { lathe, merge, ball, tubeGeo, capsule, rbox, dome, R, top, hatY, hatR, surfZ, DEPTH } = k;
  const V2 = (r, y) => new THREE.Vector2(r, y);
  const ring = (r, t, y, sx = 1) => new THREE.TorusGeometry(r, t, 10, 36).rotateX(Math.PI / 2).scale(sx, 1, DEPTH).translate(0, y, 0);
  const band = (y0, y1, off, phi = 0, len = Math.PI * 2) => {
    const pts = [];
    for (let i = 0; i <= 5; i++) { const y = y0 + ((y1 - y0) * i) / 5; pts.push(V2(R(y) + off, y)); }
    return lathe(pts, 32, phi, len);
  };
  const brass = std('#e8a33a', 0.34, 0.35), iron = std('#39424d', 0.6, 0.3), hose = std('#e3e7ea', 0.7);
  const oil = std('#ffc61a', 0.42), navy = std('#1d3557', 0.7);
  const white = std('#f5f3ec', 0.55), red = std('#d6322c', 0.5), roof = std('#23303f', 0.5, 0.3);

  // Old standard diving dress: a brass helmet with a ring round the window, a corselet, lead weights and a hose.
  const winY = 1.12, on = (phi, y, off) => [Math.sin(phi) * (R(y) + off), y, Math.cos(phi) * (R(y) + off) * DEPTH];      // a point on the body
  const win = [];
  for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI * 2; win.push(on(Math.sin(a) * 0.86, winY + Math.cos(a) * 0.17, 0.04)); }
  const bolt = (a, r, y) => ball(0.03, 0.03, 0.03, Math.sin(a) * r, y, Math.cos(a) * r * DEPTH, 8);
  const porthole = (s) => new THREE.TorusGeometry(0.13, 0.035, 8, 20).rotateY(Math.PI / 2).translate(s * (R(1.14) + 0.03), 1.14, 0);
  const Diver = [
    ['DiverBrass', merge([
      dome(hatR + 0.03, top - hatY + 0.11, (hatR + 0.03) * DEPTH, hatY - 0.02),
      ring(0.56, 0.07, 0.88), band(0.88, 0.97, 0.06),
      tubeGeo(win, [0.045, 0.045], 8, 40),
      porthole(1), porthole(-1),
      ...[0.5, 1.3, 2.1, 2.9, 3.7, 4.5, 5.3, 6.0].map((a) => bolt(a, 0.63, 0.9)),
      capsule(0.05, 0.06, 0.3, 1.38, -0.16),
    ]), brass],
    ['DiverLead', merge([
      rbox(0.24, 0.17, 0.1, 0.17, 0.62, surfZ(0.62) + 0.06, 0.035), rbox(0.24, 0.17, 0.1, -0.17, 0.62, surfZ(0.62) + 0.06, 0.035),
      ring(R(0.5) + 0.02, 0.045, 0.5),
    ]), iron],
    ['DiverHose', tubeGeo([[0, 1.3, -surfZ(1.3) - 0.02], [0.05, 1.42, -surfZ(1.0) - 0.2], [0.24, 1.15, -surfZ(0.9) - 0.3], [0.2, 0.75, -surfZ(0.8) - 0.16], [0.05, 0.6, -surfZ(0.6) - 0.02]], [0.045, 0.045], 8, 20), hose],
  ];

  // Skipper: a yellow sou'wester, long at the back, and an oilskin with a navy scarf.
  const brim = new THREE.SphereGeometry(1, 28, 8).scale(hatR + 0.17, 0.035, (hatR + 0.17) * DEPTH), bp = brim.attributes.position;
  for (let i = 0; i < bp.count; i++) {       // the back of the brim grows longer and hangs down
    const z = bp.getZ(i), back = Math.max(0, -z / (hatR + 0.17));
    bp.setXYZ(i, bp.getX(i), bp.getY(i) - 0.2 * back * back - 0.03 * Math.abs(bp.getX(i)), z - 0.16 * back * back);
  }
  brim.computeVertexNormals(); brim.translate(0, hatY + 0.01, 0);
  const Skipper = [
    ['SkipperOil', merge([
      dome(hatR + 0.02, top - hatY + 0.13, (hatR + 0.02) * DEPTH, hatY), brim,
      band(0.46, 0.9, 0.035, 0.2, Math.PI * 2 - 0.4),
      ...[0.2, -0.2].map((a) => tubeGeo([on(a, 0.9, 0.035), on(a, 0.68, 0.035), on(a, 0.46, 0.035)], [0.03, 0.03], 8, 8)),
    ]), oil],
    ['SkipperNavy', merge([
      ring(R(0.93) + 0.03, 0.055, 0.93), capsule(0.05, 0.13, 0.1, 0.83, surfZ(0.83) + 0.08, 0.1, 0.25),
      ...[0.78, 0.66, 0.54].map((y) => ball(0.028, 0.028, 0.02, ...on(-0.36, y, 0.045), 8)),
    ]), navy],
  ];

  // Night watchman: the bot is the lighthouse. Striped tower, a gallery with a rail, and a roof over the beacon.
  const posts = [], rail = [];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.52; posts.push(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 6).translate(Math.sin(a) * 0.22, top + 0.19, Math.cos(a) * 0.22)); }
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; rail.push(new THREE.CylinderGeometry(0.013, 0.013, 0.13, 6).translate(Math.sin(a) * 0.4, hatY + 0.12, Math.cos(a) * 0.4 * DEPTH)); }
  const Watchman = [
    ['WatchmanWhite', merge([band(0.34, 0.46, 0.022), band(0.58, 0.68, 0.022), band(0.82, 0.93, 0.022), dome(hatR, top - hatY + 0.03, hatR * DEPTH, hatY)]), white],
    ['WatchmanRed', merge([band(0.46, 0.58, 0.024), band(0.93, 0.985, 0.022), new THREE.ConeGeometry(0.3, 0.2, 20).translate(0, top + 0.46, 0), ball(0.035, 0.035, 0.035, 0, top + 0.58, 0, 8)]), red],
    ['WatchmanIron', merge([
      ball(hatR + 0.06, 0.03, (hatR + 0.06) * DEPTH, 0, hatY + 0.05, 0, 24), new THREE.TorusGeometry(0.4, 0.016, 6, 32).rotateX(Math.PI / 2).scale(1, 1, DEPTH).translate(0, hatY + 0.19, 0),
      new THREE.CylinderGeometry(0.24, 0.26, 0.04, 20).translate(0, top + 0.02, 0), ...posts, ...rail,
    ]), roof],
  ];
  return { Diver, Skipper, Watchman };
}
