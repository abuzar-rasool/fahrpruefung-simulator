import { CITY_PICTURES } from './city-pictures.js';
import * as THREE from 'three';
import { frameLead, trafficPose } from './motion.js';
import { LAMP_LIMIT } from './tone.js';
import { CLEAR_DAY, illuminanceToScene, skyOutput } from './light.js';
import { upholsteryWeave } from './cabin-detail.js';
import { signalHousingGeometry } from './street-detail.js';
import { pictureTexture } from './pictures.js';
import { ENV_TEX, loadPictures, photoPending, roadFinish } from './surfaces.js';
import { TEXTURE_SCALE } from './road-geom.js';
import { clamp, hyp, mulberry32 } from '../core/util.js';
import { SIM } from '../core/state.js';
import { clampMoodOpt, rollConditions } from '../core/conditions.js';
import { busOn } from '../core/events.js';
import { STREET } from './street-parts.js';
import { TR } from '../sim/traffic.js';
import { MAP } from '../core/map.js';
import { AP } from '../sim/autopilot.js';
import { roadProfiles } from './road-height.js';
import { W3, vehicleHeight, vehiclePitch } from './world.js';
import { DECAL, SCENERY } from './scenery.js';
import { P } from '../sim/player.js';
import { saveOpt } from '../ui/settings.js';
import { camera, carGroup, ownRoad, renderer, scene } from './view.js';
import { $ } from '../ui/dom.js';

const ENV = {
  NL: 20,
  NS: 6,
  ready: false,
  on: false,
  patched: 0,
  lamps: [],
  cabin: [],
  frame: 0,
  last: 0,
  wt: 0,
  idle: 999,
  wRun: false,
  lx: 1e9,
  lz: 1e9,
  cur: null,
};
const ENV_TIMES = {
  tag: {
    sun: [-100, 124, 70],
    sunC: 0xffedd2,
    sunLux: 65000,
    adaptation: 1,
    hS: 0xcfe2ff,
    hG: 0x8b8f72,
    skyLux: 33000,
    fog: [0.62, 0.76, 0.87],
    fogN: 260,
    fogF: 1300,
    zen: [0.13, 0.31, 0.68],
    hor: [0.72, 0.84, 0.95],
    glow: [1, 0.92, 0.75],
    disk: 3,
    stars: 0,
    moon: 0,
    exp: 1.12,
    lamps: 0,
    win: [0, 0, 0],
    bas: [1, 1, 1],
    cloud: [1, 1, 1],
    cloudS: [0.6, 0.66, 0.76],
    cumulus: 0.25,
    clear: CLEAR_DAY,
    dark: false,
  },
  abend: {
    sun: [-142, 40, 92],
    sunC: 0xffae6e,
    sunLux: 66000,
    adaptation: 1,
    hS: 0xb4bedc,
    hG: 0x7a6a55,
    skyLux: 22000,
    fog: [0.83, 0.68, 0.55],
    fogN: 220,
    fogF: 1250,
    zen: [0.2, 0.36, 0.68],
    hor: [0.98, 0.78, 0.56],
    glow: [1, 0.55, 0.22],
    disk: 3,
    stars: 0,
    moon: 0,
    exp: 1.12,
    lamps: 0,
    win: [0.05, 0.25, 0.2],
    bas: [0.9, 0.72, 0.55],
    cloud: [1, 0.75, 0.6],
    cloudS: [0.5, 0.44, 0.52],
    cumulus: 0.2,
    clear: { sunC: 0xffb070, sunLux: 60000, hS: 0xa9b9e4, hG: 0x7a6a55, skyLux: 17000, exp: 1.08 },
    dark: false,
  },
  daemmerung: {
    sun: [-150, 24, 85],
    sunC: 0xff9c78,
    sunLux: 9.4,
    adaptation: 1000,
    hS: 0x7386bd,
    hG: 0x3a3a46,
    skyLux: 19.5,
    fog: [0.3, 0.31, 0.43],
    fogN: 120,
    fogF: 950,
    zen: [0.06, 0.1, 0.27],
    hor: [0.66, 0.44, 0.4],
    glow: [0.9, 0.38, 0.18],
    disk: 0,
    stars: 0.3,
    moon: 0,
    exp: 1.2,
    lamps: 1,
    win: [0.42, 0.85, 1],
    bas: [0.24, 0.27, 0.38],
    cloud: [0.42, 0.33, 0.4],
    cloudS: [0.2, 0.2, 0.3],
    cumulus: 0.18,
    cabin: 0.2,
    dark: true,
  },
  nacht: {
    sun: [80, 132, -82],
    sunC: 0x9db4ff,
    sunLux: 0.2,
    adaptation: 10000,
    hS: 0x3a4d7c,
    hG: 0x121419,
    skyLux: 0.27,
    fog: [0.045, 0.046, 0.064],
    fogN: 60,
    fogF: 700,
    zen: [0.022, 0.03, 0.066],
    hor: [0.2, 0.165, 0.16],
    glow: [0, 0, 0],
    disk: 0,
    stars: 1,
    moon: 1,
    exp: 1.25,
    lamps: 1,
    win: [0.34, 0.4, 1],
    bas: [0.04, 0.05, 0.085],
    cloud: [0.05, 0.06, 0.09],
    cloudS: [0.02, 0.025, 0.04],
    cumulus: 0.18,
    cabin: 0.28,
    dark: true,
  },
};
const ENV_WX = {
  klar: { sunK: 1, hemiK: 1, grey: 0, cloud: 0, dim: 1, fogN: 1, fogF: 1, skyFog: 0, wet: 0, rain: 0 },
  bewoelkt: {
    sunK: 0.2,
    hemiK: 1.32,
    grey: 0.8,
    cloud: 0.9,
    dim: 0.95,
    fogN: 0.8,
    fogF: 0.8,
    skyFog: 0,
    wet: 0,
    rain: 0,
  },
  regen: {
    sunK: 0.1,
    hemiK: 1.08,
    grey: 0.92,
    cloud: 1,
    dim: 0.72,
    fogN: 0.12,
    fogF: 0.36,
    skyFog: 0.25,
    wet: 1,
    rain: 1,
  },
  nebel: {
    sunK: 0.25,
    hemiK: 1.25,
    grey: 1,
    cloud: 1,
    dim: 0.95,
    fogN: 0.01,
    fogF: 0.11,
    skyFog: 1,
    wet: 0.3,
    rain: 0,
  },
};
const ENV_LAMP = [
  [1, 0.93, 0.82, 1100],
  [1, 0.66, 0.32, 1100],
  [1, 0.82, 0.58, 460],
];

