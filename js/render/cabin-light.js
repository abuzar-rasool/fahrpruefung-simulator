import * as THREE from 'three';

export const POINTS = 20;
export const STRETCH = 8;
const ABOVE = 2.5;
const DASH = [1.9, 1.1, -0.2];
const OUTSIDE = /^(BodyPaint|Paint|Tyre|Glass|Screen|Lens)$/;

export const CABIN = {
  cabinAt: { value: new THREE.Vector3() },
  cabinStep: { value: new THREE.Vector3() },
};

const heading = new THREE.Vector3();
const sunward = new THREE.Vector3();

export function cabinFrame(car, toSun) {
  car.updateWorldMatrix(true, false);
  const { cabinAt, cabinStep } = CABIN;
  sunward.copy(toSun).normalize();
  car.localToWorld(cabinAt.value.set(...DASH)).addScaledVector(sunward, ABOVE);
  heading.setFromMatrixColumn(car.matrixWorld, 0).normalize();
  cabinStep.value.copy(heading).multiplyScalar(STRETCH / (POINTS - 1));
}

const SHADOWED = '#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0';
const WORLD_SHADE = /getShadow\( directionalShadowMap\[ i \].*?vDirectionalShadowCoord\[ i \] \)/;
const f = (v) => v.toFixed(3);

const VERTEX_HEAD = `
uniform vec3 cabinAt;
uniform vec3 cabinStep;
varying vec3 vCabinAt;
varying vec3 vCabinStep;
`;
const VERTEX = `
${SHADOWED}
  vCabinAt = (directionalShadowMatrix[ 0 ] * vec4(cabinAt, 1.0)).xyz;
  vCabinStep = (directionalShadowMatrix[ 0 ] * vec4(cabinStep, 0.0)).xyz;
#endif
`;
const FRAGMENT_HEAD = `
varying vec3 vCabinAt;
varying vec3 vCabinStep;
${SHADOWED}
float cabinLight() {
  float open = 0.0;
  for (int k = 0; k < ${POINTS}; k++)
    open += texture(directionalShadowMap[ 0 ], vCabinAt + vCabinStep * (float(k) - ${f((POINTS - 1) / 2)}));
  return mix(1.0, open / ${f(POINTS)}, directionalLightShadows[ 0 ].shadowIntensity);
}
#endif
`;

export function cabinShader(shader) {
  Object.assign(shader.uniforms, CABIN);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>' + VERTEX_HEAD)
    .replace('#include <shadowmap_vertex>', '#include <shadowmap_vertex>' + VERTEX);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>' + FRAGMENT_HEAD)
    .replace(
      '#include <lights_fragment_begin>',
      THREE.ShaderChunk.lights_fragment_begin.replace(WORLD_SHADE, 'cabinLight()'),
    );
}

export function calmCabin(car, sun, nodes) {
  const seen = new Set();
  car.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      if (seen.has(m) || OUTSIDE.test(m.name) || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial)) continue;
      seen.add(m);
      if (nodes) {
        nodes.cabinShade(m, sun, CABIN);
        continue;
      }
      const before = m.onBeforeCompile;
      const key = 'cabin' + m.customProgramCacheKey();
      m.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        cabinShader(shader);
      };
      m.customProgramCacheKey = () => key;
    }
  });
  return seen.size;
}
