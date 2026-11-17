// Time of day and weather. The default (Tag, klar) leaves the scene exactly as init3D built it:
// nothing here touches a material or a light until another setting is chosen.
//
// For the other settings: sun, sky light, fog and sky change; after dark the street lamps, shop and
// house windows and vehicle lamps light up. Lamp light on the road is worked out in the shaders of
// the world materials (nearest lamps and headlight cones passed as uniforms), so there are no real
// lights and no extra shadow passes. Rain adds streaks, a wet road (darker, with reflections of the
// lamps and the sky), drops on the windscreen and wipers.
//
// For other modules: SIM.env (same object as SIM.wx) = { time, weather, dark, wet, rain, fog }.
// The player's dipped headlights follow P.lights, the wipers P.wiper.
import { MODELS_HDR, MODELS_TEX } from '../data/models_tex.js';
import { clamp, hyp, mulberry32 } from '../core/util.js';
import { SIM } from '../core/state.js';
import { TR } from '../sim/traffic.js';
import { AP } from '../sim/autopilot.js';
import { W3 } from './world.js';
import { DECAL, SCENERY } from './scenery.js';
import { P } from '../sim/player.js';
import { saveOpt } from '../ui/settings.js';
import { camera, carGroup, renderer, scene } from './view.js';

const ENV = { NL: 20, NS: 6, ready: false, on: false, patched: 0, lamps: [], frame: 0, last: 0, wt: 0, idle: 999, wRun: false, lx: 1e9, lz: 1e9, cur: null };
const ENV_TIMES = {
  tag: { sun: [-100, 124, 70], sunC: 0xffedd2, sunI: 2.05, hS: 0xcfe2ff, hG: 0x8b8f72, hI: 1.05, fog: [0.62, 0.76, 0.87], fogN: 260, fogF: 1300, zen: [0.2, 0.42, 0.8], hor: [0.81, 0.89, 0.94], glow: [1, 0.92, 0.75], disk: 3, stars: 0, moon: 0, exp: 1.12, lamps: 0, win: [0, 0, 0], bas: [1, 1, 1], cloud: [1, 1, 1], dark: false },
  abend: { sun: [-142, 40, 92], sunC: 0xffae6e, sunI: 2.1, hS: 0xb4bedc, hG: 0x7a6a55, hI: 0.7, fog: [0.83, 0.68, 0.55], fogN: 220, fogF: 1250, zen: [0.2, 0.36, 0.68], hor: [0.98, 0.78, 0.56], glow: [1, 0.55, 0.22], disk: 3, stars: 0, moon: 0, exp: 1.12, lamps: 0, win: [0.05, 0.25, 0.2], bas: [0.9, 0.72, 0.55], cloud: [1, 0.75, 0.6], dark: false },
  daemmerung: { sun: [-150, 24, 85], sunC: 0xff9c78, sunI: 0.3, hS: 0x7386bd, hG: 0x3a3a46, hI: 0.62, fog: [0.3, 0.31, 0.43], fogN: 120, fogF: 950, zen: [0.06, 0.1, 0.27], hor: [0.66, 0.44, 0.4], glow: [0.9, 0.38, 0.18], disk: 0, stars: 0.3, moon: 0, exp: 1.2, lamps: 1, win: [0.42, 0.85, 1], bas: [0.24, 0.27, 0.38], cloud: [0.42, 0.33, 0.4], dark: true },
  nacht: { sun: [80, 132, -82], sunC: 0x9db4ff, sunI: 0.2, hS: 0x3a4d7c, hG: 0x121419, hI: 0.27, fog: [0.02, 0.026, 0.046], fogN: 60, fogF: 700, zen: [0.004, 0.008, 0.024], hor: [0.03, 0.04, 0.075], glow: [0, 0, 0], disk: 0, stars: 1, moon: 1, exp: 1.25, lamps: 1, win: [0.34, 0.4, 1], bas: [0.04, 0.05, 0.085], cloud: [0.05, 0.06, 0.09], dark: true },
};
const ENV_WX = {
  klar: { sunK: 1, hemiK: 1, grey: 0, cloud: 0, dim: 1, fogN: 1, fogF: 1, skyFog: 0, wet: 0, rain: 0 },
  bewoelkt: { sunK: 0.2, hemiK: 1.32, grey: 0.8, cloud: 0.9, dim: 0.95, fogN: 0.8, fogF: 0.8, skyFog: 0, wet: 0, rain: 0 },
  regen: { sunK: 0.1, hemiK: 1.08, grey: 0.92, cloud: 1, dim: 0.72, fogN: 0.12, fogF: 0.36, skyFog: 0.25, wet: 1, rain: 1 },
  nebel: { sunK: 0.25, hemiK: 1.25, grey: 1, cloud: 1, dim: 0.95, fogN: 0.01, fogF: 0.11, skyFog: 1, wet: 0.3, rain: 0 },
};
const ENV_LAMP = [[1, 0.93, 0.82, 6.2], [1, 0.66, 0.32, 6.2], [1, 0.82, 0.58, 2.6]];   // LED mast, sodium Peitschenmast, post-top: colour and strength

