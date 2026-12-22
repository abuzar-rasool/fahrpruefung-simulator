import { PhongLightingModel } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  diffuseColor,
  materialReference,
  normalViewGeometry,
  positionGeometry,
  positionLocal,
  positionViewDirection,
  reference,
  referenceAttribute,
  texture,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { installTreeNodes, WIND } from './trees.js';

class LeafLighting extends PhongLightingModel {
  direct({ lightDirection, lightColor, reflectedLight }) {
    const wrapped = normalViewGeometry.dot(lightDirection).add(0.3).div(1.3).clamp();
    const back = positionViewDirection.negate().dot(lightDirection).clamp().pow(3);
    const irradiance = vec3(0.5, 0.5, 0.25).mul(back).add(wrapped).mul(lightColor);
    reflectedLight.directDiffuse.addAssign(irradiance.mul(diffuseColor.rgb).div(Math.PI));
  }
}

function sway(mat, amp, normalized) {
  const t = reference('value', 'float', WIND);
  const phase = positionLocal.xz.dot(vec2(0.37, 0.23));
  const h = positionGeometry.y;
  const weight = (normalized ? h.smoothstep(-1, 1) : h.sub(2).max(0)).mul(amp);
  const drift = t.mul(1.3).add(phase).add(h.mul(0.35)).sin();
  const flutter = t.mul(3.7).add(phase.mul(2)).add(positionGeometry.x).sin().mul(0.35);
  const along = t.mul(1.1).add(phase.mul(1.3)).add(h.mul(0.3)).cos().mul(0.7);
  mat.positionNode = positionLocal.add(vec3(drift.add(flutter), 0, along).mul(weight));
  if (!normalized) {
    mat.normalNode = normalViewGeometry;
    mat.setupLightingModel = () => new LeafLighting();
  }
  return mat;
}

function impostor(mat) {
  const centre = referenceAttribute('instanceMatrix', 'mat4').element(3).xz;
  const eye = cameraPosition.xz.sub(centre);
  const right = vec2(eye.y, eye.x.negate()).div(eye.length().max(0.001));
  const facing = centre.add(right.mul(positionLocal.x.sub(centre.x)));
  mat.positionNode = vec3(facing.x, positionLocal.y, facing.y);
  const cell = attribute('iCell', 'vec2');
  const coord = uv().flipY().mul(0.98).add(vec2(0.01, 0.02)).add(cell).mul(0.25);
  mat.colorNode = texture(mat.map, coord).mul(materialReference('color', 'color'));
}

export function enableTreeNodes() {
  installTreeNodes({ sway, impostor });
}