function envUniforms() {
  const U = (ENV.U = {
    envOn: { value: 0 },
    envWet: { value: 0 },
    envLampEm: { value: 0 },
    envSkyR: { value: new THREE.Vector3() },
    envBas: { value: new THREE.Vector3(1, 1, 1) },
    envWinOn: { value: new THREE.Vector3() },
    envL: { value: [] },
    envLC: { value: [] },
    envS: { value: [] },
    envSD: { value: [] },
    envPool: { value: null },
    envPoolAt: { value: new THREE.Vector4(0, 0, 1, 1) },
    envPoolK: { value: 0 },
    envRain: { value: 0 },
    envT: { value: 0 },
  });
  for (let i = 0; i < ENV.NL; i++) {
    U.envL.value.push(new THREE.Vector4());
    U.envLC.value.push(new THREE.Vector3());
  }
  for (let i = 0; i < ENV.NS; i++) {
    U.envS.value.push(new THREE.Vector4());
    U.envSD.value.push(new THREE.Vector3(1, 0, 0));
  }
}
export const envShared = () => ENV.U;
const ENV_GLSL = {
  vert: [
    '#include <fog_vertex>',
    '{ vec4 ew = vec4(transformed, 1.0);',
    '#ifdef USE_INSTANCING',
    '  ew = instanceMatrix * ew;',
    '#endif',
    '  vEnvW = (modelMatrix * ew).xyz; vec3 en = vec3(0.0, 1.0, 0.0);',
    '#ifdef ENV_NORMAL',
    '  en = objectNormal;',
    '#ifdef USE_INSTANCING',
    '  en = mat3(instanceMatrix) * en;',
    '#endif',
    '#endif',
    '  vEnvN = mat3(modelMatrix) * en;',
    '#ifdef ENV_WIN',
    '  vEnvSeed = envSeed;',
    '#endif',
    '}',
  ].join('\n'),
  head: () =>
    [
      'uniform float envOn; uniform float envWet; uniform float envMatWet; uniform float envGlow; uniform float envLampEm; uniform float envRetro; uniform float envLampK;',
      'uniform vec4 envL[' +
        ENV.NL +
        ']; uniform vec3 envLC[' +
        ENV.NL +
        ']; uniform vec4 envS[' +
        ENV.NS +
        ']; uniform vec3 envSD[' +
        ENV.NS +
        '];',
      'uniform vec3 envSkyR; uniform vec3 envBas; uniform vec3 envWinOn;',
      'uniform sampler2D envPool; uniform vec4 envPoolAt; uniform float envPoolK, envRain, envT;',
      'float envGround(vec3 p, vec3 n) { return smoothstep(0.4, 0.9, n.y) * (1.0 - smoothstep(0.8, 4.0, max(p.y, 0.0))); }',
      'varying vec3 vEnvW; varying vec3 vEnvN;',
      '#ifdef ENV_WIN',
      'uniform sampler2D envWinMap; uniform float envWinK; flat varying float vEnvSeed;',
      '#endif',
      'float envH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'float envNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(envH(i), envH(i + vec2(1.0, 0.0)), f.x), mix(envH(i + vec2(0.0, 1.0)), envH(i + vec2(1.0, 1.0)), f.x), f.y); }',
      'float envSpot(vec3 P, vec4 S, vec3 f, out vec3 l, out float r2) {',
      '  vec3 d = P - S.xyz; r2 = dot(d, d); l = -d * inversesqrt(r2 + 0.0001);',
      '  float fw = dot(d.xz, f.xy); if (fw < 0.2) return 0.0;',
      '  float lat = dot(d.xz, vec2(-f.y, f.x)) / fw, el = d.y / fw - f.z, side = lat - 0.04;',
      '  float cut = -0.008 + 0.045 * smoothstep(0.02, 0.3, lat);',
      '  float beam = (0.3 * exp(-side * side * 2.4) + 0.7 * exp(-side * side * 9.0)) * smoothstep(cut + 0.07, cut - 0.03, el);',
      '  float steep = 0.05 / max(-el, 0.05);',
      '  return S.w * beam * steep * steep * smoothstep(0.2, 2.5, fw) * smoothstep(-2.0, -1.2, (el + 0.08) * fw);',
      '}',
      'vec3 envSoft(vec3 c) { float k = max(c.r, max(c.g, c.b)) / ' +
        LAMP_LIMIT.toFixed(2) +
        '; return c / sqrt(1.0 + k * k); }',
      'void main() {',
    ].join('\n'),
  wet: [
    '#include <color_fragment>',
    'float envPud = 0.0;',
    'if (envWet > 0.0) {',
    '  if (envMatWet > 0.9) {',
    '    envPud = smoothstep(0.5, 0.68, envNoise(vEnvW.xz * 0.19) * 0.65 + envNoise(vEnvW.xz * 0.83) * 0.35);',
    '#ifdef USE_COLOR',
    '    envPud = max(envPud, smoothstep(0.97, 0.8, vColor.r) * smoothstep(0.3, 0.55, envNoise(vEnvW.xz * 0.05)));',
    '#endif',
    '  }',
    '  diffuseColor.rgb *= 1.0 - envWet * envMatWet * (0.5 + 0.2 * envPud);',
    '}',
  ].join('\n'),
  wetRough: [
    '#include <roughnessmap_fragment>',
    'roughnessFactor = mix(roughnessFactor, mix(0.3, 0.04, envPud), envWet * envMatWet);',
  ].join('\n'),
  wetNormal: [
    '#include <normal_fragment_maps>',
    'if (envWet > 0.0 && envMatWet > 0.9) {',
    '  normal = normalize(mix(normal, nonPerturbedNormal, envPud));',
    '  float near = envRain * envPud * smoothstep(45.0, 14.0, length(cameraPosition - vEnvW));',
    '  if (near > 0.02) {',
    '    vec2 grid = vEnvW.xz * 1.7, cell = floor(grid); float age = fract(envH(cell) + envT * (0.7 + 0.5 * envH(cell + 3.1)));',
    '    vec2 out2 = grid - (cell + 0.25 + 0.5 * vec2(envH(cell + 7.3), envH(cell + 1.9))); float far = length(out2), edge = far - age * 0.45;',
    '    float ring = sin(edge * 60.0) * smoothstep(0.06, 0.0, abs(edge)) * (1.0 - age);',
    '    normal = normalize(normal + (viewMatrix * vec4(out2.x, 0.0, out2.y, 0.0)).xyz * (ring * near * 1.2 / max(far, 0.05)));',
    '  }',
    '}',
  ].join('\n'),
  lit: () =>
    [
      'if (envOn > 0.5) {',
      '  vec3 eN = normalize(vEnvN), eV = normalize(cameraPosition - vEnvW); if (dot(eN, eV) < 0.0) eN = -eN;',
      '  float eFlat = step(0.9, eN.y) * step(0.9, envMatWet) * envWet, eSh = mix(70.0, 420.0, envPud);',
      '  float eUp = envPoolK > 0.0 ? envGround(vEnvW, eN) : 0.0;',
      '  vec3 eD = eUp > 0.0 ? texture2D(envPool, (vEnvW.xz - envPoolAt.xy) * envPoolAt.zw).rgb * (envPoolK * eUp) : vec3(0.0), eSp = vec3(0.0);',
      '  if (eUp < 0.995 || eFlat > 0.0) for (int i = 0; i < ' + ENV.NL + '; i++) {',
      '    vec4 L = envL[i]; if (L.w <= 0.0) break;',
      '    vec3 d = L.xyz - vEnvW; float r2 = dot(d, d), r = sqrt(r2); vec3 l = d / max(r, 0.001);',
      '    eD += envLC[i] * ((1.0 - eUp) * L.w / max(r2, 1.0) * (1.0 - smoothstep(9.0, 30.0, r)) * smoothstep(0.02, 0.45, l.y) * max(dot(eN, l), 0.0));',
      '    if (eFlat > 0.0) eSp += envLC[i] * (L.w * 0.55 * pow(max(dot(eN, normalize(l + eV)), 0.0), eSh) / max(r2, 1.0));',
      '  }',
      '  eD = envSoft(eD);',
      '  for (int i = 0; i < ' + ENV.NS + '; i++) {',
      '    vec4 S = envS[i]; if (S.w <= 0.0) continue;',
      '    vec3 l; float r2; float e = envSpot(vEnvW, S, envSD[i], l, r2); if (e <= 0.0) continue;',
      '    float q = e * (0.035 * (1.0 + min(eN.y, 0.0)) + max(dot(eN, l), 0.0)) / (r2 + 1.0); eD += vec3(1.0, 0.94, 0.84) * (q / (1.0 + 0.6 * q));',
      '    if (eFlat > 0.0) eSp += vec3(1.0, 0.95, 0.86) * (e * 0.0009 * pow(max(dot(eN, normalize(l + eV)), 0.0), eSh));',
      '  }',
      '  if (eFlat > 0.0) { float fr = 0.02 + 0.98 * pow(1.0 - max(dot(eN, eV), 0.0), 5.0); eSp *= 0.4 + 0.6 * envPud;',
      '    eSp += envSkyR * fr * (0.34 + 0.66 * envPud);',
      '  }',
      '  outgoingLight += diffuseColor.rgb * eD * envLampK + eSp * eFlat;',
      '#ifdef USE_COLOR',
      '  if (envGlow > 0.0) outgoingLight += vec3(1.0, 0.9, 0.72) * (envLampEm * smoothstep(0.42, 0.55, dot(vColor.rgb, vec3(0.3, 0.6, 0.1))));',
      '#endif',
      '#ifdef ENV_WIN',
      '  { vec3 wg = texture2D(envWinMap, vMapUv).rgb; wg *= wg;',
      '    if (envWinK < 0.5) { vec2 bay = floor(vMapUv * 2.0); float ew1 = envH(bay + vEnvSeed * 91.7), ew2 = envH(bay * 1.7 + vEnvSeed * 33.3);',
      '      vec3 tint = ew2 < 0.16 ? vec3(0.5, 0.66, 1.0) * 0.6 : mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.9, 0.74), ew2);',
      '      outgoingLight += wg * tint * (step(ew1, envWinOn.x) * (0.45 + ew2 * 0.9)); }',
      '    else if (envWinK < 1.5) outgoingLight += wg * (step(envH(vec2(floor(vMapUv.x), vEnvSeed * 57.0)), envWinOn.y) * 0.3) * vec3(1.0, 0.93, 0.8);',
      '    else outgoingLight += diffuseColor.rgb * (envWinOn.z * 0.75); }',
      '#endif',
      '}',
    ].join('\n'),
  basic: () =>
    [
      'if (envOn > 0.5) {',
      '  vec3 eD = vec3(0.0);',
      '  if (envPoolK > 0.0) eD = texture2D(envPool, (vEnvW.xz - envPoolAt.xy) * envPoolAt.zw).rgb * (envPoolK * 0.6);',
      '  for (int i = 0; i < ' +
        ENV.NS +
        '; i++) { vec4 S = envS[i]; if (S.w <= 0.0) continue; vec3 l; float r2; float e = envSpot(vEnvW + vec3(0.0, -1.2 * envRetro, 0.0), S, envSD[i], l, r2); if (e <= 0.0) continue;',
      '    float q = e / (r2 + 1.0) * (0.4 + 2.2 * envRetro); eD += vec3(1.0, 0.95, 0.86) * (q / (1.0 + 0.5 * q)); }',
      '  outgoingLight *= envBas + envSoft(eD);',
      '}',
    ].join('\n'),
};
function envPatch(m, kind) {
  if (m.userData.envP) return;
  m.userData.envP = kind;
  if (renderer.gpuSurfaces) {
    renderer.gpuSurfaces.streetLit(m, kind, envShared);
    ENV.patched++;
    return;
  }
  const old = m.onBeforeCompile;
  const key0 = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  const win = kind === 'lit' && m.userData.envWin && m.map ? 1 : 0;
  const mu = {
    envMatWet: { value: m.userData.envWet == null ? 0.2 : m.userData.envWet },
    envGlow: { value: m.userData.envGlow || 0 },
    envRetro: { value: m.userData.envRetro || 0 },
    envLampK: { value: kind === 'lit' && m.alphaTest > 0 ? 0.15 : 1 },
  };
  if (win) {
    mu.envWinMap = { value: m.userData.envWinMap };
    mu.envWinK = { value: { win: 0, shop: 1, sign: 2 }[m.userData.envWin] };
  }
  m.onBeforeCompile = (sh, r) => {
    if (old) old(sh, r);
    Object.assign(sh.uniforms, ENV.U, mu);
    const std = kind === 'lit' && m.isMeshStandardMaterial;
    const def = (kind === 'lit' ? '#define ENV_NORMAL\n' : '') + (win ? '#define ENV_WIN\n' : '');
    sh.vertexShader =
      def +
      'varying vec3 vEnvW; varying vec3 vEnvN;\n' +
      (win ? 'attribute float envSeed; flat varying float vEnvSeed;\n' : '') +
      sh.vertexShader.replace('#include <fog_vertex>', ENV_GLSL.vert);
    let f = def + sh.fragmentShader.replace('void main() {', ENV_GLSL.head());
    if (kind === 'lit') f = f.replace('#include <color_fragment>', ENV_GLSL.wet);
    if (std)
      f = f
        .replace('#include <roughnessmap_fragment>', ENV_GLSL.wetRough)
        .replace('#include <normal_fragment_maps>', ENV_GLSL.wetNormal);
    f = f.replace(
      /vec3 outgoingLight = [^;]+;/,
      (s) => s + '\n' + (kind === 'lit' ? ENV_GLSL.lit() : ENV_GLSL.basic()),
    );
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'env:' + kind + win + (m.isMeshStandardMaterial ? 's' : '') + ':' + key0;
  m.needsUpdate = true;
  ENV.patched++;
}
function envPatchScene() {
  const lin = (h) => new THREE.Color(h);
  const near = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.004;
  const road = [0x4a4d53, 0x595c62, 0x42454a, 0x686b71, 0xa5503f, 0xf0f0ee, 0x6b6259].map(lin);
  const walk = [0xb4b0a8, 0xd4d0c7, 0xa9a59c].map(lin);
  scene.traverse((o) => {
    if (!o.material || o.userData.envSkip) return;
    for (let q = o; q; q = q.parent) if (q === carGroup || q === SIM.sky) return;
    for (const m of [].concat(o.material)) {
      if (m.userData.envP) continue;
      if (m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial) {
        if (m.userData.envWet == null && m.color && !o.isInstancedMesh && !m.vertexColors) {
          if (road.some((c) => near(c, m.color))) m.userData.envWet = 1;
          else if (walk.some((c) => near(c, m.color))) m.userData.envWet = 0.75;
        }
        envPatch(m, 'lit');
      } else if (m.isMeshBasicMaterial && m.map && m.alphaTest > 0) {
        m.userData.envRetro = m.alphaTest === 0.5 ? 1 : 0;
        envPatch(m, 'basic');
      }
    }
  });
}

function envSkyMaterial(uniforms, dome) {
  if (renderer.gpuEnv) return dome ? null : renderer.gpuEnv.skyBake(uniforms);
  return new THREE.ShaderMaterial({
    side: dome ? THREE.BackSide : THREE.FrontSide,
    depthWrite: false,
    depthTest: dome,
    fog: false,
    uniforms,
    defines: dome ? { SKY_DOME: 1 } : {},
    vertexShader: [
      '#ifdef SKY_DOME',
      'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      '#else',
      'varying vec2 skyUv; void main(){ skyUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      '#endif',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uZen, uHor, uSun, uGlow, uCloudC, uCloudS, uFogC; uniform float uDisk, uStars, uMoon, uCloud, uCover, uFogK;',
      '#ifdef SKY_DOME',
      'varying vec3 d;',
      '#else',
      'varying vec2 skyUv;',
      '#endif',
      'float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }',
      'float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }',
      'float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; } return s; }',
      'void main() {',
      '#ifdef SKY_DOME',
      '  vec3 n = normalize(d);',
      '#else',
      '  float az = (skyUv.x - 0.5) * 6.2831853, el = skyUv.y * 1.5707963; vec3 n = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));',
      '#endif',
      '  float h = clamp(n.y, 0.0, 1.0), s = max(dot(n, uSun), 0.0), seen = 1.0;',
      '  float air = 1.0 / (h + 0.08);',
      '  vec3 c = mix(uZen, uHor, (1.0 - exp(-0.22 * (air - 0.926))) / 0.9216);',
      '  c += uGlow * ((pow(s, 6.0) * 0.45 + pow(s, 2.0) * 0.12) * (1.0 - h * 0.75) + pow(s, 160.0) * 0.3);',
      '  c += vec3(1.0, 0.9, 0.72) * (pow(s, 4000.0) * 2.0 + pow(s, 900.0) * 0.35) * uDisk;',
      '#ifdef SKY_DOME',
      '  if (uStars > 0.0) { vec3 q = n * 190.0, id = floor(q); float r = h3(id); c += vec3(0.9, 0.93, 1.0) * (step(0.9962, r) * smoothstep(0.42, 0.05, length(fract(q) - 0.5)) * (0.35 + 0.65 * fract(r * 4321.7)) * smoothstep(0.02, 0.3, n.y) * uStars); }',
      '#endif',
      '  if (uMoon > 0.0) { float m = dot(n, uSun); c += (vec3(0.95, 0.96, 1.0) * smoothstep(0.99955, 0.9997, m) * (0.82 + 0.18 * n2(n.xy * 260.0)) + vec3(0.2, 0.26, 0.4) * pow(max(m, 0.0), 220.0) * 0.6) * uMoon; }',
      '  if (uCover > 0.0) {',
      '    vec2 p = n.xz / (max(n.y, 0.0) + 0.12) * 1.5;',
      '    vec2 q = p + (fbm(p * 0.5 + 11.0) - 0.5) * 0.9;',
      '    float detail = fbm(q * 7.0 + vec2(5.2, 1.1)) - 0.5;',
      '    float f = fbm(q) + detail * 0.26, lo = 1.0 - uCover * 1.05, k = smoothstep(lo, lo + mix(0.105, 0.5, uCloud), f + 0.22);',
      '    float lit = fbm(q + normalize(uSun.xz + vec2(1e-4)) * 0.14);',
      '    float sun = clamp(0.5 + (f - lit) * 4.5 + (fbm(q * 3.1 + 5.0) - 0.5) * 0.5, 0.0, 1.0) * (1.0 - 0.3 * smoothstep(lo + 0.1, lo + 0.55, f + 0.22));',
      '    sun = clamp(0.25 + 0.68 * sun + 0.4 * detail - 0.17 * k, 0.0, 1.0);',
      '    vec3 cc = mix(uCloudS, uCloudC, sun) + uGlow * pow(s, 12.0) * 0.35 * (1.0 - k * 0.6);',
      '    float cover = k * smoothstep(0.0, 0.14, n.y) * (0.9 + 0.1 * uCloud);',
      '    c = mix(c, cc, cover); seen = 1.0 - cover;',
      '  }',
      skyOutput,
      '#ifdef SKY_DOME',
      '  vec3 fog = linearToOutputTexel(sRGBTransferEOTF(vec4(uFogC, 1.0))).rgb;',
      '  gl_FragColor.rgb = mix(gl_FragColor.rgb, fog, max(uFogK, (1.0 - smoothstep(0.0, 0.1, n.y)) * 0.85));',
      '#else',
      '  gl_FragColor.a = seen;',
      '#endif',
      '}',
    ].join('\n'),
  });
}
function envSkyUniforms() {
  const v3 = () => ({ value: new THREE.Vector3() });
  return {
    uZen: v3(),
    uHor: v3(),
    uSun: v3(),
    uGlow: v3(),
    uDisk: { value: 0 },
    uStars: { value: 0 },
    uMoon: { value: 0 },
    uCloud: { value: 0 },
    uCover: { value: 0 },
    uCloudC: v3(),
    uCloudS: v3(),
    uFogC: v3(),
    uFogK: { value: 0 },
    skyMap: { value: null },
    uPhoto: { value: 0 },
    uWind: { value: 0 },
  };
}
function envSkyView(uniforms) {
  if (renderer.gpuEnv) return null;
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader:
      'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D skyMap; uniform vec3 uFogC, uSun; uniform float uPhoto, uWind; uniform float uStars, uFogK; varying vec3 d;',
      'float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }',
      'vec2 skyCoord(vec3 ray) {return vec2(atan(ray.z,ray.x) / 6.2831853 + 0.5 + uPhoto, asin(clamp(ray.y, 0.0, 1.0)) / 1.5707963);}',
      'void main() {',
      '  vec3 n = normalize(d);',
      '  vec4 sky;',
      '  if (uPhoto > 0.0) {',
      '    float drift = n.y * (1.0 - smoothstep(0.65, 0.97, dot(n,uSun)));',
      '    vec3 flow = vec3(0.17,0.0,-0.072)*drift;',
      '    float a=fract(uWind), b=fract(uWind+0.5);',
      '    vec3 d1=normalize(n-flow*(a-.5)), d2=normalize(n-flow*(b-.5));',
      '    sky = mix(texture2D(skyMap,skyCoord(d1)),texture2D(skyMap,skyCoord(d2)),smoothstep(0.,.5,abs(a-.5)));',
      '  } else {',
      '    vec3 travel = vec3(.025,0.,-.012) * n.y * (1.-smoothstep(.65,.97,dot(n,uSun))) * sin(uWind);',
      '    sky = texture2D(skyMap,skyCoord(normalize(n-travel)));',
      '  }',
      '  vec3 c = sky.rgb;',
      '  if (uStars > 0.0) { vec3 q = n * 190.0, id = floor(q); float r = h3(id); c += sRGBTransferEOTF(vec4(vec3(0.9, 0.93, 1.0) * (step(0.9962, r) * smoothstep(0.42, 0.05, length(fract(q) - 0.5)) * (0.35 + 0.65 * fract(r * 4321.7)) * smoothstep(0.02, 0.3, n.y) * uStars), 1.0)).rgb * sky.a; }',
      '  gl_FragColor = vec4(c, 1.0);',
      '  if (uPhoto == 0.0) {',
      '  #include <tonemapping_fragment>',
      '  }',
      '  #include <colorspace_fragment>',
      '  vec3 fog = linearToOutputTexel(sRGBTransferEOTF(vec4(uFogC, 1.0))).rgb;',
      '  gl_FragColor.rgb = mix(gl_FragColor.rgb, fog, max(uFogK, (1.0 - smoothstep(0.0, 0.1, n.y)) * 0.85));',
      '}',
    ].join('\n'),
  });
}
function envSkyBake() {
  const old = ENV.skyU.skyMap.value;
  bakeSkyMap();
  if (renderer.gpuEnv && old !== ENV.skyU.skyMap.value) {
    ENV.skyView?.dispose();
    ENV.skyView = renderer.gpuEnv.sky(ENV.skyU);
    SIM.sky.material = ENV.skyMat = ENV.skyView;
  }
}
function bakeSkyMap() {
  const S = ENV.skyU;
  if (ENV.daySky && ENV.cur?.def) {
    const sun = S.uSun.value;
    S.uPhoto.value = 1.094 - Math.atan2(sun.z, sun.x) / (2 * Math.PI);
    S.skyMap.value = ENV.daySky;
    return;
  }
  S.uPhoto.value = 0;
  if (!ENV.skyRT) {
    const half =
      renderer.isWebGPURenderer ||
      renderer.extensions.has('EXT_color_buffer_half_float') ||
      renderer.extensions.has('EXT_color_buffer_float');
    ENV.skyRT = new THREE.RenderTarget(2048, 768, {
      type: half ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    });
    ENV.skyQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), envSkyMaterial(ENV.skyU, false));
    ENV.skyQuad.frustumCulled = false;
    ENV.skyCam = new THREE.OrthographicCamera();
  }
  S.skyMap.value = ENV.skyRT.texture;
  const target = renderer.getRenderTarget();
  renderer.setRenderTarget(ENV.skyRT);
  renderer.render(ENV.skyQuad, ENV.skyCam);
  renderer.setRenderTarget(target);
}
function envSkyApply(T, W, fog, sunOff) {
  const S = ENV.skyU;
  const grey = (c, k) => {
    const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    return [c[0] + (l * 0.98 - c[0]) * k, c[1] + (l - c[1]) * k, c[2] + (l * 1.04 - c[2]) * k];
  };
  const clear = 1 - W.cloud;
  const day = T.dark ? 0 : 1;
  S.uZen.value.fromArray(grey(T.zen, W.grey * 0.6));
  S.uHor.value.fromArray(W.cloud ? fog : grey(T.hor, W.grey * 0.6));
  S.uSun.value.copy(sunOff).normalize();
  S.uGlow.value.fromArray(T.glow).multiplyScalar(0.25 + 0.75 * clear);
  S.uDisk.value = T.disk * clear;
  S.uStars.value = T.stars * clear;
  S.uMoon.value = T.moon * (clear + 0.12 * (1 - clear) * (W.skyFog >= 1 ? 0 : 1));
  S.uCloud.value = W.cloud;
  S.uCover.value = W.cloud || T.cumulus;
  if (W.cloud) {
    S.uCloudC.value.fromArray(fog).multiplyScalar(day ? 1.06 : 1.5);
    S.uCloudS.value.copy(S.uCloudC.value).multiplyScalar(0.8);
  } else {
    S.uCloudC.value.fromArray(T.cloud);
    S.uCloudS.value.fromArray(T.cloudS);
  }
  S.uFogC.value.fromArray(fog);
  S.uFogK.value = W.skyFog;
  envSkyBake();
  SIM.sky.material = ENV.skyView;
}