// ---------- shader patch for the world materials ----------
function envUniforms() {
  const U = ENV.U = {
    envOn: { value: 0 }, envWet: { value: 0 }, envLampEm: { value: 0 }, envSkyR: { value: new THREE.Vector3() }, envBas: { value: new THREE.Vector3(1, 1, 1) }, envWinOn: { value: new THREE.Vector3() },
    envL: { value: [] }, envLC: { value: [] }, envS: { value: [] }, envSD: { value: [] },
  };
  for (let i = 0; i < ENV.NL; i++) { U.envL.value.push(new THREE.Vector4()); U.envLC.value.push(new THREE.Vector3()); }
  for (let i = 0; i < ENV.NS; i++) { U.envS.value.push(new THREE.Vector4()); U.envSD.value.push(new THREE.Vector2(1, 0)); }
}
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
    '}'].join('\n'),
  head: () => [
    'uniform float envOn; uniform float envWet; uniform float envMatWet; uniform float envGlow; uniform float envLampEm; uniform float envRetro;',
    'uniform vec4 envL[' + ENV.NL + ']; uniform vec3 envLC[' + ENV.NL + ']; uniform vec4 envS[' + ENV.NS + ']; uniform vec2 envSD[' + ENV.NS + '];',
    'uniform vec3 envSkyR; uniform vec3 envBas; uniform vec3 envWinOn;',
    'varying vec3 vEnvW; varying vec3 vEnvN;',
    '#ifdef ENV_WIN',
    'uniform sampler2D envWinMap; uniform float envWinK; varying float vEnvSeed;',
    '#endif',
    'float envH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float envNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(envH(i), envH(i + vec2(1.0, 0.0)), f.x), mix(envH(i + vec2(0.0, 1.0)), envH(i + vec2(1.0, 1.0)), f.x), f.y); }',
    // Dipped beam: wide and flat, a sharp cut-off just below the horizontal that rises on the kerb side
    'float envSpot(vec3 P, vec4 S, vec2 f, out vec3 l, out float r2) {',
    '  vec3 d = P - S.xyz; r2 = dot(d, d); l = -d * inversesqrt(r2 + 0.0001);',
    '  float fw = dot(d.xz, f); if (fw < 0.4) return 0.0;',
    '  float lat = dot(d.xz, vec2(-f.y, f.x)) / fw, el = d.y / fw;',
    '  float cut = -0.008 + 0.045 * smoothstep(0.02, 0.3, lat);',
    '  float cone = smoothstep(0.85, 0.25, abs(lat - 0.04)) * smoothstep(cut + 0.02, cut - 0.005, el);',
    '  float hot = 0.1 + 0.9 * smoothstep(-0.12, -0.02, el) * exp(-lat * lat * 5.0);',
    '  return S.w * cone * hot;',
    '}',
    'void main() {'].join('\n'),
  wet: [
    '#include <color_fragment>',
    'float envPud = 0.0;',
    'if (envWet > 0.0) {',
    '  if (envMatWet > 0.9) envPud = smoothstep(0.5, 0.68, envNoise(vEnvW.xz * 0.19) * 0.65 + envNoise(vEnvW.xz * 0.83) * 0.35);',
    '  diffuseColor.rgb *= 1.0 - envWet * envMatWet * (0.5 + 0.2 * envPud);',
    '}'].join('\n'),
  lit: () => [
    'if (envOn > 0.5) {',
    '  vec3 eN = normalize(vEnvN), eV = normalize(cameraPosition - vEnvW); if (dot(eN, eV) < 0.0) eN = -eN;',
    '  float eFlat = step(0.9, eN.y) * step(0.9, envMatWet) * envWet, eSh = mix(70.0, 420.0, envPud);',
    '  vec3 eD = vec3(0.0), eSp = vec3(0.0);',
    '  for (int i = 0; i < ' + ENV.NL + '; i++) {',
    '    vec4 L = envL[i]; if (L.w <= 0.0) break;',
    '    vec3 d = L.xyz - vEnvW; float r2 = dot(d, d), r = sqrt(r2); vec3 l = d / r;',
    '    eD += envLC[i] * (L.w / (1.0 + r2 * 0.06) * smoothstep(30.0, 9.0, r) * smoothstep(0.02, 0.45, l.y) * (0.25 + 0.75 * max(dot(eN, l), 0.0)));',
    '    if (eFlat > 0.0) eSp += envLC[i] * (L.w * 0.55 * pow(max(dot(eN, normalize(l + eV)), 0.0), eSh) / (1.0 + r2 * 0.003));',
    '  }',
    '  for (int i = 0; i < ' + ENV.NS + '; i++) {',
    '    vec4 S = envS[i]; if (S.w <= 0.0) continue;',
    '    vec3 l; float r2; float e = envSpot(vEnvW, S, envSD[i], l, r2); if (e <= 0.0) continue;',
    '    float q = e * (0.035 + max(dot(eN, l), 0.0)) / (r2 + 1.0); eD += vec3(1.0, 0.94, 0.84) * (q / (1.0 + 0.6 * q));',
    '    if (eFlat > 0.0) eSp += vec3(1.0, 0.95, 0.86) * (e * 0.0009 * pow(max(dot(eN, normalize(l + eV)), 0.0), eSh));',
    '  }',
    '  if (eFlat > 0.0) { float fr = 0.02 + 0.98 * pow(1.0 - max(dot(eN, eV), 0.0), 5.0); eSp = eSp * (0.4 + 0.6 * envPud) + envSkyR * fr * (0.22 + 0.78 * envPud); }',
    '  outgoingLight += diffuseColor.rgb * eD + eSp * eFlat;',
    '#ifdef USE_COLOR',
    '  if (envGlow > 0.0) outgoingLight += vec3(1.0, 0.9, 0.72) * (envLampEm * smoothstep(0.42, 0.55, dot(vColor, vec3(0.3, 0.6, 0.1))));',
    '#endif',
    '#ifdef ENV_WIN',
    '  { vec3 wg = texture2D(envWinMap, vUv).rgb; wg *= wg;',
    '    if (envWinK < 0.5) { vec2 bay = floor(vUv * 2.0); float ew1 = envH(bay + vEnvSeed * 91.7), ew2 = envH(bay * 1.7 + vEnvSeed * 33.3);',
    '      vec3 tint = ew2 < 0.16 ? vec3(0.5, 0.66, 1.0) * 0.6 : mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.9, 0.74), ew2);',
    '      outgoingLight += wg * tint * (step(ew1, envWinOn.x) * (0.45 + ew2 * 0.9)); }',
    '    else if (envWinK < 1.5) outgoingLight += wg * (step(envH(vec2(floor(vUv.x), vEnvSeed * 57.0)), envWinOn.y) * 0.3) * vec3(1.0, 0.93, 0.8);',
    '    else outgoingLight += diffuseColor.rgb * (envWinOn.z * 0.75); }',
    '#endif',
    '}'].join('\n'),
  // Unlit materials (traffic signs, far trees): follow the ambient light; signs reflect the headlights back
  basic: () => [
    'if (envOn > 0.5) {',
    '  vec3 eD = envBas;',
    '  for (int i = 0; i < ' + ENV.NL + '; i++) { vec4 L = envL[i]; if (L.w <= 0.0) break; vec3 d = L.xyz - vEnvW; float r2 = dot(d, d);',
    '    eD += envLC[i] * (L.w * 0.5 / (1.0 + r2 * 0.06) * smoothstep(30.0, 9.0, sqrt(r2))); }',
    '  for (int i = 0; i < ' + ENV.NS + '; i++) { vec4 S = envS[i]; if (S.w <= 0.0) continue; vec3 l; float r2; float e = envSpot(vEnvW + vec3(0.0, -1.2 * envRetro, 0.0), S, envSD[i], l, r2); if (e <= 0.0) continue;',
    '    float q = e / (r2 + 1.0) * (0.4 + 2.2 * envRetro); eD += vec3(1.0, 0.95, 0.86) * (q / (1.0 + 0.5 * q)); }',
    '  outgoingLight *= eD;',
    '}'].join('\n'),
};
function envPatch(m, kind) {
  if (m.userData.envP) return; m.userData.envP = kind;
  const old = m.onBeforeCompile, key0 = m.customProgramCacheKey ? m.customProgramCacheKey() : '', win = kind === 'lit' && m.userData.envWin && m.map ? 1 : 0;
  const mu = { envMatWet: { value: m.userData.envWet == null ? 0.2 : m.userData.envWet }, envGlow: { value: m.userData.envGlow || 0 }, envRetro: { value: m.userData.envRetro || 0 } };
  if (win) { mu.envWinMap = { value: m.userData.envWinMap }; mu.envWinK = { value: { win: 0, shop: 1, sign: 2 }[m.userData.envWin] }; }
  m.onBeforeCompile = (sh, r) => {
    if (old) old(sh, r);
    Object.assign(sh.uniforms, ENV.U, mu);
    const def = (kind === 'lit' ? '#define ENV_NORMAL\n' : '') + (win ? '#define ENV_WIN\n' : '');
    sh.vertexShader = def + 'varying vec3 vEnvW; varying vec3 vEnvN;\n' + (win ? 'attribute float envSeed; varying float vEnvSeed;\n' : '') + sh.vertexShader.replace('#include <fog_vertex>', ENV_GLSL.vert);
    let f = def + sh.fragmentShader.replace('void main() {', ENV_GLSL.head());
    if (kind === 'lit') f = f.replace('#include <color_fragment>', ENV_GLSL.wet);
    f = f.replace(/vec3 outgoingLight = [^;]+;/, (s) => s + '\n' + (kind === 'lit' ? ENV_GLSL.lit() : ENV_GLSL.basic()));
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'env:' + kind + win + ':' + key0;
  m.needsUpdate = true; ENV.patched++;
}
// Find the world materials. Road surfaces are recognised by their colour (world.js) and get wet properly.
function envPatchScene() {
  const lin = (h) => new THREE.Color(h).convertSRGBToLinear(), near = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.004;
  const road = [0x4a4d53, 0x595c62, 0x42454a, 0x686b71, 0xa5503f, 0xf0f0ee, 0x6b6259].map(lin), walk = [0xb4b0a8, 0xd4d0c7, 0xa9a59c].map(lin);
  scene.traverse((o) => {
    if (!o.material || o.userData.envSkip) return;
    for (let q = o; q; q = q.parent) if (q === carGroup || q === SIM.sky) return;
    for (const m of [].concat(o.material)) {
      if (m.userData.envP) continue;
      if (m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial) {
        if (m.userData.envWet == null && m.color && !o.isInstancedMesh && !m.vertexColors) { if (road.some((c) => near(c, m.color))) m.userData.envWet = 1; else if (walk.some((c) => near(c, m.color))) m.userData.envWet = 0.75; }
        envPatch(m, 'lit');
      } else if (m.isMeshBasicMaterial && m.map && m.alphaTest > 0) { m.userData.envRetro = m.alphaTest === 0.5 ? 1 : 0; envPatch(m, 'basic'); }
    }
  });
}

// ---------- sky for everything but the default day ----------
function envSkyMaterial() {
  const v3 = () => ({ value: new THREE.Vector3() });
  return new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uZen: v3(), uHor: v3(), uSun: v3(), uGlow: v3(), uDisk: { value: 0 }, uStars: { value: 0 }, uMoon: { value: 0 }, uCloud: { value: 0 }, uCloudC: v3(), uFogC: v3(), uFogK: { value: 0 }, uT: { value: 0 }, uLin: { value: 0 } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'varying vec3 d; uniform vec3 uZen, uHor, uSun, uGlow, uCloudC, uFogC; uniform float uDisk, uStars, uMoon, uCloud, uFogK, uT, uLin;',
      'float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }',
      'float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }',
      'float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }',
      'void main() {',
      '  vec3 n = normalize(d); float h = clamp(n.y, 0.0, 1.0), s = max(dot(n, uSun), 0.0);',
      '  vec3 c = mix(uHor, uZen, pow(smoothstep(0.0, 0.62, h), 0.75));',
      '  c += uGlow * ((pow(s, 6.0) * 0.45 + pow(s, 2.0) * 0.12) * (1.0 - h * 0.75) + pow(s, 60.0) * 0.25);',
      '  c += vec3(1.0, 0.9, 0.72) * pow(s, 900.0) * uDisk;',
      '  if (uStars > 0.0) { vec3 q = n * 190.0, id = floor(q); float r = h3(id); c += vec3(0.9, 0.93, 1.0) * (step(0.9962, r) * smoothstep(0.42, 0.05, length(fract(q) - 0.5)) * (0.35 + 0.65 * fract(r * 4321.7)) * smoothstep(0.02, 0.3, n.y) * uStars); }',
      '  if (uMoon > 0.0) { float m = dot(n, uSun); c += (vec3(0.95, 0.96, 1.0) * smoothstep(0.99955, 0.9997, m) * (0.82 + 0.18 * n2(n.xy * 260.0)) + vec3(0.2, 0.26, 0.4) * pow(max(m, 0.0), 220.0) * 0.6) * uMoon; }',
      '  if (uCloud > 0.0) { vec2 p = n.xz / (max(n.y, 0.0) + 0.14) * 1.3 + uT * 0.004; float f = fbm(p), k = smoothstep(1.0 - uCloud * 1.25, 1.05 - uCloud * 0.55, f + 0.25);',
      '    c = mix(c, uCloudC * (0.78 + 0.42 * fbm(p * 2.3 + 3.0)), k * (0.55 + 0.45 * uCloud)); }',
      '  c = mix(c, uFogC, max(uFogK, smoothstep(0.1, 0.0, n.y) * 0.85));',
      '  if (uLin > 0.5) c = pow(max(c, 0.0), vec3(2.2));',
      '  gl_FragColor = vec4(c, 1.0); }'].join('\n') });
}

