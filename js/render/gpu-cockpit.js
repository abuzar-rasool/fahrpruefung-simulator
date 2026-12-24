import { DoubleSide, NodeMaterial } from 'three/webgpu';
import { POINTS } from './cabin-light.js';
import {
  abs,
  clamp,
  float,
  fwidth,
  length,
  max,
  min,
  mix,
  positionGeometry,
  renderGroup,
  reference,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

function filteredMirror(map, st) {
  const centre = st.flipY();
  const radius = fwidth(centre).mul(0.25);
  const diagonal = vec2(radius.x, radius.y.negate());
  const sample = (offset) => texture(map, centre.add(offset)).rgb;
  return sample(radius).add(sample(radius.negate())).add(sample(diagonal)).add(sample(diagonal.negate())).mul(0.25);
}

export function cabinShade(material, sun, cabin) {
  const live = (value) => uniform(value).setGroup(renderGroup);
  const { cabinAt, cabinStep } = cabin;
  material.receivedShadowNode = () => {
    const matrix = live(sun.shadow.matrix);
    const at = matrix.mul(vec4(live(cabinAt.value), 1)).xyz.toVar();
    const along = matrix.mul(vec4(live(cabinStep.value), 0)).xyz.toVar();
    let open = float(0);
    for (let k = 0; k < POINTS; k++) {
      const p = at.add(along.mul(k - (POINTS - 1) / 2));
      open = open.add(texture(sun.shadow.map.depthTexture, vec2(p.x, p.y.oneMinus())).compare(p.z));
    }
    return mix(1, open.div(POINTS), reference('intensity', 'float', sun.shadow).setGroup(renderGroup));
  };
}

export function mirrorGlass(map) {
  const mat = new NodeMaterial();
  mat.fog = false;
  const st = uv();
  const edge = smoothstep(vec2(0), vec2(0.08), min(st, st.oneMinus()));
  const shade = mix(0.92, 1, edge.x.mul(edge.y));
  mat.fragmentNode = vec4(
    filteredMirror(map, st)
      .mul(vec3(0.89, 0.92, 0.93))
      .mul(shade),
    1,
  );
  return mat;
}

export function mirrorPanel(map, rect, extent) {
  const mat = new NodeMaterial();
  mat.fog = false;
  mat.depthTest = false;
  mat.depthWrite = false;
  mat.transparent = true;
  const bounds = uniform(rect);
  const size = uniform(extent);
  mat.vertexNode = vec4(bounds.xy.add(positionGeometry.xy.mul(bounds.zw)), 0, 1);
  const st = vec2(uv().x.oneMinus(), uv().y);
  const r = min(12, size.y.mul(0.17));
  const p = abs(st.sub(0.5)).sub(0.5).mul(size).add(r);
  const d = length(max(p, 0))
    .add(min(max(p.x, p.y), 0))
    .sub(r);
  const glass = filteredMirror(map, st).mul(vec3(0.94, 0.97, 0.99));
  const frame = mix(vec3(0.008, 0.012, 0.019), vec3(0.2, 0.25, 0.31), smoothstep(-1.6, -0.5, d));
  mat.fragmentNode = vec4(mix(glass, frame, smoothstep(-3.4, -2.5, d)), smoothstep(-1, 0, d).oneMinus());
  return mat;
}

export function tyreMaterial(track, opacity, caution = uniform(0)) {
  const mat = new NodeMaterial();
  mat.fog = false;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.side = DoubleSide;
  mat.toneMapped = false;
  const path = uv();
  const inset = float(track).sub(abs(path.x));
  const d = abs(inset);
  const aa = clamp(fwidth(path.x), 0.006, 0.095);
  const ink = smoothstep(0.021, aa.add(0.021), d).oneMinus();
  const rim = smoothstep(0.045, aa.add(0.045), d).oneMinus();
  const fade = smoothstep(0.04, 0.2, path.y).mul(smoothstep(0.57, 1, path.y).oneMinus());
  const fill = smoothstep(aa.negate(), aa, inset).mul(mix(0.3, 0.19, smoothstep(0, track, inset)));
  const edge = rim.mul(0.46).add(ink.mul(0.54));
  const paper = mix(vec3(0.67, 1, 0.86), vec3(1, 0.72, 0.28), caution)
    .pow(2.2)
    .mul(1.6);
  const color = mix(paper, mix(vec3(0.016), paper, ink), rim);
  mat.fragmentNode = vec4(color, opacity.mul(fade).mul(max(fill, edge)).pow(1.6));
  return mat;
}

export function glowMaterial(opacity) {
  const mat = new NodeMaterial();
  mat.fog = false;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.side = DoubleSide;
  mat.toneMapped = false;
  const path = uv();
  const d = abs(path.x);
  const aa = clamp(fwidth(path.x), 0.01, 0.2);
  const core = smoothstep(aa.mul(-0.5).add(0.17), aa.add(0.17), d).oneMinus();
  const halo = max(0, d.oneMinus()).pow(2.4).mul(0.5);
  const fade = smoothstep(0, 0.1, path.y).mul(smoothstep(0.62, 1, path.y).oneMinus());
  const color = mix(vec3(0.1, 0.42, 1), vec3(0.62, 0.86, 1), core)
    .pow(2.2)
    .mul(1.6);
  mat.fragmentNode = vec4(
    color,
    opacity
      .mul(fade)
      .mul(max(core.mul(0.86), halo))
      .pow(1.6),
  );
  return mat;
}

export function poolMaterial(opacity) {
  const mat = new NodeMaterial();
  mat.fog = false;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.side = DoubleSide;
  mat.toneMapped = false;
  const path = uv();
  const across = path.y.mul(2).sub(1);
  const soft = max(0, path.x.mul(path.x).add(across.mul(across)).oneMinus());
  mat.fragmentNode = vec4(vec3(0.8, 0.9, 1).pow(2.2), opacity.mul(soft.mul(soft)));
  return mat;
}

export { uniform };