if (typeof THREE !== 'undefined' && THREE.ShaderChunk.lights_fragment_maps.indexOf('ENV_NO_IBL_DIFFUSE') < 0)
  THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(
    'iblIrradiance += getLightProbeIndirectIrradiance( geometry, maxMipLevel );',
    '/* ENV_NO_IBL_DIFFUSE */',
  );
if (typeof THREE !== 'undefined' && THREE.ShaderChunk.fog_fragment.indexOf('airFog') < 0)
  THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
    'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
    [
      'vec3 airFog = 1.0 - exp( -max( vFogDepth - fogNear, 0.0 ) / ( fogFar - fogNear ) * vec3( 1.1, 1.45, 1.95 ) );',
      'airFog = mix( vec3( fogFactor ), max( airFog, vec3( fogFactor ) ), smoothstep( 40.0, 110.0, fogNear ) );',
      'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, airFog );',
    ].join('\n'),
  );
const SKY = {
  day: {
    href: new URL('../../assets/hdri/german_town_street_512.rgbe', import.meta.url).href,
    sunU: 0.5996,
    meanUp: 1.2569,
  },
  cloud: {
    href: new URL('../../assets/hdri/dresden_square_512.rgbe', import.meta.url).href,
    sunU: 0.0127,
    meanUp: 2.3343,
  },
  dusk: {
    href: new URL('../../assets/hdri/stuttgart_suburbs_512.rgbe', import.meta.url).href,
    sunU: 0.5996,
    meanUp: 1.0471,
  },
};
const SKY_WIDTH = 512;
const SKY_HEIGHT = 256;
function loadSky(name) {
  return (SKY[name].ready ??= fetch(SKY[name].href)
    .then((answer) => (answer.ok ? answer.arrayBuffer() : Promise.reject(new Error('Sky ' + answer.status))))
    .then((buffer) => {
      SKY[name].pixels = new Uint8Array(buffer);
      if (ENV.missingSky === name) envReflect();
    })
    .catch((error) => {
      SKY[name].ready = null;
      console.warn('Sky picture not loaded', error);
    }));
}
function envHdrMat(k) {
  ENV.hdr = ENV.hdr || {};
  if (k in ENV.hdr) return ENV.hdr[k];
  const s = SKY[k].pixels;
  if (!s) return null;
  const w = SKY_WIDTH;
  const h = SKY_HEIGHT;
  const f = new Float32Array(w * h * 4);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = (r * w + c) * 4;
      const o = ((h - 1 - r) * w + c) * 4;
      const e = s[i + 3];
      const q = e ? Math.pow(2, e - 136) : 0;
      f[o] = s[i] * q;
      f[o + 1] = s[i + 1] * q;
      f[o + 2] = s[i + 2] * q;
      f[o + 3] = 1;
    }
  const t = new THREE.DataTexture(f, w, h, THREE.RGBAFormat, THREE.FloatType);
  const lin = renderer.isWebGPURenderer
    ? renderer.backend.device.features.has('float32-filterable')
    : renderer.extensions.get('OES_texture_float_linear');
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.magFilter = t.minFilter = lin ? THREE.LinearFilter : THREE.NearestFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  if (renderer.gpuEnv) return (ENV.hdr[k] = renderer.gpuEnv.hdr(t));
  return (ENV.hdr[k] = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { map: { value: t }, uRot: { value: 0 }, uK: { value: 1 } },
    vertexShader:
      'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'uniform sampler2D map; uniform float uRot, uK; varying vec3 d;\nvoid main(){ vec3 n = normalize(d); vec2 uv = vec2(fract((atan(n.z, n.x) - uRot) / 6.2831853 + 0.5), asin(clamp(n.y, -1.0, 1.0)) / 3.1415927 + 0.5);\n gl_FragColor = linearToOutputTexel(vec4(texture2D(map, uv).rgb * uK, 1.0)); }',
  }));
}
function envReflect() {
  if (!ENV.pm) {
    ENV.pm = renderer.gpuEnv ? new renderer.gpuEnv.PMREMGenerator(renderer) : new THREE.PMREMGenerator(renderer);
    const s = (ENV.eScene = new THREE.Scene());
    const R = 50;
    ENV.eSky = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24), ENV.skyMat);
    s.add(ENV.eSky);
    const bc = document.createElement('canvas');
    bc.width = 512;
    bc.height = 64;
    const g = bc.getContext('2d');
    const r = mulberry32(31);
    for (let x = 0; x < 512;) {
      const w = 14 + r() * 40;
      const h = 20 + r() * 44;
      const v = 150 + r() * 90;
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      g.fillRect(x, 64 - h, w, h);
      for (let y = 64 - h + 4; y < 60; y += 7)
        for (let xx = x + 3; xx < x + w - 4; xx += 6) {
          g.fillStyle = 'rgba(40,50,60,0.5)';
          g.fillRect(xx, y, 3, 4);
        }
      x += w;
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(90,120,80,0.6)';
      g.beginPath();
      g.arc(r() * 512, 50 + r() * 14, 6 + r() * 12, 0, 7);
      g.fill();
    }
    const bt = new THREE.CanvasTexture(bc);
    bt.colorSpace = THREE.SRGBColorSpace;
    bt.wrapS = THREE.RepeatWrapping;
    bt.repeat.set(3, 1);
    ENV.eBand = new THREE.Mesh(
      new THREE.CylinderGeometry(R * 0.9, R * 0.9, 9.5, 64, 1, true).translate(0, 3.5, 0),
      new THREE.MeshBasicMaterial({ map: bt, side: THREE.BackSide, alphaTest: 0.5 }),
    );
    s.add(ENV.eBand);
    ENV.eGround = new THREE.Mesh(
      new THREE.CircleGeometry(R * 0.95, 48).rotateX(-Math.PI / 2).translate(0, -1.25, 0),
      new THREE.MeshBasicMaterial(),
    );
    s.add(ENV.eGround);
  }
  const cur = ENV.cur;
  const { r: fr, g: fg, b: fb } = scene.fog.color;
  const k = SIM.env && SIM.env.dark ? 0.6 : 1;
  ENV.eSky.material = ENV.skyMat;
  ENV.eGround.material.color.setRGB(fr * 0.12 * k + 0.008, fg * 0.12 * k + 0.008, fb * 0.11 * k + 0.008);
  ENV.eBand.material.color.setRGB(fr * 0.42 * k, fg * 0.44 * k, fb * 0.44 * k);
  const T = cur ? SIM.cond.time : 'tag';
  const Wn = cur ? SIM.cond.weather : 'klar';
  const hk =
    T === 'tag'
      ? Wn === 'klar'
        ? 'day'
        : 'cloud'
      : T === 'abend'
        ? Wn === 'klar' || Wn === 'bewoelkt'
          ? 'dusk'
          : 'cloud'
        : null;
  const hm = hk && envHdrMat(hk);
  ENV.missingSky = hm ? null : hk;
  if (ENV.missingSky) loadSky(hk);
  ENV.eBand.visible = ENV.eGround.visible = !hm;
  if (hm) {
    const H = SKY[hk];
    const U = hm.uniforms;
    const so = SIM.sunOff || new THREE.Vector3(-100, 124, 70);
    U.uRot.value = Math.atan2(so.z, so.x) - (H.sunU - 0.5) * 2 * Math.PI;
    U.uK.value =
      ((0.2126 * fr + 0.7152 * fg + 0.0722 * fb) *
        (T === 'abend' ? 0.9 : 1) *
        (Wn === 'nebel' ? 0.6 : Wn === 'regen' ? 0.75 : 1)) /
      H.meanUp;
    ENV.eSky.material = hm;
  }
  const last = ENV.envRT;
  ENV.envRT = ENV.pm.fromScene(ENV.eScene, 0, 0.1, 100, { renderTarget: last ?? null });
  if (last && last !== ENV.envRT) last.dispose();
  scene.environment = ENV.envRT.texture;
}