// ---------- reflections: an environment map made from the sky (image-based lighting) ----------
// Standard/Physical materials (cockpit, cars, roads) reflect it. It gives them reflections only: their
// ambient light still comes from the hemisphere light, so nothing gets brighter or darker overall.
// (Before, the env map also added its light as ambient: dark, baked cockpit textures went wrong.)
if (typeof THREE !== 'undefined' && THREE.ShaderChunk.lights_fragment_maps.indexOf('ENV_NO_IBL_DIFFUSE') < 0)
  THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getLightProbeIndirectIrradiance( geometry, maxMipLevel );', '/* ENV_NO_IBL_DIFFUSE */');
// HDR sky photo as a material for the reflection scene (js/models_tex.js: raw RGBE, top row first)
function envHdrMat(k) {
  ENV.hdr = ENV.hdr || {}; if (k in ENV.hdr) return ENV.hdr[k];
  if (!MODELS_HDR[k]) return (ENV.hdr[k] = null);
  const H = MODELS_HDR[k], w = H.meta.w, h = H.meta.h, s = atob(H.rgbe), f = new Float32Array(w * h * 4);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = (r * w + c) * 4, o = ((h - 1 - r) * w + c) * 4, e = s.charCodeAt(i + 3), q = e ? Math.pow(2, e - 136) : 0;
    f[o] = s.charCodeAt(i) * q; f[o + 1] = s.charCodeAt(i + 1) * q; f[o + 2] = s.charCodeAt(i + 2) * q; f[o + 3] = 1;
  }
  const t = new THREE.DataTexture(f, w, h, THREE.RGBAFormat, THREE.FloatType), lin = renderer.extensions.get('OES_texture_float_linear');
  t.magFilter = t.minFilter = lin ? THREE.LinearFilter : THREE.NearestFilter; t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.needsUpdate = true;
  return (ENV.hdr[k] = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { map: { value: t }, uRot: { value: 0 }, uK: { value: 1 } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D map; uniform float uRot, uK; varying vec3 d;\nvoid main(){ vec3 n = normalize(d); vec2 uv = vec2(fract((atan(n.z, n.x) - uRot) / 6.2831853 + 0.5), asin(clamp(n.y, -1.0, 1.0)) / 3.1415927 + 0.5);\n gl_FragColor = linearToOutputTexel(vec4(texture2D(map, uv).rgb * uK, 1.0)); }' }));
}
function envReflect() {
  if (!ENV.pm) {
    ENV.pm = new THREE.PMREMGenerator(renderer); const s = ENV.eScene = new THREE.Scene(), R = 50;
    // Sky as in the view, in linear light. The PMREM target is RGBE-encoded: a ShaderMaterial must encode
    // its output itself (linearToOutputTexel), or the alpha of 1.0 reads as a huge exponent and the whole map
    // turns to NaN: that is what made the cockpit black in the first attempt.
    const fs = (src) => src.replace(/gl_FragColor = vec4\(c, 1\.0\);\s*}$/, 'gl_FragColor = linearToOutputTexel(vec4(pow(max(c, 0.0), vec3(2.2)), 1.0)); }');
    const def = ENV.base.sky; ENV.eSkyDef = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, vertexShader: def.vertexShader, fragmentShader: fs(def.fragmentShader) });
    const su = Object.assign({}, ENV.skyMat.uniforms, { uLin: { value: 0 } }); ENV.eSkyN = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: su, vertexShader: ENV.skyMat.vertexShader, fragmentShader: fs(ENV.skyMat.fragmentShader) });
    ENV.eSky = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24), ENV.eSkyDef); s.add(ENV.eSky);
    // Ground below, and a low band of buildings and trees around the horizon (darker than the sky, with some rows of lit and dark windows)
    const bc = document.createElement('canvas'); bc.width = 512; bc.height = 64; const g = bc.getContext('2d'), r = mulberry32(31);
    for (let x = 0; x < 512;) { const w = 14 + r() * 40, h = 20 + r() * 44, v = 150 + r() * 90; g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(x, 64 - h, w, h); for (let y = 64 - h + 4; y < 60; y += 7) for (let xx = x + 3; xx < x + w - 4; xx += 6) { g.fillStyle = 'rgba(40,50,60,0.5)'; g.fillRect(xx, y, 3, 4); } x += w; }
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(90,120,80,0.6)'; g.beginPath(); g.arc(r() * 512, 50 + r() * 14, 6 + r() * 12, 0, 7); g.fill(); }
    const bt = new THREE.CanvasTexture(bc); bt.wrapS = THREE.RepeatWrapping; bt.repeat.set(3, 1);
    ENV.eBand = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.9, R * 0.9, 9.5, 64, 1, true).translate(0, 3.5, 0), new THREE.MeshBasicMaterial({ map: bt, side: THREE.BackSide, alphaTest: 0.5 /* no blending: it would corrupt the RGBE alpha */ })); s.add(ENV.eBand);
    ENV.eGround = new THREE.Mesh(new THREE.CircleGeometry(R * 0.95, 48).rotateX(-Math.PI / 2).translate(0, -1.25, 0), new THREE.MeshBasicMaterial()); s.add(ENV.eGround);
  }
  const cur = ENV.cur, def = !cur || cur.def, f = scene.fog.color, lin = (v) => (def ? v : Math.pow(v, 2.2));
  // Fog colour is linear for the default day and a screen colour otherwise (see envApply)
  const fr = lin(f.r), fg = lin(f.g), fb = lin(f.b), k = SIM.env && SIM.env.dark ? 0.6 : 1;
  ENV.eSky.material = def ? ENV.eSkyDef : ENV.eSkyN;
  ENV.eGround.material.color.setRGB(fr * 0.12 * k + 0.008, fg * 0.12 * k + 0.008, fb * 0.11 * k + 0.008);
  ENV.eBand.material.color.setRGB(fr * 0.42 * k, fg * 0.44 * k, fb * 0.44 * k);
  // A photographed sky (HDRI) where one fits the time and weather: real streets, trees and clouds in the reflections
  const T = cur ? SIM.opt.time : 'tag', Wn = cur ? SIM.opt.weather : 'klar';
  const hk = T === 'tag' ? (Wn === 'klar' ? 'day' : 'cloud') : T === 'abend' ? (Wn === 'klar' || Wn === 'bewoelkt' ? 'dusk' : 'cloud') : null, hm = hk && envHdrMat(hk);
  ENV.eBand.visible = ENV.eGround.visible = !hm;
  if (hm) {
    const H = MODELS_HDR[hk].meta, U = hm.uniforms, so = SIM.sunOff || new THREE.Vector3(-100, 124, 70);
    // turn the photo so its sun stands where the scene's sun is; scale it to the brightness of the sky in the view
    U.uRot.value = Math.atan2(so.z, so.x) - (H.sunU - 0.5) * 2 * Math.PI;
    U.uK.value = (0.2126 * fr + 0.7152 * fg + 0.0722 * fb) * (T === 'abend' ? 0.9 : 1) * (Wn === 'nebel' ? 0.6 : Wn === 'regen' ? 0.75 : 1) / H.meanUp;
    ENV.eSky.material = hm;
  }
  const rt = ENV.pm.fromScene(ENV.eScene, 0, 0.1, 100); if (ENV.envRT) ENV.envRT.dispose(); ENV.envRT = rt; scene.environment = rt.texture;
}

