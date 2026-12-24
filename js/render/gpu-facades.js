import {
  abs,
  attribute,
  bumpMap,
  cameraPosition,
  dFdx,
  dFdy,
  diffuseColor,
  dot,
  float,
  fract,
  int,
  length,
  materialColor,
  mix,
  normalWorld,
  output,
  positionView,
  positionWorld,
  reference,
  reflect,
  renderGroup,
  smoothstep,
  step,
  texture,
  uniform,
  uniformArray,
  uv,
  vec2,
  vec3,
  vec4,
  wgslFn,
} from 'three/tsl';
import { streetGlow } from './gpu-light.js';
import { GLASS, ROOM_LIGHT, THROUGH_FOG, shellWgsl } from './shell-windows.js';
import { FACADE_CODE, toWgsl } from './facade-shader.js';

const pieces = toWgsl(FACADE_CODE)
  .split(/^(?=fn )/m)
  .map((code) => code.trim())
  .filter(Boolean);
const piece = (name) => pieces.find((code) => code.startsWith('fn ' + name + '('));
const facade = wgslFn([piece('facade'), piece('facadeBox'), piece('facadeIs'), piece('facadeHash')].join('\n'));
const reflection = wgslFn(
  [piece('facadeReflection'), piece('facadeHash')].join('\n').replaceAll('facadeHash', 'streetHash'),
);

function plasterOrBrick(walls, along, finish) {
  const metre = vec2(along, positionWorld.y).mul(0.43);
  const tile = abs(fract(metre.mul(0.5)).mul(2).sub(1))
    .mul(0.49)
    .add(0.005);
  const dx = dFdx(metre).mul(0.49);
  const dy = dFdy(metre).mul(0.49);
  const bricks = finish.sub(1).abs().lessThan(0.5);
  const at = tile.add(bricks.select(vec2(0, 0.5), vec2(0.5, 0.5)));
  const stone = texture(walls, at).grad(dx, dy).rgb.toVar();
  const calm = texture(walls, at).level(4.5).g;
  const grain = stone.g.div(calm).clamp(0.72, 1.24).mul(0.6).add(0.4);
  const plain = finish.lessThan(0.5).select(vec3(grain), vec3(1));
  return bricks.select(mix(vec3(1), stone.div(vec3(0.24, 0.075, 0.056)), 0.72), plain);
}

