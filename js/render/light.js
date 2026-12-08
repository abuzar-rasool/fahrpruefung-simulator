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