// ---------- PBR surfaces: road and pavement get photo-scanned albedo and normal maps ----------
// (js/models_tex.js, CC0 from Poly Haven). The Lambert materials world.js builds are swapped for
// MeshStandardMaterial with the same colour once the images are decoded; their macro shading and
// night/rain patches carry over. Without js/models_tex.js nothing changes.
const ENV_TEX = { img: {}, ready: null, surf: [] };
ENV_TEX.ready = Promise.all(Object.keys(MODELS_TEX).map((k) => new Promise((ok) => { const im = new Image(); im.onload = im.onerror = () => ok(); im.src = MODELS_TEX[k]; ENV_TEX.img[k] = im; })));
function envSurfaces() {
  if (!ENV_TEX.ready) return;
  ENV_TEX.ready.then(() => {
    const tex = (k, srgb, tile) => { const t = new THREE.Texture(ENV_TEX.img[k]); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy()); const r = 1 / (0.22 * tile); t.repeat.set(r, r); if (srgb) t.encoding = THREE.sRGBEncoding; t.needsUpdate = true; return t; };
    if (!ENV_TEX.img.asph_d || !ENV_TEX.img.asph_d.width) return;
    // one texture tile: 2.1 m of asphalt, 1.8 m of pavers (their real sizes)
    // Rain keeps its own wet look (darker, lamp and sky reflections in the shader patch above); a roughness map
    // and stronger env reflections were tried for it and washed the road out, so the surfaces stay matt here.
    const set = { 0.16: { d: tex('asph_d', 1, 2.1), n: tex('asph_n', 0, 2.1), ns: 0.9 }, 0.1: { d: tex('pave_d', 1, 1.8), n: tex('pave_n', 0, 1.8), ns: 1 } };
    const swap = new Map();
    scene.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return; const m = o.material;
      if (!m.isMeshLambertMaterial || !m.map || !set[m.map.macro] || m.userData.envP) return;
      let n = swap.get(m);
      if (!n) {
        const S = set[m.map.macro];
        // Physical only for 'reflectivity': at the default the low sun glared off dry asphalt and washed the road out
        n = new THREE.MeshPhysicalMaterial({ color: m.color, map: S.d, normalMap: S.n, roughness: 1, metalness: 0, reflectivity: 0.2, normalScale: new THREE.Vector2(S.ns, S.ns), envMapIntensity: 0.12, side: m.side,
          polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits });
        n.onBeforeCompile = m.onBeforeCompile; if (m.customProgramCacheKey) n.customProgramCacheKey = m.customProgramCacheKey;
        n.userData = Object.assign({}, m.userData); n.map.macro = m.map.macro; swap.set(m, n); ENV_TEX.surf.push(n);
      }
      o.material = n;
    });
    if (ENV.on) { envPatchScene(); envApply(); }
  });
}

