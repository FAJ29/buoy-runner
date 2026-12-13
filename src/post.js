// Post-processing: the scene is drawn into a high-range, multisampled buffer, bright parts are
// blurred into a soft glow (bloom), and one final pass adds the glow, tone maps, grades the colour
// and writes to the screen. Nine small extra passes per frame, all but one at half size or less.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const PREFILTER = /* glsl */`
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold; uniform float uKnee; uniform float uScale;
varying vec2 vUv;
void main() {
  vec2 st = vUv * uScale;                      // the scene fills only the lower-left uScale of its buffer
  vec3 c = texture2D(tMap, st + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tMap, st + uTexel * vec2(1.0, -1.0)).rgb
         + texture2D(tMap, st + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tMap, st + uTexel * vec2(1.0, 1.0)).rgb;
  c = min(c * 0.25, vec3(12.0));
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  gl_FragColor = vec4(c * max(soft, br - uThreshold) / max(br, 1e-4), 1.0);
}`;

const DOWN = /* glsl */`
uniform sampler2D tMap; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tMap, vUv).rgb * 4.0;
  c += texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0)).rgb
     + texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c * 0.125, 1.0);
}`;

const UP = /* glsl */`
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uGain; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0)).rgb
         + texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += 2.0 * (texture2D(tMap, vUv + uTexel * vec2(0.0, 1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(0.0, -1.0)).rgb
            + texture2D(tMap, vUv + uTexel * vec2(1.0, 0.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(-1.0, 0.0)).rgb);
  c += 4.0 * texture2D(tMap, vUv).rgb;
  gl_FragColor = vec4(c * (uGain / 16.0), 1.0);
}`;

// The lens drops are worked out in a small texture (DROP_W x DROP_H), not for every pixel of the screen:
// about 30 times less work at phone resolution. xy: how far the picture is pushed, z: how much drop.
const DROP_W = 256, DROP_H = 512;
const DROPS = /* glsl */`
uniform float uWet, uTime, uAspect, uFrost;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// Water on the lens. Each cell of a grid may hold one drop that runs down its column. Returns how far
// the picture behind the drop is pushed (xy) and how much drop there is (z).
vec3 drops(vec2 uv, vec2 grid, float t, float amount) {
  vec2 st = uv * grid;
  float col = floor(st.x);
  st.y += t * (0.12 + 0.5 * hash(vec2(col, 7.0))) + hash(vec2(col, 3.0)) * 9.0;
  vec2 id = floor(st), gv = fract(st) - 0.5;
  float n = hash(id);
  if (hash(id + 17.0) > amount) return vec3(0.0);
  vec2 p = gv - vec2((n - 0.5) * 0.6 + 0.04 * sin(st.y * 5.0 + n * 6.0), (fract(n * 7.3) - 0.5) * 0.5);
  p.y *= grid.x / grid.y;                              // round, whatever the cell's shape
  p.y *= p.y > 0.0 ? 0.75 : 1.0;                       // a little tail above
  float size = 0.1 + 0.12 * fract(n * 13.7);
  float d = length(p) / size;
  float m = smoothstep(1.0, 0.75, d);
  return vec3(-p / size * m * (0.35 + 0.65 * d), m);
}
// Frost that creeps in from the edges of the screen: ice crystals as the cells of a point pattern,
// bright along the cell edges, with a ragged front that moves toward the middle as uFrost grows.
float frost(vec2 a) {
  if (uFrost < 0.01) return 0.0;
  float edge = min(min(vUv.x, 1.0 - vUv.x) * uAspect, min(vUv.y, 1.0 - vUv.y));
  // The front is ragged along the edge and reaches farther into the corners.
  float corner = min(vUv.x, 1.0 - vUv.x) * uAspect + min(vUv.y, 1.0 - vUv.y);
  float ragged = 0.5 * sin(a.x * 23.0 + sin(a.y * 17.0) * 1.7) + 0.35 * sin(a.y * 31.0 + a.x * 11.0) + 0.15 * sin(uTime * 0.5 + a.y * 47.0);
  float reach = uFrost * (0.055 + 0.02 * ragged);
  float body = smoothstep(reach, reach * 0.25, edge) + 0.6 * smoothstep(reach * 4.2, reach * 2.0, corner);
  if (body < 0.004) return 0.0;                            // the middle of the screen: no crystal work at all
  vec2 p = a * 30.0, id = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(float(i), float(j));
    vec2 c = o + vec2(hash(id + o), hash(id + o + 31.7)) - f;
    float d = dot(c, c);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  float facet = sqrt(d2) - sqrt(d1);                       // 0 on a crystal's edge
  return min(1.0, body) * (0.3 + 0.7 * smoothstep(0.16, 0.0, facet));
}
void main() {
  vec2 a = vec2(vUv.x * uAspect, vUv.y);
  vec3 d1 = drops(a, vec2(7.0, 3.5), uTime, uWet * 0.55);
  vec3 d2 = drops(a + 0.37, vec2(15.0, 9.0), uTime * 0.6, uWet * 0.45);
  gl_FragColor = vec4((d1.xy * 0.035 + d2.xy * 0.016) / 0.1 + 0.5, max(d1.z, d2.z), frost(a));
}`;

const FINAL = /* glsl */`
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tDrops;
uniform float uBloom, uExposure, uVignette, uRadial, uSaturation, uFlash, uWet, uFrost, uScale;
uniform vec2 uSceneMax;     // the last texel centre of the scene's drawn area, in uv
varying vec2 vUv;
// Khronos PBR Neutral: leaves mid-tones and hues alone, rolls bright values off instead of clipping.
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= offset;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float d = 0.24;
  float newPeak = 1.0 - d * d / (peak + d - 0.76);
  c *= newPeak / peak;
  float g = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);
  return mix(c, vec3(newPeak), g);
}
vec3 toSRGB(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 off = vUv - 0.5;
  vec2 uv = vUv;
  float wet = 0.0;
  float ice = 0.0;
  if (uWet > 0.01 || uFrost > 0.01) {             // drops and frost come ready-made from a small texture: one read per pixel
    vec4 d = texture2D(tDrops, vUv);
    uv += (d.xy - 0.5) * 0.1;                     // each drop is a small lens
    wet = d.z;
    ice = d.a;
  }
  vec3 c = texture2D(tScene, min(uv * uScale, uSceneMax)).rgb;
  c *= 1.0 + wet * 0.12;
  // Speed boost: streak the picture out from the centre. The streak is too short to see in the middle of
  // the screen, so the inner circle (about a third of the pixels) skips the extra reads.
  if (uRadial > 0.001 && dot(off, off) > 0.03) {
    float amt = uRadial * 0.07 * dot(off, off) * 4.0;
    for (int i = 1; i < 4; i++) c += texture2D(tScene, min((uv - off * amt * 1.7 * float(i)) * uScale, uSceneMax)).rgb;      // 3 extra reads, spaced wider
    c /= 4.0;
  }
  c += texture2D(tBloom, uv).rgb * uBloom;
  c *= uExposure;
  c = neutral(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  c *= 1.0 - uVignette * dot(off, off) * 1.6;
  c = mix(c, vec3(0.82, 0.91, 1.0) * (0.75 + 0.25 * l), ice * 0.9);      // frost on the lens
  c = mix(c, vec3(1.0), uFlash);
  c = toSRGB(c) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;

const LEVELS = 5;

export class Post {
  constructor(renderer) {
    this.r = renderer;
    const hdr = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
    this.type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.hdr = hdr;
    this.bloom = true;
    this.samples = 4;
    this.w = 0; this.h = 0;
    // Resolution scale, 0.7..1: the scene is drawn into the lower-left part of its buffer only. Changing it
    // costs nothing (no new buffer, no shader change), so the game can lower it for a heavy moment.
    this.scale = 1;
    this.sceneRT = null;
    this.mips = [];
    this.cam = new THREE.Camera();
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mat = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
    this.mPre = mat(PREFILTER, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.0 }, uKnee: { value: 0.35 }, uScale: { value: 1 } });
    this.mDown = mat(DOWN, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = mat(UP, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
      { blending: THREE.AdditiveBlending, transparent: true });
    this.mFinal = mat(FINAL, {
      tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 0.55 }, uExposure: { value: 1 },
      uVignette: { value: 0.28 }, uRadial: { value: 0 }, uSaturation: { value: 1.08 }, uFlash: { value: 0 }, uWet: { value: 0 }, uFrost: { value: 0 }, uScale: { value: 1 }, uSceneMax: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uAspect: { value: 1 }, tDrops: { value: null },
    });
    // Made once and kept: nothing is allocated when the rain starts.
    this.dropRT = new THREE.WebGLRenderTarget(DROP_W, DROP_H, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.mDrops = mat(DROPS, { uWet: this.mFinal.uniforms.uWet, uFrost: this.mFinal.uniforms.uFrost, uTime: this.mFinal.uniforms.uTime, uAspect: this.mFinal.uniforms.uAspect });
    this.mFinal.uniforms.tDrops.value = this.dropRT.texture;
    this.dropsReady = false;
    this.dropTick = 0;
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.black.needsUpdate = true;
    this.quad = new THREE.Mesh(tri, this.mPre);
    this.quad.frustumCulled = false;
    this.u = this.mFinal.uniforms;
  }

  // w, h in real pixels.
  setSize(w, h, samples = this.samples) {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h && samples === this.samples && this.sceneRT) return;
    this.w = w; this.h = h; this.samples = samples;
    this.mFinal.uniforms.uAspect.value = w / h;
    this.dispose();
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: this.type, samples, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    let mw = w, mh = h;
    for (let i = 0; i < LEVELS; i++) {
      mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1);
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, {
        type: this.type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }));
    }
  }

  dispose() {
    this.sceneRT?.dispose();
    this.sceneRT = null;
    for (const m of this.mips) m.dispose();
    this.mips.length = 0;
  }

  _pass(material, src, dst) {
    material.uniforms.tMap.value = src.texture;
    material.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
    this.quad.material = material;
    this.r.setRenderTarget(dst);
    this.r.render(this.quad, this.cam);
  }

  render(scene, camera) {
    const r = this.r;
    const s = this.scale, rt = this.sceneRT;
    const vw = Math.max(2, Math.round(this.w * s)), vh = Math.max(2, Math.round(this.h * s));
    rt.viewport.set(0, 0, vw, vh);
    this.mPre.uniforms.uScale.value = this.u.uScale.value = s;
    this.u.uSceneMax.value.set((vw - 0.5) / this.w, (vh - 0.5) / this.h);
    r.setRenderTarget(rt);
    r.render(scene, camera);
    const auto = r.autoClear, shadowAuto = r.shadowMap.autoUpdate;
    r.autoClear = false;
    r.shadowMap.autoUpdate = false;
    if (this.bloom) {
      const m = this.mips;
      this._pass(this.mPre, this.sceneRT, m[0]);
      for (let i = 1; i < m.length; i++) this._pass(this.mDown, m[i - 1], m[i]);
      for (let i = m.length - 1; i > 1; i--) this._pass(this.mUp, m[i], m[i - 1]);   // stop at quarter size: the glow is soft anyway
    }
    // Drops move, so they are redrawn every frame. Frost hardly moves: every sixth frame is enough.
    this.dropTick = (this.dropTick + 1) % 6;
    if (this.u.uWet.value > 0.01 || (this.u.uFrost.value > 0.01 && this.dropTick === 0) || !this.dropsReady) {      // the first frame draws it once, so its shader is ready before any rain
      this.dropsReady = true;
      this.quad.material = this.mDrops;
      r.setRenderTarget(this.dropRT);
      r.render(this.quad, this.cam);
    }
    this.u.tScene.value = this.sceneRT.texture;
    this.u.tBloom.value = this.bloom ? this.mips[1].texture : this.black;
    this.quad.material = this.mFinal;
    r.setRenderTarget(null);
    r.render(this.quad, this.cam);
    r.autoClear = auto;
    r.shadowMap.autoUpdate = shadowAuto;
  }
}
