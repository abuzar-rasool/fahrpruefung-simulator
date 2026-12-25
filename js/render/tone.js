import * as THREE from 'three';

export const LOOK = { saturation: 1.12, contrast: 0.04, lampFrom: 0.8, lampTo: 0.96 };

export const LAMP_LIMIT = 0.65;
export const GLOW_FROM = 1.04;
export const LIT_LIMIT = { from: 0.6, room: 0.36 };

const LAMP_GLSL = `vec3 CustomToneMapping( vec3 color ) {
	vec3 toned = AgXToneMapping( color );
	float grey = dot( toned, vec3( 0.2126, 0.7152, 0.0722 ) );
	toned = max( mix( vec3( grey ), toned, ${LOOK.saturation.toFixed(2)} ), 0.0 );
	toned = clamp( toned * ( ${(1 - LOOK.contrast).toFixed(2)} + ${LOOK.contrast.toFixed(2)} * toned ) * 1.05, 0.0, 1.0 );
	vec3 light = color * toneMappingExposure;
	float peak = max( light.r, max( light.g, light.b ) );
	float low = min( light.r, min( light.g, light.b ) );
	float lamp = smoothstep( ${LOOK.lampFrom.toFixed(2)}, ${LOOK.lampTo.toFixed(2)}, 1.0 - low / max( peak, 0.0001 ) ) * smoothstep( 0.45, 0.85, peak );
	return mix( toned, min( light, 1.0 ), lamp );
}`;

const BLACK = new THREE.Vector3();
const LUMA = [0.2126, 0.7152, 0.0722];
const columns = (...values) => new THREE.Matrix3().fromArray(values);
const TO_REC2020 = columns(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.088, 0.0433, 0.0113, 0.8956);
const INSET = columns(
  0.856627153,
  0.137318973,
  0.111898213,
  0.095121241,
  0.761241991,
  0.076799419,
  0.048251606,
  0.101439036,
  0.811302368,
);
const OUTSET = columns(
  1.127100582,
  -0.141329763,
  -0.141329763,
  -0.110606643,
  1.157823702,
  -0.110606643,
  -0.016493939,
  -0.016493939,
  1.251936407,
);

export const UNTONE = {
  luma: LUMA,
  curve: [0.72721, -0.53377, 0.99463, -0.60788, 0.14817, -0.10998],
  from: -12.47393,
  range: 16.499999,
  wide: TO_REC2020,
  film: OUTSET.clone().invert(),
  light: INSET.clone().multiply(TO_REC2020).invert(),
};

export function untone(shown, exposure, out = new THREE.Vector3()) {
  const { curve, from, range, wide, film, light } = UNTONE;
  const flat = (v) => {
    const k = 1 - LOOK.contrast;
    return (Math.sqrt(k * k + (4 * LOOK.contrast * Math.max(0, v)) / 1.05) - k) / (2 * LOOK.contrast);
  };
  const c = [shown.r, shown.g, shown.b].map(flat);
  const grey = c.reduce((sum, v, i) => sum + v * LUMA[i], 0);
  out.fromArray(c.map((v) => Math.max(0, grey + (v - grey) / LOOK.saturation)));
  out.applyMatrix3(wide).max(BLACK);
  out.set(out.x ** (1 / 2.2), out.y ** (1 / 2.2), out.z ** (1 / 2.2)).applyMatrix3(film);
  const stops = out.toArray().map((v) => {
    const y = Math.min(0.97, Math.max(0, v));
    const x =
      curve[0] +
      y * (curve[1] + y * (curve[2] + y * curve[3])) +
      curve[4] * Math.log(y + 0.006) +
      curve[5] * Math.log(1.01 - y);
    return 2 ** (x * range + from);
  });
  return out.fromArray(stops).applyMatrix3(light).max(BLACK).divideScalar(exposure);
}

const CHUNK = 'vec3 CustomToneMapping( vec3 color ) { return color; }';

export function streetLook(renderer) {
  if (renderer.gpuTone) renderer.library.addToneMapping(renderer.gpuTone(LOOK), THREE.CustomToneMapping);
  else
    THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(CHUNK, LAMP_GLSL);
  renderer.toneMapping = THREE.CustomToneMapping;
}
