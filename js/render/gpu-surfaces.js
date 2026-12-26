import {
  Fn,
  If,
  abs,
  atan,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  dFdx,
  dFdy,
  diffuseColor,
  dot,
  float,
  floor,
  fract,
  length,
  materialColor,
  materialNormal,
  materialRoughness,
  mix,
  normalViewGeometry,
  normalWorld,
  positionWorld,
  reflect,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { live, puddlesOn, streetGlow } from './gpu-light.js';
import { PAVEMENT } from './surfaces.js';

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
  m.emissiveNode = window.mul(mask).add(glow).add(streetGlow(environment, base));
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
    .mul(lit)
    .add(streetGlow(environment, diffuseColor.rgb));
  m.needsUpdate = true;
}

export function plaster(m, walls, asphalt) {
  const vertical = abs(normalWorld.y).oneMinus();
  const along = abs(normalWorld.x).greaterThan(abs(normalWorld.z)).select(positionWorld.z, positionWorld.x);
  const coord = vec2(along, positionWorld.y).mul(0.21);
  const tile = abs(fract(coord.mul(0.5)).mul(2).sub(1))
    .mul(0.48)
    .add(0.51);
  const grain = texture(walls, tile).grad(dFdx(coord).mul(0.48), dFdy(coord).mul(0.48)).g;
  const stain = smoothstep(0, 1.8, positionWorld.y).mul(0.22).add(0.78);
  const finish = grain.mul(0.55).add(0.68).clamp(0.68, 1.06).mul(stain);
  const speck = texture(asphalt, positionWorld.xz.mul(0.43)).g;
  const patina = texture(asphalt, positionWorld.xz.mul(0.048)).bias(3).g;
  const paving = speck.sub(0.78).mul(1.65).add(patina.sub(0.78).mul(1.45)).add(0.75).clamp(0.38, 1.18);
  const ground = mix(1, paving, step(positionWorld.y, 0.145));
  m.colorNode = vec4(materialColor.rgb.mul(mix(1, finish, vertical)).mul(ground), materialColor.a);
  m.needsUpdate = true;
}

export function cover(m, view, pavers, plain = false) {
  const at = uniform(view.at.value);
  const grass = materialColor.rgb;
  const point = positionWorld.xz;
  const green = texture(view.map, point.sub(at.xy).mul(at.z)).r;
  const lawn = smoothstep(0.36, 0.58, green.add(grass.g.sub(0.12)));
  const slab = dot(texture(pavers, point.mul(0.31)).rgb, vec3(0.3, 0.59, 0.11));
  const worn = plain ? float(0.35) : texture(pavers, point.mul(0.017)).g;
  const age = worn.mul(0.8).add(0.72);
  const patchy = point.mul(0.11).add(point.yx.mul(vec2(0.07, 0.05)).sin().mul(1.9));
  const broad = patchy.x.sin().mul(patchy.y.mul(1.2).sin()).mul(0.35);
  const fine = patchy.x.mul(3.7).add(patchy.y.mul(2.9)).sin().mul(0.18);
  const blades = point.x
    .mul(1.7)
    .add(point.y.mul(2.3))
    .sin()
    .mul(point.x.mul(3.1).sub(point.y.mul(1.9)).cos())
    .mul(0.12);
  const meadow = mix(vec3(0.58, 0.72, 0.56), vec3(1.12, 1.05, 0.86), broad.add(fine).add(blades).add(0.5).clamp(0, 1));
  const turf = grass.mul(meadow);
  m.colorNode = vec4(mix(vec3(0.86, 0.84, 0.79).mul(slab).mul(age), turf, lawn), materialColor.a);
  m.needsUpdate = true;
}