export function envTexturesReady() {
  return Promise.all([loadPictures(), ENV.missingSky && loadSky(ENV.missingSky)]);
}
function surfaceData(m) {
  const data = { ...m.userData };
  delete data.envP;
  return data;
}
function takeShader(n, m) {
  n.onBeforeCompile = m.onBeforeCompile;
  n.customProgramCacheKey = m.customProgramCacheKey;
  n.userData = renderer.gpuEnv ? surfaceData(m) : { ...m.userData };
}
const STONE_PHOTOS = {
  gutter: {
    d: CITY_PICTURES.gutter,
    n: CITY_PICTURES.gutterNormal,
  },
  setts: {
    d: new URL('../../assets/textures/road_setts_albedo.webp', import.meta.url).href,
    n: new URL('../../assets/textures/road_setts_normal.webp', import.meta.url).href,
  },
  blocks: {
    d: new URL('../../assets/textures/road_blocks_albedo.webp', import.meta.url).href,
    n: new URL('../../assets/textures/road_blocks_normal.webp', import.meta.url).href,
  },
};
const STONE_LAYERS = { 5: ['gutter', 1.09], 6: ['setts', 2.5], 7: ['blocks', 1.92] };
function envSurfaces() {
  for (const name of Object.keys(SKY)) STREET.later(() => loadSky(name));
  loadPictures()?.then(() => {
    const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    const tex = (k, srgb, tile) => {
      const t = new THREE.Texture(ENV_TEX.img[k]);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      const r = 1 / (0.22 * tile);
      t.repeat.set(r, r);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    const webTex = (href, srgb, repeat) => {
      const { texture: t, ready } = pictureTexture(href);
      photoPending(ready);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      t.repeat.set(repeat, repeat);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    if (!ENV_TEX.img.asph_d || !ENV_TEX.img.asph_d.width) return;
    const set = {
      0.16: {
        d: MAP.info?.city ? webTex(CITY_PICTURES.asphalt, true, 1 / (TEXTURE_SCALE * 2.1)) : tex('asph_d', 1, 2.1),
        n: MAP.info?.city ? webTex(CITY_PICTURES.asphaltNormal, false, 1 / 0.55) : tex('asph_n', 0, 2.1),
        ns: 1.35,
        rough: 0.84,
        tone: [0.37, 2.4],
      },
      0.1: {
        d: MAP.info?.city ? webTex(CITY_PICTURES.pavement, true, 1 / (TEXTURE_SCALE * 1.8)) : tex('pave_d', 1, 1.8),
        n: MAP.info?.city ? webTex(CITY_PICTURES.paversNormal, false, 1 / 0.42) : tex('pave_n', 0, 1.8),
        ns: 1.35,
        rough: 0.9,
        tone: [0.42, 1.3],
      },
    };
    const kerbTex = ENV_TEX.img.gran_d?.width ? { d: tex('gran_d', 1, 1.2), n: tex('gran_n', 0, 1.2) } : null;
    const stoneTex = (name, size) => ({
      d: webTex(STONE_PHOTOS[name].d, true, 1 / (TEXTURE_SCALE * size)),
      n: webTex(STONE_PHOTOS[name].n, false, 1 / (TEXTURE_SCALE * size)),
    });
    const finish = MAP.info?.city ? roadFinish(renderer.gpuSurfaces) : null;
    const swap = new Map();
    scene.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      const m = o.material;
      if (!m.isMeshLambertMaterial) return;
      const rk = m.userData.roadKind;
      if (rk === 4 && kerbTex) {
        let n = swap.get(m);
        if (!n) {
          n = new THREE.MeshStandardMaterial({
            color: m.color,
            map: kerbTex.d,
            normalMap: kerbTex.n,
            normalScale: new THREE.Vector2(0.75, 0.75),
            roughness: 0.88,
            metalness: 0,
            envMapIntensity: 0.14,
            side: m.side,
          });
          n.userData = surfaceData(m);
          swap.set(m, n);
          ENV_TEX.surf.push(n);
        }
        o.material = n;
        return;
      }
      if (MAP.info?.city && STONE_LAYERS[rk]) {
        let n = swap.get(m);
        if (!n) {
          const photo = stoneTex(...STONE_LAYERS[rk]);
          n = new THREE.MeshStandardMaterial({
            color: m.color,
            map: photo.d,
            normalMap: photo.n,
            normalScale: new THREE.Vector2(0.95, 0.95),
            roughness: 0.85,
            metalness: 0,
            envMapIntensity: 0.16,
            side: m.side,
            polygonOffset: m.polygonOffset,
            polygonOffsetFactor: m.polygonOffsetFactor,
            polygonOffsetUnits: m.polygonOffsetUnits,
          });
          n.userData = surfaceData(m);
          swap.set(m, n);
          ENV_TEX.surf.push(n);
        }
        o.material = n;
        return;
      }
      if (!m.map || !set[m.map.macro]) return;
      let n = swap.get(m);
      if (!n) {
        const S = set[m.map.macro];
        n = new THREE.MeshPhysicalMaterial({
          color: m.color,
          vertexColors: m.vertexColors,
          map: S.d,
          normalMap: S.n,
          roughness: S.rough,
          metalness: 0,
          reflectivity: 0.5,
          normalScale: new THREE.Vector2(S.ns, S.ns),
          envMapIntensity: 0.32,
          side: m.side,
          polygonOffset: m.polygonOffset,
          polygonOffsetFactor: m.polygonOffsetFactor,
          polygonOffsetUnits: m.polygonOffsetUnits,
        });
        if (MAP.info?.city && m.map.macro === 0.1) n.color.multiplyScalar(0.72);
        takeShader(n, m);
        n.map.macro = m.map.macro;
        envPatina(n, S.tone);
        if (finish && m.userData.roadKind != null) finish(n, m.userData.roadKind);
        swap.set(m, n);
        if (ENV.cur) n.envMapIntensity = 0.32 + 0.92 * ENV.cur.W.wet;
        ENV_TEX.surf.push(n);
      }
      o.material = n;
    });
    if (ENV.on) envPatchScene();
  });
}