// ---------- house walls, roofs, kerbs, bark, cobble bands: photo detail and relief (same CC0 set) ----------
// Walls: the window tiles of scenery.js (2 x 2 bays of 3 m) get plaster or brick in the wall area, a normal
// map with the plaster/brick relief plus window reveals, frames and sills, and glossy glass that reflects
// the street. The window layout below must match windowTile() in scenery.js.
const ENV_BAY = { x: 78, y: 56, w: 100, h: 128 };
function envDetail() {
  if (!ENV_TEX.ready) return;
  ENV_TEX.ready.then(() => {
    const I = ENV_TEX.img; if (!I.plas_n || !I.plas_n.width) return;
    const an = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    const canvasTex = (c) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = an; return t; };
    const imgTex = (k, srgb) => { const t = new THREE.Texture(I[k]); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = an; if (srgb) t.encoding = THREE.sRGBEncoding; t.needsUpdate = true; return t; };
    const tile = (g, im, S, step) => { for (let y = 0; y < S; y += step) for (let x = 0; x < S; x += step) g.drawImage(im, x, y, step, step); };
    // wall area of a 512 tile: everything but window frames and sills
    const wallClip = (g, k) => { g.beginPath(); g.rect(0, 0, 512 * k, 512 * k); const B = ENV_BAY;
      for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) { const x = tx * 256 + B.x, y = ty * 256 + B.y; g.rect((x - 12) * k, (y - 8) * k, (B.w + 24) * k, (B.h + 23) * k); }
      g.clip('evenodd'); };
    const facade = (src, style) => {
      const brick = style === 'brick', g = src.image.getContext('2d');
      // albedo: plaster mottling multiplied into the painted wall, or photographed bricks
      g.save(); wallClip(g, 1);
      if (brick) { g.globalAlpha = 1; tile(g, I.brick_d, 512, 256); }
      else { g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.55; tile(g, I.plas_d, 512, 256); }   // one plaster tile per 3 m bay: no visible grid
      g.restore(); src.needsUpdate = true;
      // normal map (1024): relief in the wall, then the window: frame standing out, reveal going in, a sill
      const nc = document.createElement('canvas'); nc.width = nc.height = 1024; const n = nc.getContext('2d');
      n.fillStyle = 'rgb(128,128,255)'; n.fillRect(0, 0, 1024, 1024);
      n.save(); wallClip(n, 2); tile(n, brick ? I.brick_n : I.plas_n, 1024, brick ? 512 : 256); n.restore();
      const rc = document.createElement('canvas'); rc.width = rc.height = 512; const r = rc.getContext('2d');
      r.fillStyle = '#fff'; r.fillRect(0, 0, 512, 512);
      const B = ENV_BAY, N = (nx, ny) => 'rgb(' + Math.round(128 + nx * 127) + ',' + Math.round(128 + ny * 127) + ',' + Math.round(128 + Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) * 127) + ')';
      for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
        const x = (tx * 256 + B.x) * 2, y = (ty * 256 + B.y) * 2, w = B.w * 2, h = B.h * 2, f = 16, e = 7;
        n.fillStyle = 'rgb(128,128,255)'; n.fillRect(x - f, y - f, w + 2 * f, h + 2 * f);
        // frame: outer edges bevelled outwards
        n.fillStyle = N(0, 0.7); n.fillRect(x - f, y - f, w + 2 * f, e); n.fillStyle = N(0, -0.7); n.fillRect(x - f, y + h + f - e, w + 2 * f, e);
        n.fillStyle = N(-0.7, 0); n.fillRect(x - f, y - f, e, h + 2 * f); n.fillStyle = N(0.7, 0); n.fillRect(x + w + f - e, y - f, e, h + 2 * f);
        // reveal: the glass sits back, its edges face into the opening
        n.fillStyle = N(0, -0.8); n.fillRect(x, y, w, 12); n.fillStyle = N(0.8, 0); n.fillRect(x, y, 12, h); n.fillStyle = N(-0.8, 0); n.fillRect(x + w - 12, y, 12, h); n.fillStyle = N(0, 0.8); n.fillRect(x, y + h - 8, w, 8);
        // sill: top face up, front edge down
        n.fillStyle = N(0, 0.85); n.fillRect(x - 24, y + h + 12, w + 48, 10); n.fillStyle = N(0, -0.6); n.fillRect(x - 24, y + h + 26, w + 48, 6);
        // glass: smooth (roughness map: green channel)
        r.fillStyle = 'rgb(46,46,46)'; r.fillRect(x / 2 + 3, y / 2 + 3, w / 2 - 6, h / 2 - 6);
      }
      const nt = canvasTex(nc), rt = canvasTex(rc); nt.repeat.copy(src.repeat); rt.repeat.copy(src.repeat); return { nt, rt };
    };
    const made = new Map(), swap = (o, mk) => { const m = o.material; let n = made.get(m); if (!n) { n = mk(m); if (!n) return; n.userData = Object.assign({}, m.userData); made.set(m, n); } o.material = n; };
    const phys = (m, o) => new THREE.MeshPhysicalMaterial(Object.assign({ color: m.color, vertexColors: m.vertexColors, map: m.map, side: m.side, roughness: 1, metalness: 0, reflectivity: 0.2, envMapIntensity: 0.15 }, o));
    let roofT = null, barkT = null, granT = null; const lin = (h) => new THREE.Color(h).convertSRGBToLinear(), near = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.004;
    const kerbC = [0xd4d0c7, 0xa9a59c].map(lin);
    scene.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material) || o.material.userData.envP) return; const m = o.material, fx = m.map && m.map.fx;
      if (m.isMeshLambertMaterial && (fx === 'plain' || fx === 'shutter' || fx === 'brick')) swap(o, () => {
        const F = facade(m.map, fx), n = phys(m, { normalMap: F.nt, roughnessMap: F.rt, envMapIntensity: 0.22 });
        if (fx !== 'brick') n.color = m.color.clone().multiplyScalar(1.06);   // the plaster pass darkens the paint a little
        return n; });
      else if (m.isMeshLambertMaterial && fx === 'roof') swap(o, () => {
        if (!roofT) { roofT = { d: imgTex('roof_d', true), n: imgTex('roof_n') }; }
        return phys(m, { map: roofT.d, normalMap: roofT.n, color: m.color.clone().multiplyScalar(1.12) }); });
      else if (m.isMeshLambertMaterial && fx === 'bark') swap(o, () => {
        if (!barkT) { barkT = { d: imgTex('bark_d', true), n: imgTex('bark_n') }; barkT.d.repeat.set(1, 2); }
        return phys(m, { map: barkT.d, normalMap: barkT.n, color: m.color.clone().multiplyScalar(1.6) }); });
      else if (m.isMeshLambertMaterial && !m.map && !m.vertexColors && kerbC.some((c) => near(c, m.color)) && !o.isInstancedMesh) swap(o, () => {
        // kerbstones: granite, 0.22 UV units per metre (world.js), one tile per 1.2 m; colour lifted to keep the old brightness
        if (!granT) { granT = { d: imgTex('gran_d', true), n: imgTex('gran_n') }; const r = 1 / (0.22 * 1.2); granT.d.repeat.set(r, r); }
        return phys(m, { map: granT.d, normalMap: granT.n, color: m.color.clone().multiplyScalar(1.65), polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits }); });
    });
    // 30-zone cobble bands: photographed setts in the decal atlas (cell DECAL.cobble), soft at both ends
    const dt = SCENERY.decalTex, cell = DECAL.cobble;
    if (dt && cell && I.cob_d && I.cob_d.width) {
      const g = dt.image.getContext('2d'), [cx, cy, cw, ch] = cell; g.save(); g.clearRect(cx, cy, cw, ch);
      for (let x = 0; x < cw; x += ch) g.drawImage(I.cob_d, cx + x, cy, ch, ch);
      g.globalCompositeOperation = 'destination-in'; const gr = g.createLinearGradient(cx, 0, cx + cw, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.04, 'rgba(0,0,0,0.95)'); gr.addColorStop(0.96, 'rgba(0,0,0,0.95)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(cx, cy, cw, ch); g.restore(); dt.needsUpdate = true;
    }
    // Cockpit: leather grain on the wheel, a fine soft-touch grain on dashboard and door plastics. Their baked
    // maps share one UV atlas, so the grain samples the normal map at its own, finer scale (K = repeats per UV unit).
    const leat = imgTex('leat_n'), GR = { WheelLeather: [12, 0.7], SoftTopW: [14, 0.45], SoftTop: [70, 0.35], Trim: [80, 0.3], SeatSide: [45, 0.5] };
    if (I.leat_n && I.leat_n.width) carGroup.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) {
      const q = GR[m.name]; if (!q || !m.isMeshStandardMaterial || m.userData.grain) continue; m.userData.grain = 1;
      m.normalMap = leat; m.normalScale.set(q[1], q[1]); const old = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => { if (old) old(sh, r); sh.fragmentShader = sh.fragmentShader.replace('texture2D( normalMap, vUv )', 'texture2D( normalMap, vUv * ' + q[0].toFixed(1) + ' )'); };
      m.customProgramCacheKey = () => 'grain' + q[0]; m.needsUpdate = true; } });
    if (ENV.on) { envPatchScene(); envApply(); }
  });
}

