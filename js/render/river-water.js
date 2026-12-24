import * as THREE from 'three';
import { TAU, mulberry32 } from '../core/util.js';
import { RIVER_ORDER } from './river.js';

export const WATER = {
  colour: 0x2c3a30,
  plain: 0x3f545b,
  shore: [0.03, 0.042, 0.026],
  sky: [0.01, 0.2],
  waves: [
    { metres: 11, drift: [0.021, 0.012], slope: 0.05 },
    { metres: 4.3, drift: [-0.034, 0.041], slope: 0.045 },
    { metres: 31, drift: [0.006, -0.009], slope: 0.035 },
  ],
};
const SIZE = 128;

export function ripples() {
  const chance = mulberry32(4);
  const waves = Array.from({ length: 36 }, () => {
    const length = 1 + Math.floor(chance() ** 1.6 * 15);
    const turn = chance() * TAU;
    const kx = Math.round(Math.cos(turn) * length);
    const kz = Math.round(Math.sin(turn) * length);
    return { kx, kz, at: chance() * TAU, high: 1 / Math.max(1, Math.hypot(kx, kz)) ** 1.15 };
  });
  const slopes = new Float32Array(SIZE * SIZE * 2);
  let most = 0;
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      const k = 2 * (j * SIZE + i);
      for (const { kx, kz, at, high } of waves) {
        const c = Math.cos(((kx * i + kz * j) / SIZE) * TAU + at) * high;
        slopes[k] += c * kx;
        slopes[k + 1] += c * kz;
      }
      most = Math.max(most, Math.abs(slopes[k]), Math.abs(slopes[k + 1]));
    }
  const pixels = new Uint8Array(SIZE * SIZE * 4).fill(255);
  for (let k = 0; k < SIZE * SIZE; k++)
    for (const side of [0, 1]) pixels[4 * k + side] = Math.round(127.5 + (127.5 * slopes[2 * k + side]) / most);
  const map = new THREE.DataTexture(pixels, SIZE, SIZE);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

const f = (v) => v.toFixed(4);

function flowing(m, map, shared) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      ripples: { value: map },
      riverTime: shared.envT,
      riverLight: shared.envBas,
      riverRain: shared.envRain,
    });
    sh.vertexShader =
      'varying vec3 riverPoint;\n' +
      sh.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nriverPoint = (modelMatrix * vec4(transformed, 1.)).xyz;',
      );
    const waves = WATER.waves
      .map(
        ({ metres, drift, slope }) =>
          `riverSlope += (texture2D(ripples, riverPoint.xz * ${f(1 / metres)} + riverTime * vec2(${drift.map(f)})).rg - .5) * ${f(slope * 2)};`,
      )
      .join('\n');
    sh.fragmentShader =
      'varying vec3 riverPoint; uniform sampler2D ripples; uniform float riverTime, riverRain; uniform vec3 riverLight;\n' +
      sh.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `
          vec2 riverSlope = vec2(0.);
          ${waves}
          riverSlope *= 1. + riverRain;
          vec3 riverUp = normalize(vec3(-riverSlope.x, 1., -riverSlope.y));
          normal = normalize((viewMatrix * vec4(riverUp, 0.)).xyz);
          vec3 riverEye = normalize(cameraPosition - riverPoint);
          float riverSky = smoothstep(${WATER.sky.map(f)}, reflect(-riverEye, riverUp).y) * vColor.r;
          float riverEdge = .02 + .98 * pow(1. - max(dot(riverUp, riverEye), 0.), 5.);
        `,
        )
        .replace(
          '#include <lights_physical_fragment>',
          '#include <lights_physical_fragment>\nmaterial.specularColor *= riverSky; material.specularF90 *= riverSky;',
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(${WATER.shore.map(f)}) * riverLight * (1. - riverSky) * riverEdge * vColor.r * 3.;`,
        );
  };
  m.customProgramCacheKey = () => 'river';
}

export function waterMaterial(renderer, shared) {
  const simple = !!renderer?.userData?.lowEnd || !shared;
  if (simple) return new THREE.MeshLambertMaterial({ color: WATER.plain, vertexColors: true, side: THREE.DoubleSide });
  const m = new THREE.MeshPhysicalMaterial({
    color: WATER.colour,
    vertexColors: true,
    roughness: 0.09,
    metalness: 0,
    ior: 1.33,
    envMapIntensity: 1,
    side: THREE.DoubleSide,
  });
  const map = ripples();
  if (renderer.gpuSurfaces) renderer.gpuSurfaces.river(m, map, WATER, shared());
  else flowing(m, map, shared());
  return m;
}

export function cabinBeforeRiver(car) {
  car.traverse((o) => {
    const hidesNothing = [].concat(o.material || []).some((m) => m.transparent || !m.depthTest);
    if (o.isMesh && !o.renderOrder && !hidesNothing) o.renderOrder = RIVER_ORDER.car;
  });
}
