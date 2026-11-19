import * as THREE from 'three';

THREE.ColorManagement.enabled = true;

export const illuminanceToScene = (lux, adaptation = 1) => (lux * adaptation) / 10000;

export const skyOutput = [
  'gl_FragColor = sRGBTransferEOTF(vec4(max(c, 0.0), 1.0));',
  '#include <tonemapping_fragment>',
  '#include <colorspace_fragment>',
].join('\n');