const ENV_BAY = { x: 78, y: 56, w: 100, h: 128 };
function envPatina(m, [mean, depth]) {
  const old = m.onBeforeCompile;
  const key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (sh, r) => {
    if (old) old(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      '#include <map_fragment>\n diffuseColor.rgb *= 1.0 + ' +
        depth.toFixed(2) +
        ' * (texture2D(map, vMapUv * 0.041, 6.5).g * texture2D(map, vMapUv * 0.0127 + 0.31, 5.5).g - ' +
        mean.toFixed(2) +
        ');',
    );
  };
  m.customProgramCacheKey = () => 'patina:' + mean + ':' + depth + ':' + key;
}
function envGround(m) {
  if (m.userData.grounded) return;
  m.userData.grounded = true;
  const old = m.onBeforeCompile;
  const key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (sh, r) => {
    if (old) old(sh, r);
    sh.vertexShader =
      'varying float groundY;\n' +
      sh.vertexShader.replace(
        '#include <fog_vertex>',
        '#include <fog_vertex>\n groundY = (modelMatrix * vec4(transformed, 1.0)).y;',
      );
    sh.fragmentShader =
      'varying float groundY;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n diffuseColor.rgb *= 0.66 + 0.34 * smoothstep(0.0, 2.2, groundY);',
      );
  };
  m.customProgramCacheKey = () => 'ground:' + key;
  m.needsUpdate = true;
}
export function envCityPatch(m) {
  if (m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial) envPatch(m, 'lit');
  else if (m.isMeshBasicMaterial && m.map && m.alphaTest > 0) envPatch(m, 'basic');
  const fx = m.map && m.map.fx;
  if (m.isMeshLambertMaterial && (fx === 'plain' || fx === 'shutter' || fx === 'brick')) envGround(m);
}
function envDetail() {
  loadPictures()?.then(() => {
    const I = ENV_TEX.img;
    if (!I.gran_n?.width) return;
    const smallTown = !!I.plas_n?.width;
    const an = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    const canvasTex = (c) => {
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = an;
      return t;
    };
    const imgTex = (k, srgb) => {
      const t = new THREE.Texture(I[k]);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = an;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    const tile = (g, im, S, step) => {
      for (let y = 0; y < S; y += step) for (let x = 0; x < S; x += step) g.drawImage(im, x, y, step, step);
    };
    const wallClip = (g, k) => {
      g.beginPath();
      g.rect(0, 0, 512 * k, 512 * k);
      const B = ENV_BAY;
      for (let ty = 0; ty < 2; ty++)
        for (let tx = 0; tx < 2; tx++) {
          const x = tx * 256 + B.x;
          const y = ty * 256 + B.y;
          g.rect((x - 12) * k, (y - 8) * k, (B.w + 24) * k, (B.h + 23) * k);
        }
      g.clip('evenodd');
    };
    const facade = (src, style) => {
      const brick = style === 'brick';
      const g = src.image.getContext('2d');
      g.save();
      wallClip(g, 1);
      if (brick) {
        g.globalAlpha = 1;
        tile(g, I.brick_d, 512, 256);
      } else {
        g.globalCompositeOperation = 'multiply';
        g.globalAlpha = 0.55;
        tile(g, I.plas_d, 512, 256);
      }
      g.restore();
      src.needsUpdate = true;
      const nc = document.createElement('canvas');
      nc.width = nc.height = 1024;
      const n = nc.getContext('2d');
      n.fillStyle = 'rgb(128,128,255)';
      n.fillRect(0, 0, 1024, 1024);
      n.save();
      wallClip(n, 2);
      tile(n, brick ? I.brick_n : I.plas_n, 1024, brick ? 512 : 256);
      n.restore();
      const rc = document.createElement('canvas');
      rc.width = rc.height = 512;
      const r = rc.getContext('2d');
      r.fillStyle = '#fff';
      r.fillRect(0, 0, 512, 512);
      const B = ENV_BAY;
      const N = (nx, ny) =>
        'rgb(' +
        Math.round(128 + nx * 127) +
        ',' +
        Math.round(128 + ny * 127) +
        ',' +
        Math.round(128 + Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) * 127) +
        ')';
      for (let ty = 0; ty < 2; ty++)
        for (let tx = 0; tx < 2; tx++) {
          const x = (tx * 256 + B.x) * 2;
          const y = (ty * 256 + B.y) * 2;
          const w = B.w * 2;
          const h = B.h * 2;
          const f = 16;
          const e = 7;
          n.fillStyle = 'rgb(128,128,255)';
          n.fillRect(x - f, y - f, w + 2 * f, h + 2 * f);
          n.fillStyle = N(0, 0.7);
          n.fillRect(x - f, y - f, w + 2 * f, e);
          n.fillStyle = N(0, -0.7);
          n.fillRect(x - f, y + h + f - e, w + 2 * f, e);
          n.fillStyle = N(-0.7, 0);
          n.fillRect(x - f, y - f, e, h + 2 * f);
          n.fillStyle = N(0.7, 0);
          n.fillRect(x + w + f - e, y - f, e, h + 2 * f);
          n.fillStyle = N(0, -0.8);
          n.fillRect(x, y, w, 12);
          n.fillStyle = N(0.8, 0);
          n.fillRect(x, y, 12, h);
          n.fillStyle = N(-0.8, 0);
          n.fillRect(x + w - 12, y, 12, h);
          n.fillStyle = N(0, 0.8);
          n.fillRect(x, y + h - 8, w, 8);
          n.fillStyle = N(0, 0.85);
          n.fillRect(x - 24, y + h + 12, w + 48, 10);
          n.fillStyle = N(0, -0.6);
          n.fillRect(x - 24, y + h + 26, w + 48, 6);
          const bayTone = (tx + 2 * ty) / 3;
          const wallRoughness = Math.round((brick ? 206 : 220) + 16 * bayTone);
          r.fillStyle = 'rgb(' + [wallRoughness, wallRoughness, wallRoughness].join(',') + ')';
          r.fillRect(tx * 256, ty * 256, 256, 256);
          const glass = Math.round(38 + 20 * bayTone);
          r.fillStyle = 'rgb(' + [glass, glass, glass].join(',') + ')';
          r.fillRect(x / 2 + 3, y / 2 + 3, w / 2 - 6, h / 2 - 6);
        }
      const nt = canvasTex(nc);
      const rt = canvasTex(rc);
      nt.repeat.copy(src.repeat);
      rt.repeat.copy(src.repeat);
      return { nt, rt };
    };
    const made = new Map();
    const swap = (o, mk) => {
      const m = o.material;
      let n = made.get(m);
      if (!n) {
        n = mk(m);
        if (!n) return;
        takeShader(n, m);
        made.set(m, n);
      }
      o.material = n;
    };
    const phys = (m, o) =>
      new THREE.MeshPhysicalMaterial(
        Object.assign(
          {
            color: m.color,
            vertexColors: m.vertexColors,
            map: m.map,
            side: m.side,
            roughness: 1,
            metalness: 0,
            reflectivity: 0.2,
            envMapIntensity: 0.15,
          },
          o,
        ),
      );
    let roofT = null;
    let barkT = null;
    let granT = null;
    const lin = (h) => new THREE.Color(h);
    const near = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.004;
    const kerbC = [0xd4d0c7, 0xa9a59c].map(lin);
    scene.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      const m = o.material;
      const fx = m.map && m.map.fx;
      if (smallTown && m.isMeshLambertMaterial && (fx === 'plain' || fx === 'shutter' || fx === 'brick')) {
        swap(o, () => {
          const F = facade(m.map, fx);
          const n = phys(m, { normalMap: F.nt, roughnessMap: F.rt, envMapIntensity: 0.22 });
          if (fx !== 'brick') n.color = m.color.clone().multiplyScalar(1.06);
          return n;
        });
        envGround(o.material);
      } else if (smallTown && m.isMeshLambertMaterial && fx === 'roof')
        swap(o, () => {
          if (!roofT) {
            roofT = { d: imgTex('roof_d', true), n: imgTex('roof_n') };
          }
          return phys(m, { map: roofT.d, normalMap: roofT.n, color: m.color.clone().multiplyScalar(1.12) });
        });
      else if (smallTown && m.isMeshLambertMaterial && fx === 'bark')
        swap(o, () => {
          if (!barkT) {
            barkT = { d: imgTex('bark_d', true), n: imgTex('bark_n') };
            barkT.d.repeat.set(1, 2);
            barkT.n.repeat.copy(barkT.d.repeat);
          }
          return phys(m, { map: barkT.d, normalMap: barkT.n, color: m.color.clone().multiplyScalar(1.6) });
        });
      else if (
        m.isMeshLambertMaterial &&
        !m.map &&
        !m.vertexColors &&
        kerbC.some((c) => near(c, m.color)) &&
        !o.isInstancedMesh
      )
        swap(o, () => {
          if (!granT) {
            granT = { d: imgTex('gran_d', true), n: imgTex('gran_n') };
            const r = 1 / (0.22 * 1.2);
            granT.d.repeat.set(r, r);
            granT.n.repeat.copy(granT.d.repeat);
          }
          return phys(m, {
            map: granT.d,
            normalMap: granT.n,
            color: m.color.clone().multiplyScalar(1.65),
            polygonOffset: m.polygonOffset,
            polygonOffsetFactor: m.polygonOffsetFactor,
            polygonOffsetUnits: m.polygonOffsetUnits,
          });
        });
    });
    const dt = SCENERY.decalTex;
    const cell = DECAL.cobble;
    if (dt && cell && I.cob_d && I.cob_d.width) {
      const g = dt.image.getContext('2d');
      const [cx, cy, cw, ch] = cell;
      g.save();
      g.clearRect(cx, cy, cw, ch);
      for (let x = 0; x < cw; x += ch) g.drawImage(I.cob_d, cx + x, cy, ch, ch);
      g.globalCompositeOperation = 'destination-in';
      const gr = g.createLinearGradient(cx, 0, cx + cw, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.04, 'rgba(0,0,0,0.95)');
      gr.addColorStop(0.96, 'rgba(0,0,0,0.95)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(cx, cy, cw, ch);
      g.restore();
      dt.needsUpdate = true;
    }
    const leat = imgTex('leat_n');
    const weave = upholsteryWeave();
    weave.anisotropy = an;
    const grain = {
      Liner: [weave, 110, 0.38],
      SeatFabric: [weave, 60, 0.85],
      Sleeve: [weave, 12, 0.6],
      WheelLeather: [leat, 14, 0.85],
      SoftTopW: [leat, 16, 0.6],
      SoftTop: [leat, 32, 0.58],
      Trim: [leat, 36, 0.48],
      SeatSide: [leat, 38, 0.55],
    };
    carGroup.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        const surface = grain[m.name];
        if (!surface || !m.isMeshStandardMaterial || m.normalMap) continue;
        const [texture, repeat, strength] = surface;
        if (!texture.image?.width) continue;
        m.normalMap = texture.clone();
        m.normalMap.repeat.setScalar(repeat);
        m.normalScale.setScalar(strength);
        m.needsUpdate = true;
      }
    });
    if (ENV.on) envPatchScene();
  });
}

function envPoolBake() {
  const lamps = ENV.lamps;
  if (!lamps.length && !renderer.gpuEnv) {
    ENV.U.envPool.value = null;
    return;
  }
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const l of lamps) {
    x0 = Math.min(x0, l.x);
    x1 = Math.max(x1, l.x);
    z0 = Math.min(z0, l.z);
    z1 = Math.max(z1, l.z);
  }
  const reach = 32;
  const span = Math.max(x1 - x0, z1 - z0) + 2 * reach + 8;
  const origin = [(x0 + x1 - span) / 2, (z0 + z1 - span) / 2];
  const half =
    renderer.isWebGPURenderer ||
    renderer.extensions.has('EXT_color_buffer_half_float') ||
    renderer.extensions.has('EXT_color_buffer_float');
  const size = MAP.info?.city ? 1024 : 2048;
  const target = (ENV.poolTarget ??= new THREE.RenderTarget(size, size, {
    type: half ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  }));
  if (!lamps.length) {
    ENV.U.envPool.value = target.texture;
    ENV.U.envPoolAt.value.set(0, 0, 0, 0);
    return;
  }
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const place = new Float32Array(lamps.length * 3);
  const light = new Float32Array(lamps.length * 3);
  lamps.forEach((l, i) => {
    const k = ENV_LAMP[l.kind];
    const candela = (illuminanceToScene(k[3]) / Math.PI) * 1000;
    place.set([l.x, l.y, l.z], i * 3);
    light.set([k[0] * candela, k[1] * candela, k[2] * candela], i * 3);
  });
  quad.setAttribute('lampAt', new THREE.InstancedBufferAttribute(place, 3));
  quad.setAttribute('lampLight', new THREE.InstancedBufferAttribute(light, 3));
  quad.instanceCount = lamps.length;
  const mesh = new THREE.Mesh(
    quad,
    renderer.gpuEnv
      ? renderer.gpuEnv.pool(new THREE.Vector4(origin[0], origin[1], 1 / span, 1 / span), reach)
      : new THREE.ShaderMaterial({
          uniforms: { mapAt: { value: new THREE.Vector4(origin[0], origin[1], 1 / span, 1 / span) } },
          depthTest: false,
          depthWrite: false,
          transparent: true,
          blending: THREE.CustomBlending,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneFactor,
          vertexShader: [
            'attribute vec3 lampAt, lampLight; uniform vec4 mapAt; varying vec2 away; varying vec3 light; varying float height;',
            'void main() { away = position.xy * ' + reach.toFixed(1) + '; light = lampLight; height = lampAt.y;',
            '  gl_Position = vec4(((lampAt.xz + away) - mapAt.xy) * mapAt.zw * 2.0 - 1.0, 0.0, 1.0); }',
          ].join('\n'),
          fragmentShader: [
            'varying vec2 away; varying vec3 light; varying float height;',
            'void main() { float r2 = dot(away, away) + height * height, r = sqrt(r2), up = height / r;',
            '  gl_FragColor = vec4(light * (up / max(r2, 1.0) * (1.0 - smoothstep(9.0, 30.0, r)) * smoothstep(0.02, 0.45, up)), 1.0); }',
          ].join('\n'),
        }),
  );
  mesh.frustumCulled = false;
  const before = renderer.getRenderTarget();
  const colour = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 1);
  renderer.clear();
  renderer.render(mesh, new THREE.OrthographicCamera());
  renderer.setRenderTarget(before);
  renderer.setClearColor(colour, alpha);
  quad.dispose();
  mesh.material.dispose();
  ENV.U.envPool.value = target.texture;
  ENV.U.envPoolAt.value.set(origin[0], origin[1], 1 / span, 1 / span);
}
export function envStreamLamps(lights) {
  ENV.pendingLamps = lights;
}

