// Post-processing: the scene is drawn into a high-range, multisampled buffer, bright parts are
// blurred into a soft glow (bloom), and one final pass adds the glow, tone maps, grades the colour
// and writes to the screen. Nine small extra passes per frame, all but one at half size or less.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const PREFILTER = /* glsl */`
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold; uniform float uKnee;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0)).rgb
         + texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0)).rgb;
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

const FINAL = /* glsl */`
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform float uBloom, uExposure, uVignette, uRadial, uSaturation, uFlash;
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
  vec3 c = texture2D(tScene, vUv).rgb;
  if (uRadial > 0.001) {                       // speed boost: streak the picture out from the centre
    float amt = uRadial * 0.07 * dot(off, off) * 4.0;
    for (int i = 1; i < 6; i++) c += texture2D(tScene, vUv - off * amt * float(i)).rgb;
    c /= 6.0;
  }
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c *= uExposure;
  c = neutral(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  c *= 1.0 - uVignette * dot(off, off) * 1.6;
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
    this.sceneRT = null;
    this.mips = [];
    this.cam = new THREE.Camera();
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mat = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
    this.mPre = mat(PREFILTER, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.0 }, uKnee: { value: 0.35 } });
    this.mDown = mat(DOWN, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = mat(UP, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
      { blending: THREE.AdditiveBlending, transparent: true });
    this.mFinal = mat(FINAL, {
      tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 0.55 }, uExposure: { value: 1 },
      uVignette: { value: 0.28 }, uRadial: { value: 0 }, uSaturation: { value: 1.08 }, uFlash: { value: 0 },
    });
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
    r.setRenderTarget(this.sceneRT);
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
    this.u.tScene.value = this.sceneRT.texture;
    this.u.tBloom.value = this.bloom ? this.mips[1].texture : this.black;
    this.quad.material = this.mFinal;
    r.setRenderTarget(null);
    r.render(this.quad, this.cam);
    r.autoClear = auto;
    r.shadowMap.autoUpdate = shadowAuto;
  }
}
