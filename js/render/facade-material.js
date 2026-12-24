import * as THREE from 'three';
import { FACADE_ROWS } from './facades.js';
import { FACADE_CODE, toGlsl } from './facade-shader.js';

const FACADE_TABLE = FACADE_ROWS.map((row) => new THREE.Vector4(...row));

const CONSTANT = {
  day: { value: 0 },
  basis: { value: new THREE.Vector3(1, 1, 1) },
  windows: { value: new THREE.Vector3() },
};

const waiting = new Set();
const undressed = new Set();

export function facadesReady() {
  for (const dress of undressed) dress();
  undressed.clear();
  return Promise.all(waiting);
}

function photo(url) {
  const map = { value: null };
  const enabled = { value: 0 };
  const ready = new THREE.TextureLoader()
    .loadAsync(url)
    .then((texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      map.value = texture;
      enabled.value = 1;
    })
    .catch((error) => console.warn('Facade picture unavailable', url, error));
  waiting.add(ready);
  ready.then(() => waiting.delete(ready));
  return { map, enabled, ready };
}

const VERTEX = `
attribute vec4 style;
attribute float envSeed;
attribute vec4 color;
varying vec2 vFacadeAt;
varying vec3 vFacadePoint;
varying vec3 vFacadeNormal;
varying vec4 vFacadePaint;
flat varying vec4 vFacadeStyle;
flat varying float vFacadeSeed;
`;

const VERTEX_SET = `
#include <project_vertex>
vFacadeAt = uv;
vFacadePoint = (modelMatrix * vec4(transformed, 1.0)).xyz;
vFacadeNormal = mat3(modelMatrix) * normal;
vFacadePaint = color;
vFacadeStyle = floor(style * 255.0 + 0.5);
vFacadeSeed = envSeed;
`;

const FRAGMENT = `
varying vec2 vFacadeAt;
varying vec3 vFacadePoint;
varying vec3 vFacadeNormal;
varying vec4 vFacadePaint;
flat varying vec4 vFacadeStyle;
flat varying float vFacadeSeed;
uniform vec4 facadeTable[${FACADE_ROWS.length}];
uniform sampler2D facadeWalls;
uniform sampler2D facadeRooms;
uniform float facadeHasPhotos;
uniform float facadeOn;
uniform vec3 facadeBasis;
uniform vec3 facadeWindows;
${toGlsl(FACADE_CODE)}
`;

const SURFACE = (reach) => `
vec3 facadeEye = cameraPosition - vFacadePoint;
float facadeFar = length(facadeEye);
facadeEye /= facadeFar;
vec3 facadeOut = normalize(vFacadeNormal);
if (dot(facadeOut, facadeEye) < 0.0) facadeOut = -facadeOut;
vec3 facadeSide = normalize(vec3(-facadeOut.z, 0.0001, facadeOut.x));
float facadeAlong = dot(vFacadePoint, facadeSide);
vec2 facadeDx = dFdx(vFacadeAt);
vec2 facadeDy = dFdy(vFacadeAt);
vec2 facadeSpan = vec2(length(vec2(facadeDx.x, facadeDy.x)), length(vec2(facadeDx.y, facadeDy.y)));
int facadeRow = int(vFacadeAt.y < 1.0 ? vFacadeStyle.x : vFacadeStyle.y) * 4;
vec4 facadeRelief = facadeTable[facadeRow + 2];
mat4 front = facade(
  vFacadeAt,
  facadeSpan,
  vec3(dot(facadeEye, facadeSide), facadeEye.y, abs(dot(facadeEye, facadeOut))),
  facadeTable[facadeRow],
  facadeTable[facadeRow + 1],
  facadeRelief,
  facadeTable[facadeRow + 3],
  vec4(vFacadeStyle.z, vFacadeSeed, vFacadeStyle.w, vFacadePaint.a),
  vFacadePaint.rgb,
  vFacadePoint.y,
  facadeAlong
);
vec3 facadeStone = vec3(1.0);
vec2 facadeMetre = vec2(facadeAlong, vFacadePoint.y) * 0.43;
vec2 facadeTile = abs(fract(facadeMetre * 0.5) * 2.0 - 1.0) * 0.49 + 0.005;
vec2 facadeTileX = dFdx(facadeMetre) * 0.49;
vec2 facadeTileY = dFdy(facadeMetre) * 0.49;
bool facadeBricks = abs(facadeRelief.w - 1.0) < 0.5;
if (facadeHasPhotos > 0.0) {
  if (facadeBricks)
    facadeStone = mix(vec3(1.0), textureGrad(facadeWalls, facadeTile + vec2(0.0, 0.5), facadeTileX, facadeTileY).rgb / vec3(0.24, 0.075, 0.056), 0.72);
  else if (facadeRelief.w < 0.5) {
    float grain = textureGrad(facadeWalls, facadeTile + vec2(0.5, 0.5), facadeTileX, facadeTileY).g;
    float calm = textureLod(facadeWalls, facadeTile + vec2(0.5, 0.5), 4.5).g;
    facadeStone = vec3(clamp(grain / calm, 0.72, 1.24) * 0.6 + 0.4);
  }
}
diffuseColor.rgb = mix(front[0].rgb * mix(facadeStone, vec3(1.0), front[3].x), vFacadePaint.rgb * 0.86,
  smoothstep(${(reach * 0.6).toFixed(1)}, ${(reach * 0.9).toFixed(1)}, facadeFar));
float facadeNear = 1.0 - smoothstep(${(reach * 0.6).toFixed(1)}, ${(reach * 0.9).toFixed(1)}, facadeFar);
`;

