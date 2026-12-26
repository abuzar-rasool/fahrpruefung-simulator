import {
  Break,
  Fn,
  If,
  Loop,
  attribute,
  cameraPosition,
  diffuseColor,
  dot,
  exp,
  float,
  floor,
  fract,
  materialColor,
  materialEmissive,
  max,
  min,
  mix,
  normalWorldGeometry,
  positionWorld,
  renderGroup,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { LAMP_LIMIT, LIT_LIMIT } from './tone.js';

const shared = new WeakMap();

const followed = new WeakMap();

export function live(holder) {
  let node = followed.get(holder);
  if (!node) {
    node = uniform(holder.value)
      .setGroup(renderGroup)
      .onRenderUpdate(() => holder.value);
    followed.set(holder, node);
  }
  return node;
}

function lamps(environment) {
  let nodes = shared.get(environment);
  if (nodes) return nodes;
  const array = (holder, type) => uniformArray(holder.value, type).setGroup(renderGroup);
  nodes = {
    on: live(environment.envOn),
    wet: live(environment.envWet),
    heads: live(environment.envLampEm),
    sky: live(environment.envSkyR),
    base: live(environment.envBas),
    windows: live(environment.envWinOn),
    pool: environment.envPool.value,
    poolAt: live(environment.envPoolAt),
    poolK: live(environment.envPoolK),
    lampAt: array(environment.envL, 'vec4'),
    lampColour: array(environment.envLC, 'vec3'),
    lampCount: environment.envL.value.length,
    beamAt: array(environment.envS, 'vec4'),
    beamAim: array(environment.envSD, 'vec3'),
    beamCount: environment.envS.value.length,
  };
  shared.set(environment, nodes);
  return nodes;
}

function pooled({ pool, poolAt, poolK }) {
  const at = positionWorld.xz.sub(poolAt.xy).mul(poolAt.zw);
  return texture(pool, at.flipY()).level(0).rgb.mul(poolK);
}

function beam(point, source, aim) {
  const away = point.sub(source.xyz).toVar();
  const ahead = dot(away.xz, aim.xy).toVar();
  const reach = max(ahead, 0.2);
  const across = dot(away.xz, vec2(aim.y.negate(), aim.x)).div(reach).toVar();
  const rise = away.y.div(reach).sub(aim.z).toVar();
  const side = across.sub(0.04);
  const cut = smoothstep(0.02, 0.3, across).mul(0.045).sub(0.008);
  const spread = exp(side.mul(side).mul(-2.4))
    .mul(0.3)
    .add(exp(side.mul(side).mul(-9)).mul(0.7));
  const below = smoothstep(cut.sub(0.03), cut.add(0.07), rise).oneMinus();
  const steep = float(0.05).div(max(rise.negate(), 0.05));
  return {
    away,
    energy: source.w
      .mul(spread)
      .mul(below)
      .mul(steep)
      .mul(steep)
      .mul(smoothstep(0.2, 2.5, ahead))
      .mul(smoothstep(-2, -1.2, rise.add(0.08).mul(reach))),
  };
}

function softened(light) {
  const peak = max(light.r, max(light.g, light.b)).div(LAMP_LIMIT).toVar();
  return light.div(peak.mul(peak).add(1).sqrt());
}

function withoutGlow(lit) {
  const brightness = max(dot(lit, vec3(0.2126, 0.7152, 0.0722)), 0.001).toVar();
  const over = max(brightness.sub(LIT_LIMIT.from), 0).toVar();
  return lit.mul(over.mul(over).div(over.add(LIT_LIMIT.room).mul(brightness)).oneMinus());
}

export function streetGlow(environment, colour, gloss = null, puddles = null, waves = null) {
  return Fn(() => {
    const nodes = lamps(environment);
    const eye = cameraPosition.sub(positionWorld).normalize().toVar();
    const geometric = normalWorldGeometry.normalize().toVar();
    const facing = geometric.mul(dot(geometric, eye).lessThan(0).select(-1, 1)).toVar();
    const paint = vec3(colour).toVar();
    const film = gloss ? step(0.9, facing.y).mul(gloss).toVar() : null;
    const pond = puddles ? float(puddles).toVar() : float(0);
    const sum = vec3(0).toVar();
    If(nodes.on.greaterThan(0.5), () => {
      const ground = smoothstep(0.4, 0.9, facing.y)
        .mul(smoothstep(0.8, 4, max(positionWorld.y, 0)).oneMinus())
        .toVar();
      const light = pooled(nodes).mul(ground).toVar();
      const shine = vec3(0).toVar();
      let mirrored = null;
      if (film) {
        const sharp = mix(-45, -180, pond).toVar();
        const flat = vec2(eye.x, eye.z);
        const fwd = flat.div(max(flat.length(), 0.001)).toVar();
        const side = vec2(fwd.y.negate(), fwd.x).toVar();
        const stretch = mix(0.42, 0.22, pond).toVar();
        const ripple = (
          waves
            ? dot(waves, side).mul(1.4)
            : sin(positionWorld.x.mul(13.7).add(positionWorld.z.mul(9.3))).mul(mix(0.022, 0.009, pond))
        ).toVar();
        mirrored = (toLight) => {
          const half = toLight.add(eye).toVar();
          const invH = float(1).div(max(half.y, 0.05));
          const across = dot(half.xz, side).mul(1.35).mul(invH).add(ripple);
          const along = dot(half.xz, fwd).mul(stretch).mul(invH);
          return exp(across.mul(across).add(along.mul(along)).mul(sharp));
        };
      }
      const needed = ground.lessThan(0.995);
      const lampReach = film ? 3025 : 900;
      If(film ? needed.or(film.greaterThan(0)) : needed, () => {
        Loop(nodes.lampCount, ({ i }) => {
          const lamp = nodes.lampAt.element(i).toVar();
          If(lamp.w.lessThanEqual(0), () => {
            Break();
          });
          const away = lamp.xyz.sub(positionWorld).toVar();
          const r2 = dot(away, away).toVar();
          If(r2.lessThan(lampReach), () => {
            const r = r2.sqrt().toVar();
            const towards = away.div(max(r, 0.001)).toVar();
            const tint = nodes.lampColour.element(i).xyz;
            light.addAssign(
              tint.mul(
                ground
                  .oneMinus()
                  .mul(lamp.w)
                  .div(max(r2, 1))
                  .mul(smoothstep(9, 30, r).oneMinus())
                  .mul(smoothstep(0.02, 0.45, towards.y))
                  .mul(max(dot(facing, towards), 0)),
              ),
            );
            if (mirrored)
              shine.addAssign(
                tint.mul(
                  lamp.w
                    .mul(0.8)
                    .mul(mirrored(towards))
                    .div(max(r2, 1))
                    .mul(smoothstep(22, 55, r).oneMinus()),
                ),
              );
          });
        });
      });
      light.assign(softened(light));
      Loop(nodes.beamCount, ({ i }) => {
        const source = nodes.beamAt.element(i).toVar();
        If(source.w.lessThanEqual(0), () => {
          Break();
        });
        const delta = positionWorld.sub(source.xyz);
        const r2 = dot(delta, delta).toVar();
        If(r2.lessThan(5625), () => {
          const { away, energy } = beam(positionWorld, source, nodes.beamAim.element(i).xyz);
          const strong = energy.toVar();
          const towards = away.div(r2.add(0.0001).sqrt()).negate().toVar();
          const q = strong
            .mul(max(dot(facing, towards), 0).add(min(facing.y, 0).add(1).mul(0.035)))
            .div(r2.add(1))
            .toVar();
          light.addAssign(vec3(1, 0.94, 0.84).mul(q.div(q.mul(0.6).add(1))));
          if (mirrored) shine.addAssign(vec3(1, 0.95, 0.86).mul(strong.mul(0.0011).mul(mirrored(towards))));
        });
      });
      sum.assign(paint.mul(light));
      if (film) {
        const rim = max(dot(facing, eye), 0).oneMinus().pow(4.5).mul(0.98).add(0.02);
        shine.mulAssign(pond.mul(0.65).add(0.35));
        shine.addAssign(nodes.sky.mul(rim).mul(pond.mul(0.75).add(0.25)));
        sum.addAssign(shine.mul(film));
      }
      sum.assign(withoutGlow(sum));
    });
    return sum;
  })();
}

const hash = (at) => fract(sin(dot(at, vec2(127.1, 311.7))).mul(43758.5453));

function noise(at) {
  const cell = floor(at).toVar();
  const part = fract(at);
  const soft = part.mul(part).mul(part.mul(-2).add(3)).toVar();
  return mix(
    mix(hash(cell), hash(cell.add(vec2(1, 0))), soft.x),
    mix(hash(cell.add(vec2(0, 1))), hash(cell.add(vec2(1, 1))), soft.x),
    soft.y,
  );
}

export function puddlesOn(environment, worn = false) {
  return Fn(() => {
    const at = positionWorld.xz;
    const depth = float(0).toVar();
    const track = worn ? smoothstep(0.8, 0.97, attribute('color', 'vec3').r).oneMinus().toVar() : null;
    If(lamps(environment).wet.greaterThan(0), () => {
      depth.assign(
        smoothstep(
          0.5,
          0.68,
          noise(at.mul(0.19))
            .mul(0.65)
            .add(noise(at.mul(0.83)).mul(0.35)),
        ),
      );
      if (track) depth.assign(max(depth, track.mul(smoothstep(0.3, 0.55, noise(at.mul(0.05))))));
    });
    return depth;
  })();
}

const lazy = (environment, make) => Fn(() => make(environment()))();
const made = new Map();

function litNodes(environment, { damp, leafy, glows, sign }) {
  const key = [damp, leafy, glows, sign].join();
  if (made.has(key)) return made.get(key);
  const soaked = damp > 0.9;
  const nodes = {
    colour: lazy(environment, (u) => {
      const dark = soaked ? puddlesOn(u).mul(0.2).add(0.5) : 0.5;
      return vec4(materialColor.rgb.mul(lamps(u).wet.mul(damp).mul(dark).oneMinus()), materialColor.a);
    }),
    glow: lazy(environment, (u) => {
      const { wet, heads, windows, on } = lamps(u);
      const light = streetGlow(u, diffuseColor.rgb, soaked ? wet : null, soaked ? puddlesOn(u) : null);
      let sum = materialEmissive.add(leafy ? light.mul(0.15) : light);
      if (glows) {
        const pane = smoothstep(0.42, 0.55, dot(attribute('color', 'vec3').rgb, vec3(0.3, 0.6, 0.1)));
        sum = sum.add(vec3(1, 0.9, 0.72).mul(heads.mul(pane)));
      }
      if (sign) sum = sum.add(diffuseColor.rgb.mul(windows.z).mul(0.75).mul(step(0.5, on)));
      return sum;
    }),
  };
  made.set(key, nodes);
  return nodes;
}

function basicColour(environment, retro) {
  const key = 'basic' + retro;
  if (made.has(key)) return made.get(key);
  const node = lazy(environment, (u) => {
    const nodes = lamps(u);
    const light = vec3(1).toVar();
    If(nodes.on.greaterThan(0.5), () => {
      light.assign(pooled(nodes).mul(0.6));
      Loop(nodes.beamCount, ({ i }) => {
        const source = nodes.beamAt.element(i).toVar();
        If(source.w.greaterThan(0), () => {
          const { away, energy } = beam(
            positionWorld.sub(vec3(0, 1.2 * retro, 0)),
            source,
            nodes.beamAim.element(i).xyz,
          );
          const q = energy
            .div(dot(away, away).add(1))
            .mul(0.4 + 2.2 * retro)
            .toVar();
          light.addAssign(vec3(1, 0.95, 0.86).mul(q.div(q.mul(0.5).add(1))));
        });
      });
      light.assign(nodes.base.add(softened(light)));
    });
    return vec4(materialColor.rgb.mul(light), materialColor.a);
  });
  made.set(key, node);
  return node;
}

export function streetLit(m, kind, environment) {
  const own = m.customProgramCacheKey;
  let variant;
  if (kind === 'basic') {
    const retro = m.userData.envRetro || 0;
    variant = 'basic' + retro;
    m.colorNode ??= basicColour(environment, retro);
  } else {
    const look = {
      damp: m.userData.envWet ?? 0.2,
      leafy: m.alphaTest > 0,
      glows: !!m.userData.envGlow,
      sign: m.userData.envWin === 'sign',
    };
    variant = Object.values(look).join();
    const nodes = litNodes(environment, look);
    m.colorNode ??= nodes.colour;
    m.emissiveNode ??= nodes.glow;
  }
  m.customProgramCacheKey = function () {
    return own.call(this) + ':street:' + variant;
  };
  m.needsUpdate = true;
}
