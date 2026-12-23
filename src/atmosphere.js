// Sky dome and time of day. One set of numbers (sky colours, sun direction and strength, water
// colours) is blended from keyframes around the day, mixed with the weather, and pushed to the
// lights, the fog, the sky shader and the water shader.
import * as THREE from 'three';
import { SEASON } from './season.js';

const C = (hex) => new THREE.Color(hex);
const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();

// tod runs 0..1 and wraps: 0 midday, 0.42 sunset, 0.6 to 0.85 night, 0.9 dawn.
const DAY = { zen: C(0x2f7fd6), hor: C(0xa8dcf5), sun: C(0xfff3dd), sunI: 2.4, hemiSky: C(0xe8f6ff), hemiGnd: C(0x3a7f99), hemiI: 2.2,
  dir: V(-5, 12, 4), deep: C(0x0e5a86), shallow: C(0x2fa3c9), cloudLit: C(0xffffff), cloudShade: C(0xb4cbe0), stars: 0, night: 0, disc: 1 };
// The season repaints the day, and the sunset and dusk below.
if (SEASON) for (const k in SEASON.sky) { if (k === 'dir') DAY.dir.set(...SEASON.sky.dir).normalize(); else DAY[k].setHex(SEASON.sky[k]); }
const KEYS = [
  { t: 0, ...DAY },
  { t: 0.3, ...DAY },
  { t: 0.42, zen: C(0x3a5aa6), hor: C(0xffae78), sun: C(0xffa25e), sunI: 2.3, hemiSky: C(0xffd9c0), hemiGnd: C(0x4a5f88), hemiI: 1.7,
    dir: V(-3, 1.9, -10), deep: C(0x1a3f6e), shallow: C(0x3f7f9e), cloudLit: C(0xffc79a), cloudShade: C(0x8a6a8f), stars: 0, night: 0.15, disc: 1 },
  { t: 0.5, zen: C(0x1b2456), hor: C(0xc9705f), sun: C(0xff7f5a), sunI: 0.9, hemiSky: C(0xb9a4d8), hemiGnd: C(0x2c3560), hemiI: 1.4,
    dir: V(-2, 0.7, -10), deep: C(0x12264f), shallow: C(0x34507c), cloudLit: C(0xe09a8a), cloudShade: C(0x3a3560), stars: 0.35, night: 0.7, disc: 0.7 },
  { t: 0.6, zen: C(0x040817), hor: C(0x14234a), sun: C(0xa9c4ff), sunI: 1.15, hemiSky: C(0x8fa9e6), hemiGnd: C(0x22335c), hemiI: 1.4,
    dir: V(3, 2.6, -10), deep: C(0x050f26), shallow: C(0x12305a), cloudLit: C(0x3a4a70), cloudShade: C(0x10182e), stars: 1, night: 1, disc: 0.75 },
  { t: 0.85, zen: C(0x040817), hor: C(0x14234a), sun: C(0xa9c4ff), sunI: 1.15, hemiSky: C(0x8fa9e6), hemiGnd: C(0x22335c), hemiI: 1.4,
    dir: V(4.5, 2.6, -9), deep: C(0x050f26), shallow: C(0x12305a), cloudLit: C(0x3a4a70), cloudShade: C(0x10182e), stars: 1, night: 1, disc: 0.75 },
  { t: 0.9, zen: C(0x3a5c9c), hor: C(0xffc9a6), sun: C(0xffd2a8), sunI: 2.0, hemiSky: C(0xffe6d6), hemiGnd: C(0x3f6a88), hemiI: 1.8,
    dir: V(6, 2.6, -9), deep: C(0x164a78), shallow: C(0x3f90b4), cloudLit: C(0xffd9c0), cloudShade: C(0x8f8fb0), stars: 0.1, night: 0.2, disc: 1 },
  { t: 0.97, ...DAY, dir: V(3, 8, -4) },
  { t: 1, ...DAY },
];
if (SEASON) for (const [t, set] of [[0.42, SEASON.sunset], [0.5, SEASON.dusk]]) for (const k in set) KEYS.find((q) => q.t === t)[k].setHex(set[k]);
const COLORS = ['zen', 'hor', 'sun', 'hemiSky', 'hemiGnd', 'deep', 'shallow', 'cloudLit', 'cloudShade'];
const SCALARS = ['sunI', 'hemiI', 'stars', 'night', 'disc'];