function fillLampGlow(A) {
  ENV.lamps.forEach((l, j) => {
    const i = j + 320;
    const c = ENV_LAMP[l.kind];
    A.pos.setXYZ(i, l.x, l.y - 0.08, l.z);
    A.col.setXYZ(i, c[0], c[1], c[2]);
    A.size.setX(i, l.kind === 2 ? 0.55 : 0.6);
  });
}

function updateStreamLamps() {
  if (!ENV.pendingLamps || (ENV.frame < ENV.nextLampBake && ENV.lamps.length)) return;
  const lights = ENV.pendingLamps;
  ENV.pendingLamps = null;
  ENV.nextLampBake = ENV.frame + 24;
  const capacity = ENV.gMax - 320;
  const distance = (l) => (l.x - P.x) ** 2 + (l.z - P.z) ** 2;
  ENV.lamps = lights.length > capacity ? lights.sort((a, b) => distance(a) - distance(b)).slice(0, capacity) : lights;
  ENV.lx = 1e9;
  ENV.gInit = false;
  fillLampGlow(ENV.gA);
  envPoolBake();
}

function envGlowBuild() {
  const max = (MAP.info?.city ? 2048 : ENV.lamps.length) + 320;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = (ENV.gA = {
    pos: new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3),
    col: new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3),
    size: new THREE.InstancedBufferAttribute(new Float32Array(max), 1),
  });
  for (const k in A) A[k].setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iPos', A.pos);
  g.setAttribute('iCol', A.col);
  g.setAttribute('iSize', A.size);
  fillLampGlow(A);
  const uniforms = { uI: { value: 1 }, uHalo: { value: 0.2 }, uFog: { value: new THREE.Vector2(100, 1000) } };
  const m = renderer.gpuEnv
    ? renderer.gpuEnv.glow(uniforms)
    : new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        uniforms,
        vertexShader:
          'attribute vec3 iPos; attribute vec3 iCol; attribute float iSize; uniform vec2 uFog; varying vec2 vU; varying vec3 vC;\nvoid main(){ vec4 mv = viewMatrix * vec4(iPos, 1.0); float dist = -mv.z; float s = iSize * (1.0 + dist * 0.03); mv.xy += position.xy * s; vU = position.xy; vC = iCol * (1.0 - 0.92 * smoothstep(uFog.x, uFog.y, dist)); gl_Position = projectionMatrix * mv; }',
        fragmentShader:
          'uniform float uI; uniform float uHalo; varying vec2 vU; varying vec3 vC;\nvoid main(){ float r = length(vU); float a = exp(-r * r * 22.0) * 1.3 + exp(-r * 4.5) * uHalo * (1.0 - smoothstep(0.7, 1.0, r)); gl_FragColor = vec4(vC * a * uI, 1.0); }',
      });
  const mesh = (ENV.glow = new THREE.Mesh(g, m));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;
  mesh.userData.envSkip = true;
  scene.add(mesh);
  g.instanceCount = 0;
  ENV.gMax = max;
}

function envRainBuild() {
  const N = 5500;
  const pos = new Float32Array(N * 6);
  const end = new Float32Array(N * 2);
  const spd = new Float32Array(N * 2);
  const r = mulberry32(77);
  for (let i = 0; i < N; i++) {
    const x = r() * 30;
    const y = r() * 20;
    const z = r() * 30;
    const s = 0.8 + r() * 0.45;
    pos.set([x, y, z, x, y, z], i * 6);
    end[i * 2 + 1] = 1;
    spd[i * 2] = spd[i * 2 + 1] = s;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  g.setAttribute('aSpd', new THREE.BufferAttribute(spd, 1));
  const uniforms = {
    uCam: { value: new THREE.Vector3() },
    uT: { value: 0 },
    uVel: { value: new THREE.Vector3() },
    uCol: { value: new THREE.Vector3(0.8, 0.82, 0.85) },
    uA: { value: 0.4 },
    uHead: { value: new THREE.Vector4() },
    uHD: { value: new THREE.Vector3(1, 0, 0) },
  };
  const m = renderer.gpuEnv
    ? renderer.gpuEnv.rain(uniforms)
    : new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        uniforms,
        vertexShader: [
          'uniform vec3 uCam, uVel; uniform float uT; uniform vec4 uHead; uniform vec3 uHD; attribute float aEnd, aSpd; varying float vA; varying float vL;',
          'void main() {',
          '  vec3 B = vec3(30.0, 20.0, 30.0), fall = vec3(0.9, -9.5 * aSpd, 0.4);',
          '  vec3 p = uCam + mod(position + fall * uT - uCam, B) - B * 0.5; p.y += 4.0;',
          '  vec3 rel = p - uCam; float dh = length(rel.xz);',
          '  vL = 0.0; if (uHead.w > 0.0) { vec3 d = p - uHead.xyz; float fw = dot(d.xz, uHD.xy); if (fw > 0.5) { float lat = dot(d.xz, vec2(-uHD.y, uHD.x)) / fw; vL = smoothstep(0.6, 0.1, abs(lat)) * smoothstep(0.25, 0.0, d.y / fw - uHD.z) * 26.0 / (dot(d, d) * 0.05 + 6.0); } }',
          '  p += (fall - uVel) * (0.028 * aEnd);',
          '  vA = smoothstep(2.0, 3.2, dh) * (1.0 - smoothstep(10.0, 15.0, dh));',
          '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }',
        ].join('\n'),
        fragmentShader:
          'uniform vec3 uCol; uniform float uA; varying float vA; varying float vL;\nvoid main(){ gl_FragColor = vec4(uCol * (1.0 + vL), uA * vA * min(1.0, 0.6 + vL)); }',
      });
  const ls = (ENV.rain = new THREE.LineSegments(g, m));
  ls.frustumCulled = false;
  ls.visible = false;
  ls.renderOrder = 6;
  ls.layers.set(1);
  ls.userData.envSkip = true;
  scene.add(ls);
}

function envScreenBuild() {
  const g = new THREE.BufferGeometry();
  const x0 = 2.4;
  const y0 = 0.955;
  const x1 = 1.63;
  const y1 = 1.56;
  const w = 0.82;
  const len = Math.hypot(x1 - x0, y1 - y0);
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, -w, x0, y0, w, x1, y1, w, x1, y1, -w], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([-w, 0, w, 0, w, len, -w, len], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const uniforms = {
    uWt: { value: 0 },
    uIdle: { value: 999 },
    uRain: { value: 0 },
    uAmb: { value: new THREE.Vector3(0.8, 0.8, 0.8) },
    uT: { value: 0 },
  };
  const m = renderer.gpuEnv
    ? renderer.gpuEnv.screen(uniforms)
    : new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        uniforms,
        vertexShader:
          'varying vec2 g; void main(){ g = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: [
          'varying vec2 g; uniform float uWt, uIdle, uRain, uT; uniform vec3 uAmb;',
          'const float TH = 1.46, TC = 1.3;',
          'float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
          'vec2 h2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }',
          'float since(float a) { float p1 = acos(clamp(1.0 - 2.0 * a / TH, -1.0, 1.0)) / 6.2832, ph = fract(uWt / TC); float d1 = ph - p1; if (d1 < 0.0) d1 += 1.0; float d2 = ph - (1.0 - p1); if (d2 < 0.0) d2 += 1.0; float s = min(d1, d2) * TC; return s > uWt ? 999.0 : s; }',
          'void wiper(vec2 piv, float r0, float r1, float th, inout float age, inout float blade) {',
          '  vec2 q = g - piv; float r = length(q), a = atan(q.y, q.x);',
          '  if (r > r0 && r < r1 && a > 0.0 && a < TH) age = min(age, since(a) + uIdle);',
          '  float da = a - th + 0.02, dl = r * abs(sin(da));',
          '  if (cos(da) > 0.0) { if (r > r0 && r < r1) blade = max(blade, 1.0 - smoothstep(0.006, 0.0085, dl)); if (r < r1 * 0.72) blade = max(blade, 1.0 - smoothstep(0.003, 0.0045, abs(dl - 0.004))); }',
          '}',
          'void main() {',
          '  float age = 999.0, blade = 0.0, th = TH * 0.5 * (1.0 - cos(6.2832 * fract(uWt / TC)));',
          '  wiper(vec2(-0.58, 0.035), 0.13, 0.63, th, age, blade); wiper(vec2(0.1, 0.035), 0.12, 0.57, th, age, blade);',
          '  vec3 col = vec3(0.0); float al = 0.0;',
          '  if (uRain > 0.0) for (int L = 0; L < 3; L++) {',
          '    float cs = L == 0 ? 0.026 : L == 1 ? 0.013 : 0.052; vec2 id = floor(g / cs + float(L) * 17.3);',
          '    if (h1(id + 3.3) > (L == 1 ? 0.5 : 0.4)) continue;',
          '    vec2 rn = h2(id), c = (id - float(L) * 17.3 + 0.28 + 0.44 * rn) * cs; float k = h1(id + 5.7), rad = cs * (0.07 + 0.15 * k) * (L == 2 ? 0.7 : 1.0);',
          '    float delay = h1(id + 9.1) * (L == 1 ? 1.6 : L == 0 ? 4.0 : 9.0) / uRain; if (age < delay) continue;',
          '    vec2 n = (g - c) / rad; n.y *= 0.86; float dd = length(n); if (dd > 1.0) continue;',
          '    float grow = smoothstep(0.0, 0.25, age - delay);',
          '    vec3 dc = uAmb * mix(1.4, 0.62, smoothstep(-0.7, 0.7, n.y)) * (1.0 - 0.4 * smoothstep(0.6, 1.0, dd)) + vec3(0.9) * smoothstep(0.35, 0.0, length(n - vec2(-0.3, 0.35))) * (0.25 + uAmb.g);',
          '    float da = smoothstep(1.0, 0.7, dd) * 0.55 * grow; col = mix(col, dc, da); al = max(al, da);',
          '  }',
          '  col = mix(col, vec3(0.012), blade); al = max(al, blade);',
          '  if (al < 0.004) discard; gl_FragColor = vec4(col, al); }',
        ].join('\n'),
      });
  const mesh = (ENV.screen = new THREE.Mesh(g, m));
  mesh.layers.set(1);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.visible = false;
  mesh.userData.envSkip = true;
  carGroup.add(mesh);
}

