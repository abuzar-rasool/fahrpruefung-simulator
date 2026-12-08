import * as THREE from 'three';

THREE.ColorManagement.enabled = true;

export const illuminanceToScene = (lux, adaptation = 1) => (lux * adaptation) / 10000;

export const CLEAR_DAY = {
  sunC: 0xfff0d8,
  sunLux: 100000,
  hS: 0xb9d2ff,
  hG: 0x8f8a74,
  skyLux: 20000,
  exp: 1.02,
};

export const skyOutput = [
  'gl_FragColor = sRGBTransferEOTF(vec4(max(c, 0.0), 1.0));',
  '#include <tonemapping_fragment>',
  '#include <colorspace_fragment>',
].join('\n');

const sunLoop = [
  '\t\tdirectionalLightShadow = directionalLightShadows[ i ];',
  '\t\tdirectLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
  '\t\t#endif',
  '\t\tRE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
].join('\n');
const movingShadow = [
  '\t\t#if ( UNROLLED_LOOP_INDEX == 0 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )',
  '\t\tdirectLight.color *= receiveShadow ? getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.0;',
  '\t\t#endif',
].join('\n');

export function shadowOfMovingObjects() {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (chunk.includes('NUM_DIR_LIGHT_SHADOWS > 1') || !chunk.includes(sunLoop)) return false;
  const [head, shadowLine, endif, shade] = sunLoop.split('\n');
  THREE.ShaderChunk.lights_fragment_begin = chunk.replace(
    sunLoop,
    [
      head,
      shadowLine,
      movingShadow,
      endif,
      '\t\t#if ( UNROLLED_LOOP_INDEX == 0 ) || ( NUM_DIR_LIGHT_SHADOWS < 2 )',
      shade,
      '\t\t#endif',
    ].join('\n'),
  );
  return true;
}