// Weather pulls the day's colours toward grey (rain) or white (snow).
const RAIN = { tint: C(0x6f8796), light: 0.62, near: 35, far: 115, cloud: 1.0 };
const SNOW = { tint: C(0xdbe5ee), light: 0.9, near: 30, far: 105, cloud: 0.9 };
const CLEAR = { near: 55, far: 150, cloud: 0.42 };

// The menu shows the real time of day; a run carries on from there.
export function clockTod(date = new Date()) {
  const h = date.getHours() + date.getMinutes() / 60;
  const map = [[0, 0.72], [4.5, 0.85], [5.5, 0.9], [7, 0.97], [8, 1.0], [15.5, 1.3], [17.5, 1.42], [18.5, 1.5], [20.5, 1.6], [24, 1.72]];
  for (let i = 1; i < map.length; i++) {
    if (h <= map[i][0]) {
      const [h0, t0] = map[i - 1], [h1, t1] = map[i];
      return (t0 + (t1 - t0) * (h - h0) / (h1 - h0)) % 1;
    }
  }
  return 0;
}

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position * 150.0 + cameraPosition, 1.0);
  gl_Position = p.xyww;       // always at the far plane
}`;

const SKY_FRAG = /* glsl */`
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir, uCloudLit, uCloudShade;
uniform float uTime, uStars, uCloud, uDisc, uFlash, uAurora;
uniform sampler2D tNoise;
varying vec3 vDir;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// Cloud shapes come from a small ready-made noise texture (blue channel): two reads per pixel.
float clouds(vec2 p) { return texture2D(tNoise, p * 0.131).b * 0.68 + texture2D(tNoise, p * 0.37 + 0.37).b * 0.32; }
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.45));
  float sd = max(dot(d, uSunDir), 0.0);
  // Warm scatter around the sun near the horizon, then the disc and its halo.
  col += uSunColor * pow(sd, 3.0) * pow(1.0 - h, 6.0) * 0.28 * uDisc;
  col += uSunColor * (pow(sd, 90.0) * 0.16 + pow(sd, 900.0) * 0.5) * uDisc;
  col += uSunColor * smoothstep(0.99955, 0.99975, sd) * 5.0 * uDisc;
  #ifndef LOW
  if (uStars > 0.01 && d.y > 0.0) {
    vec2 sp = d.xz / (d.y + 0.35) * 46.0;
    vec2 cell = floor(sp);
    float r = hash(cell);
    vec2 c = fract(sp) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.7;
    // Sparse, small and steady, and none low over the sea, so they cannot be mistaken for snow.
    float star = step(0.94, r) * smoothstep(0.06, 0.0, length(c));
    star *= 0.8 + 0.2 * sin(uTime * (0.6 + r * 1.2) + r * 60.0);
    col += vec3(0.9, 0.95, 1.0) * star * uStars * 1.8 * smoothstep(0.08, 0.4, d.y);
  }
  // Aurora: two curtains ahead of the bot, each a wavy line on the sky with a sharp lower edge,
  // rays that fade upward, green below and violet above. Clouds are drawn over it.
  if (uAurora > 0.01 && d.y > 0.02) {
    vec2 ap = vec2(d.x, -d.z) / (d.y + 0.22);
    vec3 au = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      // The curtain's foot is a line that snakes and drifts; folds travel along it.
      float line = 3.3 + fi * 2.1 + (0.55 + fi * 0.4) * sin(ap.x * (0.8 + fi * 0.5) + uTime * (0.16 + fi * 0.06) + fi * 2.0)
        + 0.22 * sin(ap.x * 2.3 - uTime * 0.27 + fi) + 0.06 * sin(ap.x * 5.1 + uTime * 0.4 + fi * 3.0);
      float dv = line - ap.y;
      float rays = texture2D(tNoise, vec2(ap.x * 0.21 + fi * 0.37 + uTime * 0.012, uTime * 0.018 + fi * 0.5)).b;
      float pulse = 0.85 + 0.15 * sin(ap.x * 1.3 - uTime * 0.35 + fi * 1.7);
      float body = smoothstep(0.0, 0.12, dv) * exp(-dv * (0.75 + fi * 0.15)) * (0.3 + 1.1 * smoothstep(0.25, 0.8, rays)) * pulse;
      // Green at the foot, light pink in the middle, purple at the top; the split wanders along the curtain.
      float hue = dv + 0.35 * sin(ap.x * 0.9 + uTime * 0.18 + fi * 2.4);
      vec3 tint = mix(vec3(0.12, 1.0, 0.45), vec3(1.0, 0.5, 0.78), smoothstep(0.1, 0.55, hue));
      tint = mix(tint, vec3(0.55, 0.22, 1.0), smoothstep(0.9, 2.2, hue));
      au += tint * body * (1.0 - fi * 0.3);
    }
    col += au * uAurora * 0.9 * smoothstep(0.02, 0.16, d.y);
  }
  if (d.y > 0.0) {
    vec2 cp = d.xz / (d.y + 0.12) * 1.35 + vec2(uTime * 0.012, uTime * 0.004);
    float n = clouds(cp);
    float cover = smoothstep(1.0 - uCloud * 0.72, 1.0 - uCloud * 0.72 + 0.28, n + 0.2);
    float lit = smoothstep(0.3, 0.75, texture2D(tNoise, (cp + uSunDir.xz * 0.5) * 0.131 + 0.5).b);
    vec3 cc = mix(uCloudShade, uCloudLit, lit) + uSunColor * pow(sd, 6.0) * 0.25 * uDisc;
    col = mix(col, cc, cover * smoothstep(0.0, 0.12, d.y) * 0.92);
  }
  #endif
  col = mix(col, vec3(1.0), uFlash * 0.7);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Atmosphere {
  constructor(scene, world, water) {
    this.scene = scene;
    this.world = world;
    this.water = water;
    this.tod = 0;
    this.now = {};
    for (const k of COLORS) this.now[k] = new THREE.Color();
    this.now.dir = new THREE.Vector3();
    this.fog = new THREE.Color();
    this.night = 0;
    this.gut = 0;             // 0..1: inside the kraken (dark red flesh light)
    this.under = 0;           // 0..1: the route is under the sea (the dive); the game sets it
    this.aurora = 0.6;        // how strong the aurora is at full night, 0..1; the game raises it far from shore
    this.sky = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 3),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
        uniforms: {
          uZenith: { value: this.now.zen }, uHorizon: { value: this.fog }, uSunColor: { value: new THREE.Color() },
          uSunDir: { value: this.now.dir }, uCloudLit: { value: this.now.cloudLit }, uCloudShade: { value: this.now.cloudShade },
          tNoise: { value: water.uniforms.tRipple.value }, uTime: { value: 0 }, uStars: { value: 0 }, uCloud: { value: CLEAR.cloud }, uDisc: { value: 1 }, uFlash: { value: 0 }, uAurora: { value: 0 },
        },
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.sky.userData.noBend = true;
    scene.add(this.sky);
    scene.background = null;
    scene.fog = new THREE.Fog(0x9fd8f2, CLEAR.near, CLEAR.far);
  }

  setLow(low) {
    const m = this.sky.material;
    if (!!m.defines.LOW === low) return;
    if (low) m.defines.LOW = 1; else delete m.defines.LOW;
    m.needsUpdate = true;
  }

  // weather: { amount: { rain, snow }, flash }.  t: seconds, for clouds and star twinkle.
  update(tod, weather, t) {
    tod = ((tod % 1) + 1) % 1;
    this.tod = tod;
    let i = 1;
    while (i < KEYS.length - 1 && KEYS[i].t < tod) i++;
    const a = KEYS[i - 1], b = KEYS[i];
    let u = (tod - a.t) / Math.max(1e-5, b.t - a.t);
    u = u * u * (3 - 2 * u);
    const n = this.now;
    for (const k of COLORS) n[k].copy(a[k]).lerp(b[k], u);
    for (const k of SCALARS) n[k] = a[k] + (b[k] - a[k]) * u;
    n.dir.copy(a.dir).lerp(b.dir, u).normalize();
    this.night = n.night;

    const uw = this.under;
    if (uw > 0) {
      // Under water: everything far away is blue-green murk, and less light gets down here.
      n.hor.lerp(_t.set(0x0d5c78), uw); n.zen.lerp(_t.set(0x2aa6b8), uw * 0.9);
      n.cloudLit.lerp(_t.set(0x1a7f96), uw); n.cloudShade.lerp(_t.set(0x0d5c78), uw);
      n.hemiSky.lerp(_t.set(0x58c8d8), uw * 0.8); n.hemiGnd.lerp(_t.set(0x0a3a52), uw * 0.8);
      n.sun.lerp(_t.set(0x9fe8f0), uw * 0.7);
    }
    const gu = this.gut;
    if (gu > 0) {
      // Inside the kraken: warm red murk, pink light from the walls, a cold glow from the spots.
      n.hor.lerp(_t.set(0x3a0614), gu); n.zen.lerp(_t.set(0x5a0c20), gu);
      n.hemiSky.lerp(_t.set(0xff8a9a), gu * 0.85); n.hemiGnd.lerp(_t.set(0x3a0818), gu * 0.85);
      n.sun.lerp(_t.set(0xffc2b0), gu * 0.8);
    }
    const ar = weather.amount.rain * (1 - uw), as = weather.amount.snow * (1 - uw), flash = weather.flash * (1 - uw);
    const dim = 0.25 + 0.75 * (1 - n.night);            // weather greys are darker at night
    mixTint(n.hor, 0.9, dim, ar, as); mixTint(n.zen, 0.75, dim, ar, as); mixTint(n.cloudLit, 0.7, dim, ar, as);
    mixTint(n.cloudShade, 0.6, dim, ar, as); mixTint(n.shallow, 0.45, dim, ar, as); mixTint(n.deep, 0.3, dim, ar, as);
    const light = 1 + (RAIN.light - 1) * ar + (SNOW.light - 1) * as + flash * 0.6;
    const clearSky = Math.max(0, 1 - ar - as * 0.75);

    this.fog.copy(n.hor);
    if (flash > 0) this.fog.lerp(_t.set(0xf4f6ff), flash * 0.8);
    const fog = this.scene.fog;
    fog.color.copy(this.fog);
    fog.near = CLEAR.near + (RAIN.near - CLEAR.near) * ar + (SNOW.near - CLEAR.near) * as;
    fog.far = CLEAR.far + (RAIN.far - CLEAR.far) * ar + (SNOW.far - CLEAR.far) * as;
    if (uw > 0) { fog.near += (4 - fog.near) * uw; fog.far += (85 + (this.farBoost || 0) - fog.far) * uw; }
    if (gu > 0) { fog.near += (3 - fog.near) * gu; fog.far += (70 - fog.far) * gu; }

    const w = this.world;
    w.sun.color.copy(n.sun);
    w.sun.intensity = n.sunI * light * (0.35 + 0.65 * clearSky);
    w.hemi.color.copy(n.hemiSky);
    w.hemi.groundColor.copy(n.hemiGnd);
    w.hemi.intensity = n.hemiI * light;
    w.sunDir.copy(n.dir);
    w.setNight(n.night);

    const su = this.sky.material.uniforms;
    su.uSunColor.value.copy(n.sun);
    su.uTime.value = t;
    su.uStars.value = n.stars * clearSky * (1 - uw);
    su.uCloud.value = (CLEAR.cloud + (RAIN.cloud - CLEAR.cloud) * ar + (SNOW.cloud - CLEAR.cloud) * as) * (1 - uw);
    su.uDisc.value = n.disc * clearSky * (1 - uw);
    su.uFlash.value = flash;
    su.uAurora.value = this.aurora * clearSky * (1 - uw) * Math.min(1, Math.max(0, (n.night - 0.55) / 0.4)) ** 2;

    const e = _env;       // reused every frame
    e.deep = n.deep; e.shallow = n.shallow; e.zenith = n.zen; e.horizon = this.fog; e.sunColor = n.sun; e.sunDir = n.dir;
    e.sun = n.disc * clearSky * (n.night > 0.9 ? 0.55 : 1); e.light = light; e.fog = fog; e.rain = ar;
    this.water.setEnv(e);
  }
}
const _t = new THREE.Color();
const _env = {};
function mixTint(c, strength, dim, ar, as) {
  c.lerp(_t.copy(RAIN.tint).multiplyScalar(dim), ar * strength).lerp(_t.copy(SNOW.tint).multiplyScalar(dim), as * strength);
}