const GLASS = `
{
  vec3 facadeRay = reflect(-facadeEye, facadeOut);
  float kind = front[2].z;
  vec3 inside = front[1].rgb;
  vec3 street = facadeReflection(facadeRay, front[2].w);
  float detail = (1.0 - smoothstep(26.0, 70.0, facadeFar)) * facadeHasPhotos;
  if (detail > 0.0 && facadeTable[facadeRow + 3].x < 0.5) {
    vec2 cell = vec2(kind > 1.5 ? 1.0 : 0.0, kind > 0.5 && kind < 2.5 ? 1.0 : 0.0);
    vec2 scale = vec2(1.0, 0.87);
    vec3 room = textureGrad(facadeRooms, (cell + front[2].xy) * 0.5, facadeDx * scale, facadeDy * scale).rgb;
    inside = mix(inside, room * vec3(0.98, 0.94, 0.88) * 1.25, detail * 0.8);
  }
  float daylight = mix(1.0, max(0.055, facadeBasis.g), facadeOn);
  float grazing = 1.0 - abs(dot(facadeOut, facadeEye));
  float mirror = 0.17 + 0.6 * grazing * grazing * grazing;
  vec3 pane = mix(inside * 0.72, street, mirror) * daylight;
  float evening = front[2].w;
  float lit = step(evening, facadeWindows.x) * facadeOn;
  float hue = fract(evening * 57.3 + vFacadeSeed * 9.1);
  vec3 lamp = mix(vec3(1.0, 0.44, 0.13), vec3(1.0, 0.68, 0.36), hue);
  if (hue > 0.93) lamp = vec3(0.4, 0.55, 0.9) * 0.6;
  pane += lamp * lit * front[1].a * (0.26 + 0.6 * fract(hue * 7.7));
  outgoingLight = mix(outgoingLight, pane, front[0].a * facadeNear);
}
#include <opaque_fragment>
`;

export function facadePhotos() {
  return {
    walls: photo(new URL('../../assets/textures/walls.webp', import.meta.url).href),
    rooms: photo(new URL('../../assets/textures/apartments.webp', import.meta.url).href),
  };
}

export function facadeMaterial({ renderer = null, patch = null, shared = null, photos = null, reach = 350 } = {}) {
  const simple = !!renderer?.userData?.lowEnd;
  const base = { side: THREE.DoubleSide };
  const material =
    photos && !simple
      ? new THREE.MeshStandardMaterial({ ...base, roughness: 0.9, metalness: 0, envMapIntensity: 0.3 })
      : new THREE.MeshLambertMaterial(base);
  if (patch) patch(material);
  const ready = photos && Promise.all(Object.values(photos).map((p) => p.ready));
  const gpu = renderer?.gpuSurfaces;
  if (gpu) {
    const dress = () => gpu.masonry(material, FACADE_TABLE, photos, gpu.uniforms, reach);
    if (!gpu.uniforms) undressed.add(dress);
    else if (ready) ready.then(dress);
    else dress();
    return material;
  }
  const loaded = { value: 0 };
  ready?.then(() => (loaded.value = Object.values(photos).every((p) => p.enabled.value) ? 1 : 0));
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + ':facade:' + reach;
  material.onBeforeCompile = (shader, r) => {
    before.call(material, shader, r);
    const light = shared?.() || null;
    Object.assign(shader.uniforms, {
      facadeTable: { value: FACADE_TABLE },
      facadeWalls: photos?.walls.map || { value: null },
      facadeRooms: photos?.rooms.map || { value: null },
      facadeHasPhotos: loaded,
      facadeOn: light?.envOn || CONSTANT.day,
      facadeBasis: light?.envBas || CONSTANT.basis,
      facadeWindows: light?.envWinOn || CONSTANT.windows,
    });
    shader.vertexShader = VERTEX + shader.vertexShader.replace('#include <project_vertex>', VERTEX_SET);
    shader.fragmentShader =
      FRAGMENT +
      shader.fragmentShader
        .replace('#include <map_fragment>', SURFACE(reach))
        .replace('#include <opaque_fragment>', GLASS);
  };
  return material;
}