function envBindOptions() {
  const o = SIM.opt;
  clampMoodOpt(o);
  for (const [id, k] of [
    ['oTime', 'time'],
    ['oWeather', 'weather'],
  ]) {
    const el = $(id);
    if (!el) continue;
    el.value = o[k];
    el.onchange = () => {
      o[k] = el.value;
      saveOpt();
      rollConditions([k]);
      envApply();
    };
  }
}
export function envInit() {
  SIM.env = SIM.wx = Object.assign(SIM.wx || {}, {
    time: 'tag',
    weather: 'klar',
    dark: false,
    wet: false,
    rain: false,
    fog: false,
  });
  envUniforms();
  if (renderer.gpuSurfaces) renderer.gpuSurfaces.uniforms = ENV.U;
  const hemi = scene.children.find((o) => o.isHemisphereLight);
  const sun = SIM.sun;
  const hill = SIM.sky.children[0];
  ENV.hemi = hemi;
  ENV.hill = hill;
  ENV.base = {
    sunC: sun.color.clone(),
    sunI: sun.intensity,
    hS: hemi.color.clone(),
    hG: hemi.groundColor.clone(),
    hI: hemi.intensity,
    fog: scene.fog.color.clone(),
    fogN: scene.fog.near,
    fogF: scene.fog.far,
    bg: scene.background.clone(),
    exp: renderer.toneMappingExposure,
    sky: SIM.sky.material,
    hill: hill ? hill.material.color.clone() : null,
    cloud: SIM.cloudMat ? SIM.cloudMat.color.clone() : null,
  };
  ENV.clouds = scene.children.filter((o) => o.isMesh && o.material === SIM.cloudMat);
  ENV.lamps = MAP.info?.city
    ? []
    : SCENERY.lamps && SCENERY.lamps.length
      ? SCENERY.lamps
      : (W3.lamps || []).map((l) => ({ x: l.x + Math.cos(l.h) * 0.9, y: 7.4, z: l.z + Math.sin(l.h) * 0.9, kind: 0 }));
  ENV.skyU = envSkyUniforms();
  if (renderer.gpuEnv) scene.fogNode = renderer.gpuEnv.airFog(scene.fog, ENV.skyU);
  if (MAP.info?.city) {
    pictureTexture(CITY_PICTURES.daySky)
      .ready.then((tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        ENV.daySky = tex;
        if (ENV.cur?.def) envSkyBake();
      })
      .catch((error) => console.warn('Sky picture unavailable', error));
  }
  envPoolBake();
  ENV.skyMat = envSkyMaterial(ENV.skyU, true);
  ENV.skyView = envSkyView(ENV.skyU);
  SIM.sky.userData.bake = envSkyBake;
  envGlowBuild();
  envRainBuild();
  envScreenBuild();
  if (W3.sigLenses?.box) {
    W3.sigLenses.box.geometry.dispose();
    W3.sigLenses.box.geometry = signalHousingGeometry();
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x1b1e22,
      roughness: 0.44,
      metalness: 0.35,
      envMapIntensity: 0.85,
    });
    W3.sigLenses.box.material = housingMat;
    if (W3.sigLenses.bracket) W3.sigLenses.bracket.material = housingMat;
  }
  scene.traverse((o) => {
    if (!o.isInstancedMesh || !o.material?.isMeshPhysicalMaterial || o.material.clearcoat < 0.5) return;
    o.material.metalness = Math.max(o.material.metalness, 0.18);
    o.material.clearcoatRoughness = Math.min(o.material.clearcoatRoughness, 0.04);
    o.material.envMapIntensity = Math.max(o.material.envMapIntensity, 1.5);
  });
  carGroup.traverse((o) => {
    if (!o.isMesh) return;
    if (renderer.gpuEnv) for (const m of [].concat(o.material)) m.fog = false;
    for (const m of [].concat(o.material))
      if (m.isMeshStandardMaterial && m.userData.envK == null) {
        m.userData.envK = 1;
        if (/^(SoftTop|SoftTopW|Trim)$/.test(m.name)) m.color.multiplyScalar(0.76);
        if (m.name === 'WheelLeather') m.roughness = 0.44;
        m.envMapIntensity = /Paint/.test(m.name)
          ? 1
          : /Decor|Satin/.test(m.name)
            ? 1.25
            : /Glass|Piano|Lens/.test(m.name)
              ? 0.95
              : /WheelLeather/.test(m.name)
                ? 0.72
                : 0.45;
        if (m.map && !m.emissiveMap && !m.transparent && m.emissive.getHex() === 0 && !/Paint|Tyre/.test(m.name)) {
          m.emissiveMap = m.map;
          ENV.cabin.push(m);
        }
      }
  });
  envSurfaces();
  envDetail();
  ENV.ready = true;
  envBindOptions();
  const q = (k) => (location.search.match(new RegExp('[?&]' + k + '=(\\w+)')) || [])[1];
  if (ENV_TIMES[q('time')]) SIM.opt.time = q('time');
  if (ENV_WX[q('weather')]) SIM.opt.weather = q('weather');
  rollConditions(['time', 'weather']);
  busOn('driveStart', () => envApply());
  envApply();
}
export function envApply() {
  if (!ENV.ready) return;
  const time = ENV_TIMES[SIM.cond.time] ? SIM.cond.time : 'tag';
  const wxn = ENV_WX[SIM.cond.weather] ? SIM.cond.weather : 'klar';
  const T = ENV_TIMES[time];
  const W = ENV_WX[wxn];
  const B = ENV.base;
  const U = ENV.U;
  const sun = SIM.sun;
  const hemi = ENV.hemi;
  const def = time === 'tag' && wxn === 'klar';
  Object.assign(SIM.env, { time, weather: wxn, dark: T.dark, wet: W.wet >= 1, rain: W.rain > 0, fog: wxn === 'nebel' });
  ENV.cur = { T, W, def };
  const moon = time === 'nacht';
  sun.shadow.intensity = moon ? 0 : 1;
  SIM.shadowEvery = moon ? 0 : W.rain > 0 || W.skyFog >= 1 ? 3 : 1;
  for (const m of ENV.cabin) {
    const lift = /Liner/.test(m.name) ? 0.38 : 1;
    m.emissive.setRGB(0.84, 0.9, 1).multiplyScalar((T.cabin || 0) * lift);
  }
  ENV.on = !def;
  ENV.lx = 1e9;
  for (const c of ENV.clouds) c.visible = W.cloud === 0;
  if (def) {
    sun.color.copy(B.sunC);
    sun.intensity = B.sunI;
    hemi.color.copy(B.hS);
    hemi.groundColor.copy(B.hG);
    hemi.intensity = B.hI;
    scene.fog.color.copy(B.fog);
    scene.fog.near = B.fogN;
    scene.fog.far = B.fogF;
    scene.background.copy(B.bg);
    renderer.toneMappingExposure = B.exp;
    if (ENV.hill) {
      ENV.hill.material.color.copy(B.hill);
      ENV.hill.visible = true;
    }
    if (SIM.cloudMat) SIM.cloudMat.color.copy(B.cloud);
    SIM.sunOff = MAP.info?.city ? new THREE.Vector3(-104, 104, -82) : new THREE.Vector3(-100, 124, 70);
    if (MAP.info?.city) {
      sun.intensity *= 1.18;
      hemi.intensity *= 0.58;
      sun.color.setHex(0xfff1d6);
      hemi.groundColor.setHex(0x7c7166);
      hemi.color.setHex(0xa6caf7);
      scene.fog.near = 95;
      scene.fog.far = 1080;
      renderer.toneMappingExposure *= 0.94;
    }
    envSkyApply(T, W, [0.812, 0.886, 0.941], SIM.sunOff);
    SIM.skyline?.dress(false, scene.fog.color);
    U.envOn.value = 0;
    U.envWet.value = 0;
    U.envLampEm.value = 0;
    U.envPoolK.value = 0;
    U.envRain.value = 0;
    for (const m of ENV_TEX.surf) m.envMapIntensity = 0.32;
    U.envWinOn.value.set(0, 0, 0);
    U.envBas.value.set(1, 1, 1);
    for (const v of U.envL.value) v.w = 0;
    for (const v of U.envS.value) v.w = 0;
    ENV.glow.visible = false;
    ENV.rain.visible = false;
    envReflect();
    return;
  }
  if (!ENV.scanned || ENV.scanned !== scene.children.length) {
    envPatchScene();
    ENV.scanned = scene.children.length;
  }
  const grey = (c, k) => {
    const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    return [c[0] + (l * 0.98 - c[0]) * k, c[1] + (l - c[1]) * k, c[2] + (l * 1.04 - c[2]) * k];
  };
  const col = new THREE.Color();
  const gc = (hex, k) => {
    col.setHex(hex);
    const g = grey([col.r, col.g, col.b], k);
    return col.setRGB(g[0], g[1], g[2]).clone();
  };
  const L = wxn === 'klar' && T.clear ? T.clear : T;
  sun.color.copy(gc(L.sunC, W.grey * 0.7));
  sun.intensity = illuminanceToScene(L.sunLux * W.sunK, T.adaptation);
  hemi.color.copy(gc(L.hS, W.grey * 0.8));
  hemi.groundColor.copy(gc(L.hG, W.grey * 0.5));
  hemi.intensity = illuminanceToScene(L.skyLux * W.hemiK * (T.dark && W.cloud ? 0.85 : 1), T.adaptation);
  SIM.sunOff = new THREE.Vector3(T.sun[0], T.sun[1], T.sun[2]);
  if (MAP.info?.city && moon) {
    hemi.color.setHex(0x899fc8);
    hemi.groundColor.setHex(0x514539);
    hemi.intensity *= 1.65;
  }
  const day = T.dark ? 0 : 1;
  const fg = grey(T.fog, W.grey).map((v) => v * (W.grey ? (day ? 0.98 : 1.15) * W.dim : 1));
  scene.fog.color.setRGB(fg[0], fg[1], fg[2], THREE.SRGBColorSpace);
  scene.background.copy(scene.fog.color);
  scene.fog.near = Math.max(1, T.fogN * W.fogN);
  scene.fog.far = T.fogF * W.fogF * (W.skyFog >= 1 && T.dark ? 0.85 : 1);
  renderer.toneMappingExposure = L.exp;
  envSkyApply(T, W, fg, SIM.sunOff);
  SIM.skyline?.dress(T.dark, scene.fog.color, W.skyFog === 0);
  if (ENV.hill) {
    ENV.hill.visible = W.skyFog < 1;
    ENV.hill.material.color.setRGB(fg[0] * 0.8, fg[1] * 0.82, fg[2] * 0.85).convertSRGBToLinear();
  }
  if (SIM.cloudMat) SIM.cloudMat.color.setRGB(T.cloud[0], T.cloud[1], T.cloud[2]).convertSRGBToLinear();
  const amb = 0.55 * W.hemiK + 0.45 * W.sunK;
  U.envOn.value = 1;
  U.envWet.value = W.wet;
  U.envLampEm.value = T.lamps * 2.6;
  U.envPoolK.value = (T.lamps * T.adaptation) / 1000;
  U.envRain.value = W.rain;
  for (const m of ENV_TEX.surf) m.envMapIntensity = 0.32 + 0.92 * W.wet;
  U.envWinOn.value.fromArray(T.win);
  U.envBas.value.set(T.bas[0] * amb, T.bas[1] * amb, T.bas[2] * amb);
  U.envSkyR.value
    .set(Math.pow(fg[0], 2.2), Math.pow(fg[1], 2.2), Math.pow(fg[2], 2.2))
    .multiplyScalar(day ? 0.85 : 1.6);
  for (const v of U.envL.value) v.w = 0;
  ENV.glow.visible = T.lamps > 0 || W.rain > 0 || W.skyFog >= 1;
  ENV.glow.material.uniforms.uHalo.value = 0.2 + 0.25 * W.wet + 0.5 * W.skyFog;
  ENV.glow.material.uniforms.uFog.value.set(scene.fog.near + 20, scene.fog.far * (W.skyFog >= 1 ? 1.5 : 1.1));
  ENV.rain.visible = W.rain > 0;
  const rb = day ? 0.95 : time === 'nacht' ? 0.16 : 0.4;
  ENV.rain.material.uniforms.uCol.value.set(rb, rb * 1.02, rb * 1.06);
  ENV.rain.material.uniforms.uA.value = day ? 0.5 : 0.45;
  ENV.screen.material.uniforms.uRain.value = W.rain;
  ENV.screen.material.uniforms.uAmb.value
    .set(fg[0], fg[1], fg[2])
    .multiplyScalar(day ? 1 : 1.5)
    .addScalar(day ? 0 : 0.1);
  envReflect();
}

