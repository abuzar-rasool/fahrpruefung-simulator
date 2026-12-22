import {
  abs,
  atan,
  attribute,
  cameraPosition,
  clamp,
  dFdx,
  dFdy,
  dot,
  fract,
  materialColor,
  materialRoughness,
  mix,
  normalWorld,
  positionWorld,
  reference,
  reflect,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

export function facades(m, rooms, panorama, walls, environment) {
  const shop = m.userData.envWin === 'shop';
  const bay = uv().mul(shop ? vec2(1, 5) : vec2(2));
  const pane = fract(bay);
  const off = abs(pane.sub(vec2(0.5, shop ? 0.425 : 0.53)));
  const view = cameraPosition.sub(positionWorld);
  const v = view.normalize();
  const n = normalWorld;
  const lateral = dot(v, n.cross(vec3(0, 1, 0)));
  const reflected = reflect(v.negate(), n);
  const street = texture(
    panorama,
    vec2(
      atan(reflected.z, reflected.x)
        .div(2 * Math.PI)
        .add(0.5),
      clamp(reflected.y, -0.7, 0.7).mul(0.164).add(0.125),
    ),
  ).rgb;
  const seed = attribute('envSeed', 'float');
  const variant = fract(bay.floor().dot(vec2(0.75488, 0.56984)).add(seed.mul(37)))
    .mul(4)
    .floor();
  const section = shop
    ? vec2(bay.y.floor().greaterThanEqual(3).select(1, 0), bay.y.floor().mod(2))
    : vec2(variant.mod(2), variant.mul(0.5).floor());
  const inside = pane
    .sub(vec2(0.5, shop ? 0.425 : 0.53))
    .mul(shop ? vec2(0.8, 1.24) : vec2(2.26, 1.85))
    .add(0.5)
    .sub(vec2(lateral.mul(0.095), v.y.mul(0.075)));
  const dx = dFdx(bay);
  const dy = dFdy(bay);
  const scale = shop ? vec2(0.4, 0.62) : vec2(1.13, 0.925);
  let room = texture(rooms, section.add(clamp(inside, 0.03, 0.97)).mul(0.5)).grad(dx.mul(scale), dy.mul(scale)).rgb;
  if (shop) {
    const interiorUV = vec2(
      bay.x.mul(0.165).add(seed.mul(0.45)).sub(lateral.mul(0.104)),
      pane.y.sub(0.425).mul(0.23).add(0.625),
    );
    const displayScale = vec2(0.165, 0.23);
    const display = texture(panorama, interiorUV)
      .grad(dx.mul(displayScale), dy.mul(displayScale))
      .rgb.mul(vec3(0.68, 0.72, 0.76));
    room = bay.y.lessThan(1).select(display, room);
  }
  const pixel = abs(dx).add(abs(dy)).mul(0.55).clamp(0.001, 0.055);
  const edge = (value, threshold, width) => smoothstep(width.negate(), width, value.sub(threshold));
  const glass = edge(off.x, shop ? 0.435 : 0.19, pixel.x)
    .oneMinus()
    .mul(edge(off.y, shop ? 0.303 : 0.24, pixel.y).oneMinus())
    .mul(edge(off.x, 0.014, pixel.x));
  const mask = glass.mul(smoothstep(45, 115, view.length()).oneMinus());
  const light = uniform(environment.envBas.value).g.clamp(0.07, 1);
  const reflection = abs(dot(n, v)).oneMinus().pow(3).mul(0.53).add(0.14);
  const reveal = off.div(shop ? vec2(0.435, 0.303) : vec2(0.19, 0.24));
  const recess = smoothstep(0.64, 1, reveal.x.max(reveal.y)).mul(0.32).oneMinus();
  const window = mix(
    room.mul(recess).mul(shop ? light.mul(0.5).add(0.41) : light.mul(0.72)),
    street.mul(vec3(0.66, 0.78, 0.9)).mul(light),
    reflection,
  );
  let base = materialColor.rgb;
  if (!shop) {
    const brick = m.map.fx === 'brick';
    const offset = brick
      ? vec2(0, 1)
      : seed.greaterThan(0.88).select(vec2(1, 0), seed.greaterThan(0.18).select(vec2(1, 1), vec2(0, 0)));
    const wallUV = abs(fract(bay.mul(0.5)).mul(2).sub(1))
      .mul(0.49)
      .add(0.005)
      .add(offset.mul(0.5));
    const wall = texture(walls, wallUV).grad(dx.mul(0.49), dy.mul(0.49)).rgb;
    const mean = texture(walls, offset.mul(0.5).add(0.25)).level(9).rgb;
    const masonry = edge(off.x, m.map.fx === 'shutter' ? 0.376 : 0.232, pixel.x).max(edge(off.y, 0.31, pixel.y));
    const footing = smoothstep(0, 2.2, positionWorld.y).mul(0.28).add(0.72);
    const farFade = smoothstep(200, 320, view.length()).oneMinus();
    const weight = masonry.mul(farFade);
    base = (brick ? mix(base, wall, weight.mul(0.72)) : base.mul(mix(vec3(1), wall.div(mean), weight.mul(0.62)))).mul(
      footing,
    );
  }
  const air = smoothstep(140, 460, view.length()).mul(0.22).mul(light);
  const surface = mix(base.mul(mask.mul(0.82).oneMinus()), vec3(0.72, 0.8, 0.88), air);
  m.colorNode = vec4(surface, materialColor.a);
  const night = uniform(environment.envWinOn.value);
  const lit = shop ? night.y : night.x;
  const glow = texture(m.userData.envWinMap)
    .rgb.pow(2)
    .mul(vec3(1, 0.78, 0.53))
    .mul(lit);
  const bounce = lampLight(environment)
    .mul(smoothstep(0, 12, positionWorld.y).oneMinus())
    .mul(0.035);
  m.emissiveNode = window.mul(mask).add(glow).add(base.mul(bounce));
  m.needsUpdate = true;
}

export function towers(m, environment) {
  const bay = uv().mul(2).floor();
  const seed = attribute('envSeed', 'float');
  const roll = fract(bay.add(seed.mul(91.7)).dot(vec2(127.1, 311.7)).sin().mul(43758.5453));
  const night = uniform(environment.envWinOn.value).x;
  const lit = roll.lessThan(night.mul(0.72)).select(roll.mul(1.6).add(0.2), 0);
  m.emissiveNode = texture(m.userData.envWinMap)
    .rgb.pow(2)
    .mul(vec3(1, 0.86, 0.66))
    .mul(lit);
  m.needsUpdate = true;
}

export function plaster(m, walls) {
  const vertical = abs(normalWorld.y).oneMinus();
  const along = abs(normalWorld.x).greaterThan(abs(normalWorld.z)).select(positionWorld.z, positionWorld.x);
  const coord = vec2(along, positionWorld.y).mul(0.21);
  const tile = abs(fract(coord.mul(0.5)).mul(2).sub(1))
    .mul(0.48)
    .add(0.51);
  const grain = texture(walls, tile).grad(dFdx(coord).mul(0.48), dFdy(coord).mul(0.48)).g;
  const stain = smoothstep(0, 1.8, positionWorld.y).mul(0.22).add(0.78);
  const finish = grain.mul(0.55).add(0.68).clamp(0.68, 1.06).mul(stain);
  m.colorNode = vec4(materialColor.rgb.mul(mix(1, finish, vertical)), materialColor.a);
  m.needsUpdate = true;
}

export function cover(m, view, pavers, plain = false) {
  const at = uniform(view.at.value);
  const grass = materialColor.rgb;
  const point = positionWorld.xz;
  const green = texture(view.map, point.sub(at.xy).mul(at.z)).r;
  const lawn = smoothstep(0.36, 0.58, green.add(grass.g.sub(0.12)));
  const slab = dot(texture(pavers, point.mul(0.31)).rgb, vec3(0.3, 0.59, 0.11));
  const age = plain ? 1 : texture(pavers, point.mul(0.017)).g.mul(0.8).add(0.72);
  m.colorNode = vec4(mix(vec3(0.86, 0.84, 0.79).mul(slab).mul(age), grass, lawn), materialColor.a);
  m.needsUpdate = true;
}

export function road(m, kind, image, environment, damage = null, pavers = null) {
  const wet = reference('value', 'float', environment.envWet);
  const st = uv().mul(uniform(m.map.repeat));
  const scaled = st.mul(kind === 3 ? 0.56 : 0.32);
  const cell = scaled.floor();
  const hash = fract(cell.dot(vec2(127.1, 311.7)).sin().mul(43758.5453));
  const tile = fract(scaled.add(vec2(hash.mul(0.23), hash.mul(0.37))))
    .mul(0.47)
    .add(0.015);
  const offset = [vec2(0, 0.5), vec2(0.5, 0.5), vec2(0, 0), vec2(0.5, 0)][kind];
  const scale = kind === 3 ? 0.5238 : 0.31;
  const grain = texture(image, tile.add(offset)).grad(dFdx(st).mul(scale), dFdy(st).mul(scale)).rgb;
  const patch = texture(m.map, st.mul(0.041)).g;
  const variation = patch.sub(0.58).mul(0.62).add(1).clamp(0.68, 1.22);
  const wear = grain.g.mul([5.4, 3.8, 8.6, 1][kind]).clamp(0.48, 1.72);
  const cracks = damage && kind !== 3 ? texture(damage, st.mul(0.18)).g.mul(0.48).add(0.72).clamp(0.64, 1.15) : 1;
  const stones = pavers && kind === 3 ? texture(pavers, st.mul(0.78)).rgb : grain;
  const color =
    kind === 3
      ? mix(materialColor.rgb, vec3(0.93, 0.92, 0.89).mul(dot(stones, vec3(0.3, 0.59, 0.11)).mul(1.12)), 0.8)
      : materialColor.rgb
          .mul(vec3(1.06, 1, 0.92))
          .mul(mix(1, wear, 0.64))
          .mul(variation)
          .mul(cracks);
  const puddles = smoothstep(0.57, 0.74, texture(m.map, st.mul(0.013)).level(4).g);
  const dryRough = kind === 3 ? materialRoughness : mix(0.9, 0.64, smoothstep(0.35, 0.75, wear.mul(0.6)));
  m.colorNode = vec4(color.mul(wet.mul(kind === 3 ? 0.32 : 0.48).oneMinus()), materialColor.a);
  m.roughnessNode = mix(dryRough, mix(0.35, 0.1, puddles), wet);
  const source = uniform(environment.envS.value[0]);
  const direction = uniform(environment.envSD.value[0]);
  const delta = positionWorld.xz.sub(source.xz);
  const ahead = dot(delta, direction);
  const side = abs(dot(delta, vec2(direction.y, direction.x.negate())));
  const beam = smoothstep(0.2, 2, ahead)
    .mul(smoothstep(0.15, 0.55, side.div(ahead.max(0.2))).oneMinus())
    .mul(source.w)
    .div(dot(delta, delta).add(14));
  const lamp = lampLight(environment);
  const sky = uniform(environment.envSkyR.value);
  const edge = abs(cameraPosition.sub(positionWorld).normalize().y).oneMinus().pow(5);
  m.emissiveNode = color
    .mul(vec3(1, 0.94, 0.84))
    .mul(beam.mul(0.17).min(2.3))
    .add(lamp.mul(color.add(wet.mul(puddles).mul(0.009))).mul(kind === 3 ? 0.24 : 0.68))
    .add(sky.mul(wet).mul(edge).mul(puddles.mul(0.43).add(0.1)));
  m.needsUpdate = true;
}

function lampLight(environment) {
  const lampMap = environment.envPool.value;
  const pool = uniform(environment.envPoolAt.value);
  const local = positionWorld.xz.sub(pool.xy).mul(pool.zw);
  const lamp = lampMap
    ? texture(lampMap, local.flipY()).rgb.mul(reference('value', 'float', environment.envPoolK))
    : vec3(0);

  return lamp;
}

export function paint(m, environment) {
  const on = uniform(environment.envWinOn.value).z;
  const visibility = smoothstep(15, 80, cameraPosition.sub(positionWorld).length()).oneMinus();
  m.emissiveNode = materialColor.rgb
    .mul(lampLight(environment).mul(0.36).add(on.mul(visibility).mul(0.14)))
    .clamp(0, 1.3);
  m.needsUpdate = true;
}