export function road(m, kind, image, environment, damage = null, pavers = null) {
  const wet = live(environment.envWet);
  const st = uv().mul(uniform(m.map.repeat));
  const scaled = st.mul(kind === 3 ? 0.56 : 0.32);
  const cell = scaled.floor();
  const hash = fract(cell.dot(vec2(127.1, 311.7)).sin().mul(43758.5453));
  const tile = fract(scaled.add(vec2(hash.mul(0.23), hash.mul(0.37))))
    .mul(0.47)
    .add(0.015);
  const offset = [vec2(0, 0.5), vec2(0.5, 0.5), vec2(0, 0), vec2(0.5, 0)][kind];
  const scale = (kind === 3 ? 0.56 : 0.32) * 0.47;
  const grain = texture(image, tile.add(offset)).grad(dFdx(st).mul(scale), dFdy(st).mul(scale)).rgb;
  const aged = smoothstep(0.45, 0.72, texture(m.map, st.mul(0.053)).bias(3.5).g);
  const wear = grain.g.mul([5.4, 3.8, 8.6, 1][kind]).clamp(0.48, 1.75);
  const cracks = damage && kind !== 3 ? texture(damage, st.mul(0.19)).g : 0.7;
  const patchTone = mix(1, float(cracks).mul(0.52).add(0.68).clamp(0.62, 1.18), aged.mul(0.65));
  const stones = pavers && kind === 3 ? texture(pavers, st.mul(0.78)).rgb : grain;
  const color =
    kind === 3
      ? mix(
          materialColor.rgb,
          vec3(...PAVEMENT.tint).mul(dot(stones, vec3(0.3, 0.59, 0.11)).mul(PAVEMENT.light)),
          PAVEMENT.photo,
        )
      : materialColor.rgb
          .mul(vec3(1.04, 1, 0.95))
          .mul(mix(1, wear, 0.72))
          .mul(patchTone);
  const puddles = kind === 3 ? null : puddlesOn(environment, m.vertexColors).toVar();
  const toEye = cameraPosition.sub(positionWorld);
  const viewDist = length(toEye);
  const dryRough = kind === 3 ? materialRoughness : mix(0.76, 0.92, grain.r);
  const wetRim = puddles ? puddles.mul(puddles.oneMinus()).mul(0.55) : float(0);
  m.colorNode = vec4(
    color.mul(wet.mul(puddles ? puddles.mul(0.24).add(wetRim).add(0.46) : PAVEMENT.soaks / 2).oneMinus()),
    materialColor.a,
  );
  m.roughnessNode = puddles
    ? mix(dryRough, mix(0.22, 0.022, puddles), wet)
    : mix(dryRough, 0.32, wet.mul(PAVEMENT.soaks));
  if (puddles) {
    const rain = live(environment.envRain);
    const time = live(environment.envT);
    const nearRain = puddles.mul(rain).mul(smoothstep(48, 12, viewDist));
    const rippleLayer = (scale, speed, shift) => {
      const grid = positionWorld.xz.mul(scale).add(shift);
      const cell = floor(grid);
      const h1 = fract(sin(dot(cell, vec2(127.1, 311.7))).mul(43758.5453));
      const h2 = fract(sin(dot(cell, vec2(269.5, 183.3))).mul(43758.5453));
      const age = fract(h1.add(time.mul(speed.add(h2.mul(0.45)))));
      const offset = fract(grid).sub(vec2(0.25).add(vec2(h1, h2).mul(0.5)));
      const d = length(offset);
      const ring = sin(d.sub(age.mul(0.42)).mul(48))
        .mul(smoothstep(0.44, 0.04, d))
        .mul(age.oneMinus());
      const pulse = smoothstep(0, 0.08, d).mul(smoothstep(0.45, 0.05, abs(d.sub(age.mul(0.42)))));
      return offset.div(d.max(0.01)).mul(ring.mul(pulse));
    };
    const rippleNormal = Fn(() => {
      const rip = vec2(0).toVar();
      If(nearRain.greaterThan(0.001), () => {
        rip.assign(
          rippleLayer(1.7, float(0.75), vec2(0, 0)).add(rippleLayer(2.9, float(1.05), vec2(4.7, 2.3)).mul(0.65)),
        );
      });
      return normalViewGeometry.add(vec3(rip.x, rip.y, 0).mul(nearRain.mul(0.14))).normalize();
    })();
    m.normalNode = mix(materialNormal, rippleNormal, puddles.mul(wet)).normalize();
  }
  m.emissiveNode = streetGlow(environment, diffuseColor.rgb, puddles && wet, puddles);
  m.needsUpdate = true;
}

export function river(m, ripples, { waves, sky, shore }, environment) {
  const time = live(environment.envT);
  const point = positionWorld.xz;
  const slope = waves
    .map(({ metres, drift, slope }) =>
      texture(ripples, point.div(metres).add(time.mul(vec2(...drift))))
        .rg.sub(0.5)
        .mul(slope * 2),
    )
    .reduce((sum, wave) => sum.add(wave))
    .mul(live(environment.envRain).add(1))
    .toVar();
  const up = vec3(slope.x.negate(), 1, slope.y.negate()).normalize().toVar();
  const eye = cameraPosition.sub(positionWorld).normalize().toVar();
  const bright = attribute('color', 'vec3').r;
  const open = smoothstep(sky[0], sky[1], reflect(eye.negate(), up).y).mul(bright).toVar();
  const edge = dot(up, eye).max(0).oneMinus().pow(5).mul(0.98).add(0.02);
  m.normalNode = cameraViewMatrix.mul(vec4(up, 0)).xyz.normalize();
  m.specularIntensityNode = open;
  m.emissiveNode = vec3(...shore)
    .mul(live(environment.envBas))
    .mul(open.oneMinus())
    .mul(edge.mul(3).mul(bright))
    .add(streetGlow(environment, diffuseColor.rgb.mul(0.3), float(0.45), float(0.5), slope).mul(bright));
  m.needsUpdate = true;
}