export function envMirror(on) {
  if (!ENV.ready || !ENV.on) return;
  ENV.glow.material.uniforms.uI.value = on ? 0.5 : 1;
}
export function envFrame() {
  if (!ENV.ready) return;
  const now = performance.now();
  const dt = Math.min(0.1, (now - (ENV.last || now)) / 1000);
  ENV.last = now;
  ENV.frame++;
  if (MAP.info?.city) ENV.skyU.uWind.value = TR.time / 34;
  if (ENV.skyU.uPhoto.value) {
    SIM.sun.intensity = ENV.base.sunI * (0.81 + 0.045 * Math.sin(TR.time * 0.13));
  }
  const cur = ENV.cur;
  const U = ENV.U;
  const sm = ENV.screen.material.uniforms;
  const T_C = 1.3;
  const want = !!P.wiper;
  if (ENV.wRun) {
    const ph0 = (ENV.wt / T_C) % 1;
    ENV.wt += dt;
    if (!want && (ENV.wt / T_C) % 1 < ph0) {
      ENV.wt = Math.round(ENV.wt / T_C) * T_C;
      ENV.wRun = false;
      ENV.idle = 0;
    }
  } else {
    ENV.idle += dt;
    if (want) {
      ENV.wRun = true;
    }
  }
  if (!ENV.wRun && ENV.idle > 900) ENV.idle = 900;
  ENV.screen.visible = (cur && cur.W.rain > 0) || ENV.wRun;
  if (ENV.screen.visible) {
    sm.uWt.value = ENV.wt;
    sm.uIdle.value = ENV.wRun ? 0 : ENV.idle;
    sm.uT.value = now / 1000;
  }
  if (!ENV.on) return;
  U.envT.value = (now / 1000) % 600;
  const T = cur.T;
  const W = cur.W;
  const dark = T.dark;
  if (AP.on) {
    if (dark || W.rain || W.skyFog >= 1) P.lights = true;
    if (W.rain) P.wiper = true;
  }
  if (T.lamps > 0 && MAP.info?.city) updateStreamLamps();
  if (T.lamps > 0 && (ENV.frame % 20 === 0 || hyp(P.x - ENV.lx, P.z - ENV.lz) > 5)) {
    ENV.lx = P.x;
    ENV.lz = P.z;
    const fx = P.x + Math.cos(P.h) * 25;
    const fz = P.z + Math.sin(P.h) * 25;
    const L = ENV.lamps;
    const near = [];
    for (let i = 0; i < L.length; i++) {
      const dx = L[i].x - fx;
      const dz = L[i].z - fz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 32400) near.push([d2, i]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const n = Math.min(ENV.NL, near.length);
    const rmax = near.length > ENV.NL ? Math.sqrt(near[ENV.NL][0]) : 180;
    for (let i = 0; i < ENV.NL; i++) {
      const v = U.envL.value[i];
      if (i >= n) {
        v.w = 0;
        continue;
      }
      const l = L[near[i][1]];
      const k = ENV_LAMP[l.kind];
      const fade = clamp((rmax - Math.sqrt(near[i][0])) / (rmax * 0.15), 0, 1);
      v.set(l.x, l.y, l.z, (illuminanceToScene(k[3], T.adaptation) * fade) / Math.PI);
      U.envLC.value[i].set(k[0], k[1], k[2]);
    }
  }
  let ns = 0;
  const Sv = U.envS.value;
  const SD = U.envSD.value;
  const lit = dark || W.rain > 0 || W.skyFog >= 1;
  if (P.lights) ns = ownHeadlights(ownRoad, dark, Sv, SD);
  const rm = ENV.rain.material.uniforms;
  const { c, s, pitch } = ownRoad;
  const head = lampAt(ownRoad, 3.5, 0.66, 0);
  rm.uHead.value.set(head.x, head.y, head.z, P.lights && dark ? 1 : 0);
  rm.uHD.value.set(c, s, Math.tan(pitch));
  const A = ENV.gA;
  const n0 = ENV.lamps.length;
  let gi = 0;
  if (lit) {
    const cam = ENV.camW || (ENV.camW = new THREE.Vector3());
    carGroup.updateMatrixWorld(true);
    camera.getWorldPosition(cam);
    ({ ns, gi } = trafficLights(cam, dark, A, Sv, SD, ns));
  }
  for (let i = ns; i < ENV.NS; i++) Sv[i].w = 0;
  if (ENV.glow.visible) {
    const g = ENV.glow.geometry;
    const used = Math.max(gi, ENV.gPrev || 0);
    for (let i = gi; i < used; i++) A.size.setX(i, 0);
    ENV.gPrev = gi;
    g.instanceCount = T.lamps > 0 ? 320 + n0 : gi;
    if (!ENV.gInit) {
      ENV.gInit = true;
      for (const k in A) {
        A[k].clearUpdateRanges();
        A[k].needsUpdate = true;
      }
    } else if (used > 0)
      for (const k in A) {
        A[k].clearUpdateRanges();
        A[k].addUpdateRange(0, used * A[k].itemSize);
        A[k].needsUpdate = true;
      }
  }
  if (ENV.rain.visible) {
    const cam = ENV.camW;
    if (cam) {
      rm.uCam.value.copy(cam);
      rm.uT.value = (now / 1000) % 600;
      rm.uVel.value.set(c * P.v, 0, s * P.v);
    }
  }
}

const LAMP = new THREE.Vector3();
function lampAt({ x, y, z, pitch, c, s }, ahead, up, side) {
  const along = ahead * Math.cos(pitch) - up * Math.sin(pitch);
  const height = ahead * Math.sin(pitch) + up * Math.cos(pitch);
  return LAMP.set(x + c * along - s * side, y + height, z + s * along + c * side);
}

export function ownHeadlights(road, dark, Sv, SD) {
  const power = 3400 * (dark ? 1 : 0.35);
  for (const i of [0, 1]) {
    const lamp = lampAt(road, 3.5, 0.66, i ? 0.62 : -0.62);
    Sv[i].set(lamp.x, lamp.y, lamp.z, power);
    SD[i].set(road.c, road.s, Math.tan(road.pitch));
  }
  return 2;
}

export function trafficLights(cam, dark, A, Sv, SD, ns) {
  const profiles = roadProfiles(MAP);
  const lead = frameLead();
  const hk = dark ? 1 : 0.35;
  const cand = [];
  let gi = 0;
  const one = (v) => {
    if (v.parked || v.type === 'ped' || v.ball || !(v.len > 1)) return;
    const dx = v.x - P.x;
    const dz = v.z - P.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 90000) return;
    const shown = trafficPose(v, TR.time, lead);
    const vc = Math.cos(shown.h);
    const vs = Math.sin(shown.h);
    const y = vehicleHeight(v, profiles, shown.x, shown.z);
    const at = { x: shown.x, y, z: shown.z, pitch: vehiclePitch(v, profiles, y, shown), c: vc, s: vs };
    const big = v.type === 'truck' || v.type === 'bus';
    const bike = v.type === 'bike';
    const hy = big ? 0.9 : bike ? 0.95 : 0.68;
    const ty = big ? 1.05 : bike ? 0.8 : 0.9;
    const hl = v.len / 2 + 0.06;
    const hw = bike ? 0 : v.wid / 2 - 0.28;
    const tcx = cam.x - shown.x;
    const tcz = cam.z - shown.z;
    const dl = Math.hypot(tcx, tcz) || 1;
    const face = (tcx * vc + tcz * vs) / dl;
    if (d2 < 19600 && face > -0.2 && !bike) cand.push([d2, at, hl, hy]);
    for (const sd of bike ? [0] : [-1, 1]) {
      if (gi + 2 > 320) return;
      if (face > 0.05) {
        const k = Math.pow(face, 0.6) * (bike ? 0.5 : 1) * hk;
        const lamp = lampAt(at, hl, hy, hw * sd);
        A.pos.setXYZ(gi, lamp.x, lamp.y, lamp.z);
        A.col.setXYZ(gi, k, 0.95 * k, 0.82 * k);
        A.size.setX(gi++, dark ? 0.75 : 0.5);
      } else if (face < -0.05) {
        const far = clamp((d2 - 200) / 3400, 0.4, 1);
        const k = Math.pow(-face, 0.6) * (v.brake ? 1.5 : 0.75) * (dark ? 1 : 0.6) * far;
        const back = v._tailAt ? 0.04 - v._tailAt.x : hl;
        const side = (v._tailAt?.z ?? hw) * sd;
        const lamp = lampAt(at, -back, v._tailAt?.y ?? ty, side);
        A.pos.setXYZ(gi, lamp.x, lamp.y, lamp.z);
        A.col.setXYZ(gi, k, 0.06 * k, 0.03 * k);
        A.size.setX(gi++, v.brake ? 0.6 : 0.42);
      }
    }
  };
  for (const v of TR.veh) one(v);
  for (const v of TR.ab) one(v);
  const lenses = W3.sigLenses;
  if (lenses) {
    for (const kind of ['round', 'left', 'right']) {
      const mesh = lenses[kind];
      if (!mesh || !mesh.visible || !mesh.count || !mesh.instanceColor) continue;
      const ma = mesh.instanceMatrix.array;
      const ca = mesh.instanceColor.array;
      for (let i = 0; i < mesh.count && gi < 320; i++) {
        const ci = i * 3;
        const r = ca[ci];
        const g = ca[ci + 1];
        const b = ca[ci + 2];
        if (r < 0.25 && g < 0.25 && b < 0.25) continue;
        const mi = i * 16;
        const lx = ma[mi + 12];
        const ly = ma[mi + 13];
        const lz = ma[mi + 14];
        const dx = cam.x - lx;
        const dz = cam.z - lz;
        const d2 = dx * dx + dz * dz;
        if (d2 > 14400) continue;
        const nx = ma[mi + 8];
        const nz = ma[mi + 10];
        const nLen = Math.hypot(nx, nz) || 1;
        const dLen = Math.hypot(dx, dz) || 1;
        const face = (nx * dx + nz * dz) / (nLen * dLen);
        if (face <= 0.12) continue;
        const k = Math.pow(face, 0.5) * (dark ? 0.68 : 0.32);
        const out = 0.08 / nLen;
        A.pos.setXYZ(gi, lx + nx * out, ly, lz + nz * out);
        A.col.setXYZ(gi, r * k, g * k, b * k);
        A.size.setX(gi++, dark ? 0.42 : 0.3);
      }
    }
  }
  cand.sort((a, b) => a[0] - b[0]);
  for (const [, at, ahead, up] of cand) {
    if (ns >= Sv.length) break;
    const lamp = lampAt(at, ahead, up, 0);
    Sv[ns].set(lamp.x, lamp.y, lamp.z, 4200 * hk);
    SD[ns++].set(at.c, at.s, Math.tan(at.pitch));
  }
  return { ns, gi };
}