export function masonry(m, table, photos, environment, reach) {
  const at = uv();
  const paint = attribute('color', 'vec4').rgb;
  const style = attribute('style', 'vec4').mul(255).add(0.5).floor().toVar();
  const seed = attribute('envSeed', 'float');
  const toEye = cameraPosition.sub(positionWorld);
  const far = length(toEye).toVar();
  const eye = toEye.div(far).toVar();
  const out = normalWorld;
  const side = vec3(out.z.negate(), 0, out.x).normalize().toVar();
  const along = dot(positionWorld, side).toVar();
  const dx = dFdx(at).toVar();
  const dy = dFdy(at).toVar();
  const rows = uniformArray(table, 'vec4');
  const first = int(at.y.lessThan(1).select(style.x, style.y)).mul(4).toVar();
  const relief = rows.element(first.add(2)).toVar();
  const room = rows.element(first.add(3)).toVar();
  const front = facade(
    at,
    vec2(length(vec2(dx.x, dy.x)), length(vec2(dx.y, dy.y))),
    vec3(dot(eye, side), eye.y, abs(dot(eye, out))),
    rows.element(first),
    rows.element(first.add(1)),
    relief,
    room,
    vec4(style.z, seed, style.w, 0),
    paint,
    positionWorld.y,
    along,
  ).toVar();
  const surface = front.element(0);
  const interior = front.element(1);
  const view = front.element(2);
  const cover = front.element(3);
  const near = smoothstep(reach * 0.6, reach * 0.9, far).oneMinus();
  const stone = photos ? mix(plasterOrBrick(photos.walls.map.value, along, relief.w), vec3(1), cover.x) : vec3(1);
  const wet = reference('value', 'float', environment.envWet).mul(0.14).oneMinus();
  const footing = smoothstep(0, 2.6, positionWorld.y).mul(0.28).add(0.72);
  const heightLift = smoothstep(2, 14, positionWorld.y).mul(0.08).add(0.95);
  const wall = mix(paint.mul(0.86), surface.rgb.mul(stone), near).mul(wet).mul(footing).mul(heightLift).toVar();
  const mask = surface.a.mul(near);
  let inside = interior.rgb;
  if (photos) {
    const kind = view.z;
    const cell = vec2(step(1.5, kind), step(0.5, kind).mul(step(2.5, kind).oneMinus()));
    const scale = vec2(1, 0.87);
    const picture = texture(photos.rooms.map.value, cell.add(view.xy).mul(0.5)).grad(dx.mul(scale), dy.mul(scale)).rgb;
    const detail = smoothstep(26, 70, far).oneMinus().mul(step(room.x, 0.5)).mul(0.8);
    inside = mix(inside, picture.mul(vec3(0.98, 0.94, 0.88)).mul(1.25), detail);
  }
  const daylight = mix(
    1,
    uniform(environment.envBas.value).g.max(0.055),
    reference('value', 'float', environment.envOn),
  );
  const grazing = abs(dot(out, eye)).oneMinus();
  const mirror = grazing.pow(3).mul(0.68).add(0.2);
  const street = reflection(reflect(eye.negate(), out), view.w);
  const pane = mix(inside.mul(0.72), street, mirror).mul(daylight);
  const evening = view.w;
  const hue = fract(evening.mul(57.3).add(seed.mul(9.1)));
  const warm = mix(vec3(1, 0.44, 0.13), vec3(1, 0.68, 0.36), hue);
  const lamp = mix(warm, vec3(0.24, 0.33, 0.54), step(0.93, hue));
  const lit = step(evening, uniform(environment.envWinOn.value).x).mul(reference('value', 'float', environment.envOn));
  const glow = lamp
    .mul(lit)
    .mul(interior.a)
    .mul(fract(hue.mul(7.7)).mul(0.6).add(0.26));
  m.colorNode = vec4(wall.mul(mask.oneMinus()), 1);
  m.emissiveNode = pane
    .add(glow)
    .mul(mask)
    .add(streetGlow(environment, wall.mul(mask.oneMinus())));
  const vertical = smoothstep(0.15, 0.02, abs(out.y));
  const reliefHeight = dot(stone, vec3(0.3, 0.59, 0.11))
    .mul(0.6)
    .add(cover.x.mul(0.1));
  m.normalNode = bumpMap(reliefHeight, float(0.45).mul(near).mul(vertical).mul(mask.oneMinus()));
  m.roughnessNode = mix(float(0.9), float(0.08), mask);
  m.needsUpdate = true;
}

const paneAt = wgslFn(shellWgsl.replace(/facade(Box|Hash)/g, 'shell$1'));

const fogEdge = (edge) =>
  uniform(1e9)
    .setGroup(renderGroup)
    .onRenderUpdate(({ scene }) => scene.fog?.[edge] ?? 1e9);
const fogStart = fogEdge('near');
const fogEnd = fogEdge('far');

export function shell(m, environment) {
  const side = vec3(normalWorld.z.negate(), 0.0001, normalWorld.x).normalize();
  const at = vec2(dot(positionWorld, side), positionWorld.y).toVar();
  const pane = paneAt(at, abs(dFdx(at)).add(abs(dFdy(at))), attribute('color', 'vec4').a).toVar();
  const share = uniform(environment.envWinOn.value).x;
  const lit = mix(step(pane.y, share), share, pane.z).mul(reference('value', 'float', environment.envOn));
  m.colorNode = vec4(materialColor.rgb.mul(mix(vec3(1), vec3(...GLASS), pane.x)), 1);
  const room = vec3(...ROOM_LIGHT)
    .mul(pane.x)
    .mul(lit)
    .toVar();
  m.emissiveNode = streetGlow(environment, diffuseColor.rgb).add(room);
  const veil = smoothstep(fogStart, fogEnd.add(1), positionView.z.negate());
  m.outputNode = vec4(output.rgb.add(room.mul(THROUGH_FOG * THROUGH_FOG).mul(veil)), output.a);
  m.needsUpdate = true;
}
