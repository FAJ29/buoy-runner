// The sea: a large plane that follows the player. Big swells move the surface itself; small
// ripples, the sky reflection, the sun's glitter path and the foam are worked out per pixel.
import * as THREE from 'three';
import { bendUniforms } from './bend.js';

export const WATER_Y = -0.7;
const SIZE = 320, SEG_X = 96, SEG_Z = 160;
const STEP_Z = SIZE / SEG_Z;

// Tiling ripple texture: RG = surface slope, B = foam pattern.
function rippleTexture(n = 128) {
  const lattice = (period, seed) => {
    const g = new Float32Array(period * period);
    let a = seed;
    for (let i = 0; i < g.length; i++) { a = (a * 1664525 + 1013904223) >>> 0; g[i] = a / 4294967296; }
    return (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      let fx = x - xi, fy = y - yi;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const at = (i, j) => g[(((j % period) + period) % period) * period + (((i % period) + period) % period)];
      return (at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy;
    };
  };
  const octs = [[4, 1, 1], [8, 0.5, 2], [16, 0.25, 3], [32, 0.125, 4]].map(([p, a, s]) => ({ f: lattice(p, s * 7919), p, a }));
  const foamO = [[6, 1, 11], [12, 0.5, 12], [24, 0.3, 13]].map(([p, a, s]) => ({ f: lattice(p, s * 104729), p, a }));
  const hgt = new Float32Array(n * n), data = new Uint8Array(n * n * 4);
  const H = (x, y) => octs.reduce((s, o) => s + o.a * o.f(x / n * o.p, y / n * o.p), 0);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) hgt[y * n + x] = H(x, y);
  const at = (x, y) => hgt[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 6, dy = (at(x, y + 1) - at(x, y - 1)) * 6;
      const foam = foamO.reduce((s, o) => s + o.a * o.f(x / n * o.p, y / n * o.p), 0) / 1.8;
      const i = (y * n + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 + dx * 127));
      data[i + 1] = Math.max(0, Math.min(255, 128 + dy * 127));
      data[i + 2] = Math.max(0, Math.min(255, foam * 255));
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export const WAVES = /* glsl */`
uniform vec2 uSwellZone;      // distance from shore where the big swell starts and ends (the solar farm)
// Four swells: xy = direction * wavenumber, z = height, w = speed.
const vec4 W0 = vec4(0.19, 0.11, 0.085, 0.9);
const vec4 W1 = vec4(-0.13, 0.27, 0.06, 1.2);
const vec4 W2 = vec4(0.07, -0.41, 0.035, 1.6);
const vec4 W3 = vec4(-0.33, -0.23, 0.03, 1.9);
float swell(vec2 p, float t, out vec2 slope) {
  float h = 0.0; slope = vec2(0.0);
  float a;
  a = dot(W0.xy, p) + t * W0.w; h += W0.z * sin(a); slope += W0.z * W0.xy * cos(a);
  a = dot(W1.xy, p) + t * W1.w; h += W1.z * sin(a); slope += W1.z * W1.xy * cos(a);
  a = dot(W2.xy, p) + t * W2.w; h += W2.z * sin(a); slope += W2.z * W2.xy * cos(a);
  a = dot(W3.xy, p) + t * W3.w; h += W3.z * sin(a); slope += W3.z * W3.xy * cos(a);
  return h;
}
// The surface height that everything floating must agree on. The water is kept calm right at the
// walkway so it never climbs over the pontoons. A longer, taller swell rolls in the open sea, and
// it is about three times taller through the solar farm, so the membranes there visibly flex.
const vec4 W4 = vec4(0.07, 0.23, 0.2, 1.15);
float sea(vec2 p, float t, out vec2 slope) {
  float k = 0.35 + 0.65 * smoothstep(3.0, 9.0, abs(p.x));
  float zone = smoothstep(uSwellZone.x - 50.0, uSwellZone.x + 30.0, -p.y) * (1.0 - smoothstep(uSwellZone.y - 30.0, uSwellZone.y + 50.0, -p.y));
  float far = smoothstep(7.0, 19.0, abs(p.x)) * W4.z * (1.0 + 2.3 * zone);
  float a = dot(W4.xy, p) + t * W4.w;
  float h = swell(p, t, slope) * k + far * sin(a);
  slope = slope * k + far * W4.xy * cos(a);
  return h;
}`;

export const seaUniforms = { uSeaTime: { value: 0 }, uSwellZone: { value: new THREE.Vector2(1e6, 1e6) } };

// A vertex-coloured material for things that float. perVertex true: every vertex takes the sea's
// height, so the mesh bends with the waves (the solar membrane). false: the whole thing heaves with
// the sea under its origin (boats, buoys). For instanced meshes only.
export function seaMaterial(perVertex) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSeaTime = seaUniforms.uSeaTime;
    shader.uniforms.uSwellZone = seaUniforms.uSwellZone;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uSeaTime;\n${WAVES}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec2 seaSlope;
        vec4 seaAt = modelMatrix * instanceMatrix * vec4(${perVertex ? 'position' : 'vec3(0.0)'}, 1.0);
        float seaH = sea(seaAt.xz, uSeaTime, seaSlope) / length(instanceMatrix[1].xyz);
        ${perVertex ? '// Lean the normal with the surface. The island only turns about Y, so the transpose undoes it.\n        objectNormal = normalize(objectNormal + (vec3(-seaSlope.x, 0.0, -seaSlope.y) * mat3(instanceMatrix)) * step(0.5, objectNormal.y));' : ''}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n        transformed.y += seaH;');
  };
  m.customProgramCacheKey = () => 'sea-' + perVertex;
  return m;
}