// ---------- glows: one instanced billboard mesh for lamp heads and vehicle lamps ----------
function envGlowBuild() {
  const max = ENV.lamps.length + 320, g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = ENV.gA = { pos: new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3), col: new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3), size: new THREE.InstancedBufferAttribute(new Float32Array(max), 1) };
  for (const k in A) A[k].setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iPos', A.pos); g.setAttribute('iCol', A.col); g.setAttribute('iSize', A.size);
  ENV.lamps.forEach((l, j) => { const i = j + 320, c = ENV_LAMP[l.kind]; A.pos.setXYZ(i, l.x, l.y - 0.08, l.z); A.col.setXYZ(i, c[0], c[1], c[2]); A.size.setX(i, l.kind === 2 ? 0.55 : 0.6); });
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uI: { value: 1 }, uHalo: { value: 0.2 }, uFog: { value: new THREE.Vector2(100, 1000) } },
    vertexShader: 'attribute vec3 iPos; attribute vec3 iCol; attribute float iSize; uniform vec2 uFog; varying vec2 vU; varying vec3 vC;\nvoid main(){ vec4 mv = viewMatrix * vec4(iPos, 1.0); float dist = -mv.z; float s = iSize * (1.0 + dist * 0.03); mv.xy += position.xy * s; vU = position.xy; vC = iCol * (1.0 - 0.92 * smoothstep(uFog.x, uFog.y, dist)); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uI; uniform float uHalo; varying vec2 vU; varying vec3 vC;\nvoid main(){ float r = length(vU); float a = exp(-r * r * 22.0) * 1.3 + exp(-r * 4.5) * uHalo * (1.0 - smoothstep(0.7, 1.0, r)); gl_FragColor = vec4(vC * a * uI, 1.0); }' });
  const mesh = ENV.glow = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.visible = false; mesh.userData.envSkip = true; scene.add(mesh);
  g.instanceCount = 0; ENV.gMax = max;
}

// ---------- rain streaks around the camera ----------
function envRainBuild() {
  const N = 9000, pos = new Float32Array(N * 6), end = new Float32Array(N * 2), spd = new Float32Array(N * 2), r = mulberry32(77);
  for (let i = 0; i < N; i++) { const x = r() * 30, y = r() * 20, z = r() * 30, s = 0.8 + r() * 0.45; pos.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1; spd[i * 2] = spd[i * 2 + 1] = s; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1)); g.setAttribute('aSpd', new THREE.BufferAttribute(spd, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false,
    uniforms: { uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uVel: { value: new THREE.Vector3() }, uCol: { value: new THREE.Vector3(0.8, 0.82, 0.85) }, uA: { value: 0.4 }, uHead: { value: new THREE.Vector4() }, uHD: { value: new THREE.Vector2(1, 0) } },
    vertexShader: [
      'uniform vec3 uCam, uVel; uniform float uT; uniform vec4 uHead; uniform vec2 uHD; attribute float aEnd, aSpd; varying float vA; varying float vL;',
      'void main() {',
      '  vec3 B = vec3(30.0, 20.0, 30.0), fall = vec3(0.9, -9.5 * aSpd, 0.4);',
      '  vec3 p = uCam + mod(position + fall * uT - uCam, B) - B * 0.5; p.y += 4.0;',
      '  vec3 rel = p - uCam; float dh = length(rel.xz);',
      '  vL = 0.0; if (uHead.w > 0.0) { vec3 d = p - uHead.xyz; float fw = dot(d.xz, uHD); if (fw > 0.5) { float lat = dot(d.xz, vec2(-uHD.y, uHD.x)) / fw; vL = smoothstep(0.6, 0.1, abs(lat)) * smoothstep(0.25, 0.0, d.y / fw) * 26.0 / (dot(d, d) * 0.05 + 6.0); } }',
      '  p += (fall - uVel) * (0.028 * aEnd);',
      '  vA = smoothstep(2.0, 3.2, dh) * (1.0 - smoothstep(10.0, 15.0, dh));',
      '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }'].join('\n'),
    fragmentShader: 'uniform vec3 uCol; uniform float uA; varying float vA; varying float vL;\nvoid main(){ gl_FragColor = vec4(uCol * (1.0 + vL), uA * vA * min(1.0, 0.6 + vL)); }' });
  const ls = ENV.rain = new THREE.LineSegments(g, m); ls.frustumCulled = false; ls.visible = false; ls.renderOrder = 6; ls.userData.envSkip = true; scene.add(ls);
}

// ---------- windscreen: drops and wipers, drawn on a sheet of "glass" in front of the driver ----------
function envScreenBuild() {
  const g = new THREE.BufferGeometry(), x0 = 2.4, y0 = 0.955, x1 = 1.63, y1 = 1.56, w = 0.82, len = Math.hypot(x1 - x0, y1 - y0);
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, -w, x0, y0, w, x1, y1, w, x1, y1, -w], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([-w, 0, w, 0, w, len, -w, len], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    uniforms: { uWt: { value: 0 }, uIdle: { value: 999 }, uRain: { value: 0 }, uAmb: { value: new THREE.Vector3(0.8, 0.8, 0.8) }, uT: { value: 0 } },
    vertexShader: 'varying vec2 g; void main(){ g = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'varying vec2 g; uniform float uWt, uIdle, uRain, uT; uniform vec3 uAmb;',
      'const float TH = 1.46, TC = 1.3;',
      'float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'vec2 h2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }',
      // Seconds since the blade last passed this angle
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
      // A drop shows the world upside down: bright below, dark above, a dark rim and a small highlight
      '    vec3 dc = uAmb * mix(1.4, 0.62, smoothstep(-0.7, 0.7, n.y)) * (1.0 - 0.4 * smoothstep(0.6, 1.0, dd)) + vec3(0.9) * smoothstep(0.35, 0.0, length(n - vec2(-0.3, 0.35))) * (0.25 + uAmb.g);',
      '    float da = smoothstep(1.0, 0.7, dd) * 0.55 * grow; col = mix(col, dc, da); al = max(al, da);',
      '  }',
      '  col = mix(col, vec3(0.012), blade); al = max(al, blade);',
      '  if (al < 0.004) discard; gl_FragColor = vec4(col, al); }'].join('\n') });
  const mesh = ENV.screen = new THREE.Mesh(g, m); mesh.layers.set(1); mesh.frustumCulled = false; mesh.renderOrder = 8; mesh.visible = false; mesh.userData.envSkip = true; carGroup.add(mesh);
}

// ---------- setup ----------
function envBindOptions() {
  const o = SIM.opt; if (!ENV_TIMES[o.time]) o.time = 'tag'; if (!ENV_WX[o.weather]) o.weather = 'klar';
  for (const [id, k] of [['oTime', 'time'], ['oWeather', 'weather']]) { const el = document.getElementById(id); if (!el) continue; el.value = o[k]; el.onchange = () => { o[k] = el.value; saveOpt(); envApply(); }; }
}
export function envInit() {
  SIM.env = SIM.wx = Object.assign(SIM.wx || {}, { time: 'tag', weather: 'klar', dark: false, wet: false, rain: false, fog: false });
  envUniforms();
  const hemi = scene.children.find((o) => o.isHemisphereLight), sun = SIM.sun, hill = SIM.sky.children[0];
  ENV.hemi = hemi; ENV.hill = hill;
  // The look of the default day, to go back to
  ENV.base = { sunC: sun.color.clone(), sunI: sun.intensity, hS: hemi.color.clone(), hG: hemi.groundColor.clone(), hI: hemi.intensity, fog: scene.fog.color.clone(), fogN: scene.fog.near, fogF: scene.fog.far, bg: scene.background.clone(),
    exp: renderer.toneMappingExposure, sky: SIM.sky.material, hill: hill ? hill.material.color.clone() : null, cloud: SIM.cloudMat ? SIM.cloudMat.color.clone() : null };
  ENV.clouds = scene.children.filter((o) => o.isMesh && o.material === SIM.cloudMat);
  ENV.lamps = (SCENERY.lamps && SCENERY.lamps.length) ? SCENERY.lamps : (W3.lamps || []).map((l) => ({ x: l.x + Math.cos(l.h) * 0.9, y: 7.4, z: l.z + Math.sin(l.h) * 0.9, kind: 0 }));
  ENV.skyMat = envSkyMaterial(); envGlowBuild(); envRainBuild(); envScreenBuild();
  // Inside the car the sky is mostly hidden by the roof and pillars: the cockpit reflects it only weakly
  carGroup.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial && m.userData.envK == null) { m.userData.envK = 1; m.envMapIntensity = /Glass|Piano|Lens/.test(m.name) ? 0.5 : 0.3; } });
  envSurfaces(); envDetail();
  ENV.ready = true; envBindOptions();
  // ?time=nacht&weather=regen in the address overrides the saved setting (for testing)
  const q = (k) => (location.search.match(new RegExp('[?&]' + k + '=(\\w+)')) || [])[1];
  if (ENV_TIMES[q('time')]) SIM.opt.time = q('time'); if (ENV_WX[q('weather')]) SIM.opt.weather = q('weather');
  envApply();
}
// Time of day and weather from the console or a test (debug: envSet('nacht', 'regen'))
export function envSet(time, weather) { if (ENV_TIMES[time]) SIM.opt.time = time; if (ENV_WX[weather]) SIM.opt.weather = weather; for (const [id, k] of [['oTime', 'time'], ['oWeather', 'weather']]) { const el = document.getElementById(id); if (el) el.value = SIM.opt[k]; } envApply(); }

