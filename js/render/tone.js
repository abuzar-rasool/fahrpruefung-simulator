import * as THREE from 'three';

export const LOOK = { saturation: 1.12, contrast: 0.04, lampFrom: 0.8, lampTo: 0.96 };

export const LAMP_GLSL = `vec3 CustomToneMapping( vec3 color ) {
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

const CHUNK = 'vec3 CustomToneMapping( vec3 color ) { return color; }';

export function streetLook(renderer) {
  if (renderer.gpuTone) renderer.library.addToneMapping(renderer.gpuTone(LOOK), THREE.CustomToneMapping);
  else
    THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(CHUNK, LAMP_GLSL);
  renderer.toneMapping = THREE.CustomToneMapping;
}