const VERT = /* glsl */`
uniform float uTime; uniform vec2 uBend; uniform float uBendOrigin;
varying vec3 vWorld; varying float vDepth; varying float vH; varying vec2 vSlope;
${WAVES}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec2 s, sw;
  vH = sea(w.xz, uTime, s);
  // The slope for the shading: the whole small swell plus the open-sea swell. Worked out here, per vertex
  // (a 3.3 x 2 m grid, 4 to 6 points along the shortest swell), not again for every pixel.
  swell(w.xz, uTime, sw);
  vSlope = s + sw * (1.0 - (0.35 + 0.65 * smoothstep(3.0, 9.0, abs(w.x))));
  w.y += vH;
  vWorld = w.xyz;
  float ahead = max(0.0, uBendOrigin - w.z);
  w.xy += uBend * ahead * ahead;
  vec4 mv = viewMatrix * w;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */`
uniform sampler2D tRipple;
uniform vec3 uDeep, uShallow, uZenith, uHorizon, uSunColor, uSunDir, uFogColor;
uniform float uTime, uFogNear, uFogFar, uSun, uLight, uRain;
varying vec3 vWorld; varying float vDepth; varying float vH; varying vec2 vSlope;
void main() {
  vec2 p = vWorld.xz;
  vec2 s = vSlope;
  vec3 r1 = texture2D(tRipple, p * 0.085 + vec2(uTime * 0.021, uTime * 0.013)).rgb;
  #ifdef LOW
  vec2 rip = (r1.rg - 0.5) * 2.0;
  float foamN = r1.b;
  #else
  vec3 r2 = texture2D(tRipple, p * 0.23 + vec2(-uTime * 0.034, uTime * 0.027)).rgb;
  vec2 rip = (r1.rg - 0.5) * 1.8 + (r2.rg - 0.5) * 1.2;
  float foamN = r1.b * 0.6 + r2.b * 0.4;
  #endif
  float far = clamp(vDepth / 120.0, 0.0, 1.0);          // ripples flatten toward the horizon
  vec3 N = normalize(vec3(-(s.x * 1.4 + rip.x * mix(0.34, 0.1, far) * (1.0 + uRain)), 1.0, -(s.y * 1.4 + rip.y * mix(0.34, 0.1, far) * (1.0 + uRain))));
  vec3 V = normalize(cameraPosition - vWorld);
  float nv = max(dot(N, V), 0.0);
  float fres = 0.03 + 0.97 * pow(1.0 - nv, 5.0);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 sky = mix(uHorizon, uZenith, pow(R.y, 0.45));
  vec3 body = mix(uDeep, uShallow, clamp(nv * 0.55 + vH * 2.2 + 0.12, 0.0, 1.0)) * uLight;
  vec3 col = mix(body, sky, fres);
  // Sun or moon on the water: a tight sparkle plus a broad sheen.
  float sr = max(dot(R, uSunDir), 0.0);
  col += uSunColor * (pow(sr, 420.0) * 26.0 + pow(sr, 36.0) * 0.32) * uSun;
  // Foam: lapping along the pontoons, and whitecaps on the taller swells.
  float edge = smoothstep(5.6, 3.7, abs(p.x));
  float lap = 0.5 + 0.5 * sin(p.y * 0.9 + uTime * 1.7 + foamN * 6.0);
  float foam = smoothstep(0.62, 0.8, foamN + edge * (0.42 + 0.16 * lap)) * edge;
  #ifndef LOW
  foam += smoothstep(0.1, 0.19, vH + (foamN - 0.5) * 0.12) * smoothstep(0.52, 0.7, foamN) * 0.8;
  #endif
  vec3 foamCol = (uHorizon * 0.55 + uSunColor * 0.5) * uLight;
  col = mix(col, foamCol, clamp(foam, 0.0, 1.0) * 0.85);
  col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vDepth));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Water {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG_X, SEG_Z);
    geo.rotateX(-Math.PI / 2);
    this.uniforms = {
      tRipple: { value: rippleTexture() },
      uTime: seaUniforms.uSeaTime, uSwellZone: seaUniforms.uSwellZone, uBend: bendUniforms.uBend, uBendOrigin: bendUniforms.uBendOrigin,
      uDeep: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uFogColor: { value: new THREE.Color() }, uFogNear: { value: 55 }, uFogFar: { value: 150 },
      uSun: { value: 1 }, uLight: { value: 1 }, uRain: { value: 0 },
    };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms }));
    this.mesh.frustumCulled = false;
    this.mesh.position.y = WATER_Y;
    this.mesh.userData.noBend = true;      // bends in its own shader
    scene.add(this.mesh);
  }

  setLow(low) {
    const m = this.mesh.material;
    if (!!m.defines.LOW === low) return;
    if (low) m.defines.LOW = 1; else delete m.defines.LOW;
    m.needsUpdate = true;
  }

  setEnv(e) {
    const u = this.uniforms;
    u.uDeep.value.copy(e.deep); u.uShallow.value.copy(e.shallow); u.uZenith.value.copy(e.zenith);
    u.uHorizon.value.copy(e.horizon); u.uSunColor.value.copy(e.sunColor); u.uSunDir.value.copy(e.sunDir);
    u.uFogColor.value.copy(e.fog.color); u.uFogNear.value = e.fog.near; u.uFogFar.value = e.fog.far;
    u.uSun.value = e.sun; u.uLight.value = e.light; u.uRain.value = e.rain;
  }

  update(playerZ, t) {
    // Move in whole grid steps so the swells do not shimmer against the moving mesh.
    this.mesh.position.z = Math.round((playerZ - SIZE / 2 + 55) / STEP_Z) * STEP_Z;
    this.uniforms.uTime.value = t;
  }
}