function envApply() {
  if (!ENV.ready) return;
  const time = SIM.opt.time, wxn = SIM.opt.weather, T = ENV_TIMES[time], W = ENV_WX[wxn], B = ENV.base, U = ENV.U, sun = SIM.sun, hemi = ENV.hemi, def = time === 'tag' && wxn === 'klar';
  Object.assign(SIM.env, { time, weather: wxn, dark: T.dark, wet: W.wet >= 1, rain: W.rain > 0, fog: wxn === 'nebel' });
  ENV.cur = { T, W, def }; ENV.on = !def; ENV.lx = 1e9;
  for (const c of ENV.clouds) c.visible = W.cloud === 0;
  if (def) {
    // Exactly the scene init3D built
    sun.color.copy(B.sunC); sun.intensity = B.sunI; hemi.color.copy(B.hS); hemi.groundColor.copy(B.hG); hemi.intensity = B.hI;
    scene.fog.color.copy(B.fog); scene.fog.near = B.fogN; scene.fog.far = B.fogF; scene.background.copy(B.bg); renderer.toneMappingExposure = B.exp;
    SIM.sky.material = B.sky; if (ENV.hill) { ENV.hill.material.color.copy(B.hill); ENV.hill.visible = true; } if (SIM.cloudMat) SIM.cloudMat.color.copy(B.cloud);
    SIM.sunOff = new THREE.Vector3(-100, 124, 70);
    U.envOn.value = 0; U.envWet.value = 0; U.envLampEm.value = 0; U.envWinOn.value.set(0, 0, 0); U.envBas.value.set(1, 1, 1);
    for (const v of U.envL.value) v.w = 0; for (const v of U.envS.value) v.w = 0;
    ENV.glow.visible = false; ENV.rain.visible = false;
    envReflect();
    return;
  }
  if (!ENV.scanned || ENV.scanned !== scene.children.length) { envPatchScene(); ENV.scanned = scene.children.length; }
  const grey = (c, k) => { const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return [c[0] + (l * 0.98 - c[0]) * k, c[1] + (l - c[1]) * k, c[2] + (l * 1.04 - c[2]) * k]; };
  const col = new THREE.Color(), gc = (hex, k) => { col.setHex(hex); const g = grey([col.r, col.g, col.b], k); return col.setRGB(g[0], g[1], g[2]).clone(); };
  sun.color.copy(gc(T.sunC, W.grey * 0.7)); sun.intensity = T.sunI * W.sunK;
  hemi.color.copy(gc(T.hS, W.grey * 0.8)); hemi.groundColor.copy(gc(T.hG, W.grey * 0.5)); hemi.intensity = T.hI * W.hemiK * (T.dark && W.cloud ? 0.85 : 1);
  SIM.sunOff = new THREE.Vector3(T.sun[0], T.sun[1], T.sun[2]);
  // Fog and sky share one colour at the horizon (fog is mixed in after tone mapping, so these are screen colours)
  const day = T.dark ? 0 : 1, fg = grey(T.fog, W.grey).map((v) => v * (W.grey ? (day ? 0.98 : 1.15) * W.dim : 1));
  scene.fog.color.setRGB(fg[0], fg[1], fg[2]); scene.background.setRGB(fg[0], fg[1], fg[2]);
  scene.fog.near = Math.max(1, T.fogN * W.fogN); scene.fog.far = T.fogF * W.fogF * (W.skyFog >= 1 && T.dark ? 0.85 : 1);
  renderer.toneMappingExposure = T.exp;
  const S = ENV.skyMat.uniforms, zen = grey(T.zen, W.grey * 0.6), hor = grey(T.hor, W.grey * 0.6), sd = SIM.sunOff.clone().normalize(), clear = 1 - W.cloud;
  S.uZen.value.fromArray(zen); S.uHor.value.fromArray(W.cloud ? fg : hor); S.uSun.value.copy(sd); S.uGlow.value.fromArray(T.glow).multiplyScalar(0.25 + 0.75 * clear);
  S.uDisk.value = T.disk * clear; S.uStars.value = T.stars * clear; S.uMoon.value = T.moon * (clear + 0.12 * (1 - clear) * (W.skyFog >= 1 ? 0 : 1));
  S.uCloud.value = W.cloud; S.uCloudC.value.fromArray(fg).multiplyScalar(day ? 1.06 : 1.5); S.uFogC.value.fromArray(fg); S.uFogK.value = W.skyFog;
  SIM.sky.material = ENV.skyMat;
  if (ENV.hill) { ENV.hill.visible = W.skyFog < 1; ENV.hill.material.color.setRGB(fg[0] * 0.8, fg[1] * 0.82, fg[2] * 0.85).convertSRGBToLinear(); }
  if (SIM.cloudMat) SIM.cloudMat.color.setRGB(T.cloud[0], T.cloud[1], T.cloud[2]).convertSRGBToLinear();
  // Shader side
  const amb = 0.55 * W.hemiK + 0.45 * W.sunK;
  U.envOn.value = 1; U.envWet.value = W.wet; U.envLampEm.value = T.lamps * 2.6; U.envWinOn.value.fromArray(T.win);
  U.envBas.value.set(T.bas[0] * amb, T.bas[1] * amb, T.bas[2] * amb);
  U.envSkyR.value.set(Math.pow(fg[0], 2.2), Math.pow(fg[1], 2.2), Math.pow(fg[2], 2.2)).multiplyScalar(day ? 0.85 : 1.6);
  for (const v of U.envL.value) v.w = 0;
  ENV.glow.visible = T.lamps > 0 || W.rain > 0 || W.skyFog >= 1; ENV.glow.material.uniforms.uHalo.value = 0.2 + 0.25 * W.wet + 0.5 * W.skyFog; ENV.glow.material.uniforms.uFog.value.set(scene.fog.near + 20, scene.fog.far * (W.skyFog >= 1 ? 1.5 : 1.1));
  ENV.rain.visible = W.rain > 0; const rb = day ? 0.95 : (time === 'nacht' ? 0.16 : 0.4); ENV.rain.material.uniforms.uCol.value.set(rb, rb * 1.02, rb * 1.06); ENV.rain.material.uniforms.uA.value = day ? 0.5 : 0.45;
  ENV.screen.material.uniforms.uRain.value = W.rain; ENV.screen.material.uniforms.uAmb.value.set(fg[0], fg[1], fg[2]).multiplyScalar(day ? 1 : 1.5).addScalar(day ? 0 : 0.1);
  envReflect();
}

