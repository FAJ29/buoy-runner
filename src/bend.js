// Curved-world effect: everything ahead of the player is pushed sideways and
// up/down by an amount that grows with the square of its distance ahead.
// Only the drawing bends; lanes, positions and collisions stay straight.
import * as THREE from 'three';

export const bendUniforms = {
  uBend: { value: new THREE.Vector2(0, 0) },
  uBendOrigin: { value: 0 },
};

const patched = new WeakSet();

export function bendMaterial(mat) {
  if (!mat || patched.has(mat)) return;
  patched.add(mat);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.uBend = bendUniforms.uBend;
    shader.uniforms.uBendOrigin = bendUniforms.uBendOrigin;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uBend;\nuniform float uBendOrigin;')
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 bendWorld = modelMatrix * mvPosition;
        float bendAhead = max( 0.0, uBendOrigin - bendWorld.z );
        bendWorld.xy += uBend * bendAhead * bendAhead;
        mvPosition = viewMatrix * bendWorld;
        gl_Position = projectionMatrix * mvPosition;`);
  };
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|bend';
  mat.needsUpdate = true;
}

export function bendObject(obj) {
  obj.traverse((o) => {
    if (!o.material) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach(bendMaterial);
  });
}

// Smoothly varying bend for a given distance along the run.
export function updateBend(distance, originZ, strength) {
  const d = distance;
  const x = 0.0011 * (Math.sin(d * 0.0042) + 0.6 * Math.sin(d * 0.0097 + 1.3));
  const y = 0.00035 * Math.sin(d * 0.0061 + 2.0);
  // Start the first bend gently.
  const ramp = Math.min(1, d / 150);
  bendUniforms.uBend.value.set(x * ramp * strength, y * ramp * strength);
  bendUniforms.uBendOrigin.value = originZ;
}
