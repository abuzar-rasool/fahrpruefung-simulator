import { FACADE_CODE, toGlsl, toWgsl } from './facade-shader.js';

export const GLAZING = { none: 1, bay: 3, foot: 0.3 };

export function glazingCode(floors, storey) {
  return floors + Math.min(9.9, storey) / 10;
}

const CODE = `
vec3 shellWindows(vec2 at, vec2 span, float code) {
  float floors = floor(code);
  float storey = (code - floors) * 10.0;
  vec2 size = vec2(${GLAZING.bay.toFixed(1)}, max(storey, 1.0));
  vec2 cell = vec2(at.x, at.y - ${GLAZING.foot.toFixed(1)}) / size;
  vec2 part = fract(cell);
  vec2 wide = span / size;
  float pane = facadeBox(part.x, 0.29, 0.71, wide.x) * facadeBox(part.y, 0.27, 0.77, wide.y);
  float far = smoothstep(0.35, 0.9, max(wide.x, wide.y));
  float built = step(1.0, storey) * step(0.0, cell.y) * step(cell.y, floors);
  float chance = facadeHash(floor(cell) + floor(code * 37.0) + 0.5);
  return vec3(mix(pane, 0.21, far) * built, chance, far);
}
`;
const pieces = FACADE_CODE.split(/^(?=(?:float|vec[234]|mat4) \w+\()/m);
const parts = ['facadeBox', 'facadeHash'].map((name) => pieces.find((code) => code.startsWith('float ' + name + '(')));

export const GLASS = [0.15, 0.18, 0.21];
export const ROOM_LIGHT = [0.62, 0.32, 0.11];
export const THROUGH_FOG = 0.5;
export const shellWgsl = toWgsl(CODE + parts.join('\n')).trim();

const vec = (v) => 'vec3(' + v.map((x) => x.toFixed(2)).join(', ') + ')';

export function shellWindows(material, gpu = null) {
  if (gpu) {
    gpu.shell(material, gpu.uniforms);
    return;
  }
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + ':shell-windows';
  material.onBeforeCompile = (sh, renderer) => {
    before.call(material, sh, renderer);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', toGlsl(CODE + parts.join('\n')) + '\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec3 shellSide = normalize(vec3(-vEnvN.z, 0.0001, vEnvN.x));
        vec2 shellAt = vec2(dot(vEnvW, shellSide), vEnvW.y);
        vec3 shellPane = shellWindows(shellAt, fwidth(shellAt), vColor.a);
        diffuseColor.rgb *= mix(vec3(1.0), ${vec(GLASS)}, shellPane.x);
      `,
      )
      .replace(
        '#include <opaque_fragment>',
        `
        float shellLit = mix(step(shellPane.y, envWinOn.x), envWinOn.x, shellPane.z) * envOn;
        vec3 shellRoom = ${vec(ROOM_LIGHT)} * (shellPane.x * shellLit);
        outgoingLight += shellRoom;
        #include <opaque_fragment>
      `,
      )
      .replace(
        '#include <fog_fragment>',
        `
        #include <fog_fragment>
        gl_FragColor.rgb += sqrt(shellRoom) * ${THROUGH_FOG.toFixed(2)} * fogFactor;
      `,
      );
  };
}