// The mirror images are drawn in linear light and encoded when shown: give them the fog and sky in linear too
export function envMirror(on) {
  if (!ENV.ready || !ENV.on) return;
  const f = scene.fog.color;
  if (on) { ENV.fogKeep = ENV.fogKeep || new THREE.Color(); ENV.fogKeep.copy(f); f.setRGB(Math.pow(f.r, 2.2), Math.pow(f.g, 2.2), Math.pow(f.b, 2.2)); } else f.copy(ENV.fogKeep);
  ENV.skyMat.uniforms.uLin.value = on ? 1 : 0; ENV.glow.material.uniforms.uI.value = on ? 0.5 : 1;
}
// ---------- every frame (from render) ----------
export function envFrame() {
  if (!ENV.ready) return;
  const now = performance.now(), dt = Math.min(0.1, (now - (ENV.last || now)) / 1000); ENV.last = now; ENV.frame++;
  const cur = ENV.cur, U = ENV.U, sm = ENV.screen.material.uniforms;
  // Wipers finish their sweep before they stop
  const T_C = 1.3, want = !!P.wiper;
  if (ENV.wRun) { const ph0 = (ENV.wt / T_C) % 1; ENV.wt += dt; if (!want && (ENV.wt / T_C) % 1 < ph0) { ENV.wt = Math.round(ENV.wt / T_C) * T_C; ENV.wRun = false; ENV.idle = 0; } }
  else { ENV.idle += dt; if (want) { ENV.wRun = true; } }
  if (!ENV.wRun && ENV.idle > 900) ENV.idle = 900;
  ENV.screen.visible = (cur && cur.W.rain > 0) || ENV.wRun;
  if (ENV.screen.visible) { sm.uWt.value = ENV.wt; sm.uIdle.value = ENV.wRun ? 0 : ENV.idle; sm.uT.value = now / 1000; }
  if (!ENV.on) return;
  const T = cur.T, W = cur.W, dark = T.dark, c = Math.cos(P.h), s = Math.sin(P.h), cx = carGroup.position.x, cz = carGroup.position.z;
  // The demonstration drive switches lights and wipers on by itself
  if (AP.on) { if (dark || W.rain || W.skyFog >= 1) P.lights = true; if (W.rain) P.wiper = true; }
  // Nearest street lamps light the road
  if (T.lamps > 0 && (ENV.frame % 20 === 0 || hyp(P.x - ENV.lx, P.z - ENV.lz) > 5)) {
    ENV.lx = P.x; ENV.lz = P.z; const fx = P.x + c * 25, fz = P.z + s * 25, L = ENV.lamps, near = [];
    for (let i = 0; i < L.length; i++) { const dx = L[i].x - fx, dz = L[i].z - fz, d2 = dx * dx + dz * dz; if (d2 < 32400) near.push([d2, i]); }
    near.sort((a, b) => a[0] - b[0]); const n = Math.min(ENV.NL, near.length), rmax = near.length > ENV.NL ? Math.sqrt(near[ENV.NL][0]) : 180;
    for (let i = 0; i < ENV.NL; i++) {
      const v = U.envL.value[i]; if (i >= n) { v.w = 0; continue; }
      const l = L[near[i][1]], k = ENV_LAMP[l.kind], fade = clamp((rmax - Math.sqrt(near[i][0])) / (rmax * 0.15), 0, 1);
      v.set(l.x, l.y, l.z, Math.max(0.001, k[3] * fade)); U.envLC.value[i].set(k[0], k[1], k[2]);
    }
  }
  // Headlight cones: the player's two lamps, then the nearest moving vehicles
  let ns = 0; const Sv = U.envS.value, SD = U.envSD.value, lit = dark || W.rain > 0 || W.skyFog >= 1, hk = dark ? 1 : 0.35;
  if (P.lights) for (const sd of [-1, 1]) { Sv[ns].set(cx + c * 3.5 - s * 0.62 * sd, 0.66, cz + s * 3.5 + c * 0.62 * sd, 3400 * hk); SD[ns++].set(c, s); }
  const rm = ENV.rain.material.uniforms; rm.uHead.value.set(cx + c * 3.5, 0.66, cz + s * 3.5, P.lights && dark ? 1 : 0); rm.uHD.value.set(c, s);
  // Glows on vehicle lamps (head and tail), and their cones on the road
  // Slots 0..319 are for vehicles, the street lamps follow
  const A = ENV.gA, n0 = ENV.lamps.length, cand = []; let gi = 0;
  if (lit) {
    const cam = ENV.camW || (ENV.camW = new THREE.Vector3()); carGroup.updateMatrixWorld(true); camera.getWorldPosition(cam);
    const one = (v) => {
      if (v.parked || v.type === 'ped' || v.ball || !(v.len > 1)) return; const dx = v.x - P.x, dz = v.z - P.z, d2 = dx * dx + dz * dz; if (d2 > 90000) return;
      const vc = Math.cos(v.h), vs = Math.sin(v.h), big = v.type === 'truck' || v.type === 'bus', bike = v.type === 'bike', hy = big ? 0.9 : bike ? 0.95 : 0.68, ty = big ? 1.05 : bike ? 0.8 : 0.9, hl = v.len / 2 + 0.06, hw = bike ? 0 : v.wid / 2 - 0.28;
      const tcx = (cam.x - v.x), tcz = (cam.z - v.z), dl = Math.hypot(tcx, tcz) || 1, face = (tcx * vc + tcz * vs) / dl;   // +1: we look at its front
      if (d2 < 19600 && face > -0.2 && !bike) cand.push([d2, v, vc, vs, hl, hy]);
      for (const sd of bike ? [0] : [-1, 1]) {
        if (gi + 2 > 320) return;
        if (face > 0.05) { const k = Math.pow(face, 0.6) * (bike ? 0.5 : 1) * hk; A.pos.setXYZ(gi, v.x + vc * hl - vs * hw * sd, hy, v.z + vs * hl + vc * hw * sd); A.col.setXYZ(gi, k, 0.95 * k, 0.82 * k); A.size.setX(gi++, dark ? 0.75 : 0.5); }
        else if (face < -0.05) { const k = Math.pow(-face, 0.6) * (v.brake ? 1.5 : 0.75) * (dark ? 1 : 0.6); A.pos.setXYZ(gi, v.x - vc * hl - vs * hw * sd, ty, v.z - vs * hl + vc * hw * sd); A.col.setXYZ(gi, k, 0.06 * k, 0.03 * k); A.size.setX(gi++, v.brake ? 0.6 : 0.42); }
      }
    };
    for (const v of TR.veh) one(v); for (const v of TR.ab) one(v);
    cand.sort((a, b) => a[0] - b[0]);
    for (const q of cand) { if (ns >= ENV.NS) break; const v = q[1]; Sv[ns].set(v.x + q[2] * q[4], q[5], v.z + q[3] * q[4], 4200 * hk); SD[ns++].set(q[2], q[3]); }
  }
  for (let i = ns; i < ENV.NS; i++) Sv[i].w = 0;
  if (ENV.glow.visible) {
    const g = ENV.glow.geometry, used = Math.max(gi, ENV.gPrev || 0); for (let i = gi; i < used; i++) A.size.setX(i, 0); ENV.gPrev = gi;
    g.instanceCount = T.lamps > 0 ? 320 + n0 : gi;
    if (!ENV.gInit) { ENV.gInit = true; for (const k in A) { A[k].updateRange.offset = 0; A[k].updateRange.count = -1; A[k].needsUpdate = true; } }
    else if (used > 0) for (const k in A) { A[k].updateRange.offset = 0; A[k].updateRange.count = used * A[k].itemSize; A[k].needsUpdate = true; }
  }
  if (ENV.rain.visible) { const cam = ENV.camW; if (cam) { rm.uCam.value.copy(cam); rm.uT.value = (now / 1000) % 600; rm.uVel.value.set(c * P.v, 0, s * P.v); } }
  ENV.skyMat.uniforms.uT.value = now / 1000;
}
