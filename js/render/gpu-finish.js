import { HalfFloatType, RenderPipeline, RenderTarget, Vector2, Vector3, Vector4 } from 'three/webgpu';
import {
  Fn,
  If,
  dot,
  exp,
  float,
  length,
  max,
  min,
  mix,
  rtt,
  screenSize,
  screenUV,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { GLOW_FROM } from './tone.js';

export const richPicture = (graphics) => graphics < 2;

const SPREAD = 4.5;
const TAPS = 9;

function brightParts(colour) {
  const reach = screenSize.reciprocal().mul(0.25);
  const corner = (x, y) => {
    const light = colour.sample(uv().add(reach.mul(vec2(x, y)))).rgb;
    return light.mul(smoothstep(GLOW_FROM, GLOW_FROM + 0.01, dot(light, vec3(0.2126, 0.7152, 0.0722))));
  };
  const sum = corner(-1, -1).add(corner(1, -1)).add(corner(-1, 1)).add(corner(1, 1));
  return rtt(vec4(sum.mul(0.25), 1), null, null, { depthBuffer: false, resolutionScale: 0.25 });
}

function blurred(source, x, y) {
  const gap = screenSize.reciprocal().mul(vec2(x, y));
  let sum = vec3(0);
  let total = 0;
  for (let i = -TAPS; i <= TAPS; i++) {
    const weight = Math.exp(-0.5 * (i / SPREAD) ** 2);
    sum = sum.add(source.sample(uv().add(gap.mul(i))).rgb.mul(weight));
    total += weight;
  }
  return rtt(vec4(sum.div(total), 1), null, null, { depthBuffer: false, resolutionScale: 0.125 });
}

export function finishedPicture(renderer) {
  const target = new RenderTarget(1, 1, {
    type: HalfFloatType,
    samples: renderer.samples,
    storeMultisampledColorBuffer: false,
    storeMultisampledDepthBuffer: false,
  });
  const size = new Vector2();
  const fit = () => {
    renderer.getDrawingBufferSize(size);
    target.setSize(size.x, size.y);
    return target;
  };
  const colour = texture(target.texture, screenUV);
  const bright = brightParts(colour);
  const halo = blurred(blurred(bright, 1, 0), 0, 1);
  const strength = uniform(0.2);
  const glow = bright.rgb.mul(0.6).add(halo.rgb.mul(1.5)).mul(strength);
  const step = screenSize.reciprocal().toVar();
  const c = colour.rgb.toVar();
  const n = colour.sample(screenUV.add(vec2(0, step.y))).rgb;
  const s = colour.sample(screenUV.sub(vec2(0, step.y))).rgb;
  const e = colour.sample(screenUV.add(vec2(step.x, 0))).rgb;
  const w = colour.sample(screenUV.sub(vec2(step.x, 0))).rgb;
  const mn = min(c, min(min(n, s), min(e, w)));
  const mx = max(c, max(max(n, s), max(e, w)));
  const avg = n.add(s).add(e).add(w).mul(0.25);
  const damp = float(1).div(mx.sub(mn).add(0.28)).clamp(0, 1);
  const sharp = c.add(c.sub(avg).mul(damp).mul(0.28)).clamp(mn.mul(0.94), mx.mul(1.06)).toVar();
  const sunScreen = uniform(new Vector4(0.5, 0.2, 0, 1.6));
  const sunTint = uniform(new Vector3(1, 0.9, 0.72));
  const glare = Fn(() => {
    const light = vec3(0).toVar();
    If(sunScreen.z.greaterThan(0), () => {
      const away = screenUV.sub(sunScreen.xy).mul(vec2(sunScreen.w, 1)).toVar();
      const far = length(away);
      const veil = exp(far.mul(-2.8))
        .mul(0.2)
        .add(exp(far.mul(-10)).mul(0.28));
      const streak = exp(away.y.abs().mul(-22))
        .mul(exp(away.x.abs().mul(-2.4)))
        .mul(0.12);
      light.assign(sunTint.mul(veil.add(streak)).mul(sunScreen.z));
    });
    return light;
  })();
  const graded = (picture) => {
    const lit = picture.toVar();
    const lum = dot(lit, vec3(0.2126, 0.7152, 0.0722));
    const shadowW = smoothstep(0.02, 0.3, lum).oneMinus();
    const hiW = smoothstep(0.35, 1.15, lum);
    const split = mix(vec3(1), vec3(0.94, 0.98, 1.06), shadowW.mul(0.7)).mul(
      mix(vec3(1), vec3(1.04, 1.01, 0.95), hiW.mul(0.65)),
    );
    const edge = length(screenUV.sub(0.5).mul(vec2(1.15, 1)));
    const vignette = mix(float(1), smoothstep(0.95, 0.36, edge), 0.16);
    return new RenderPipeline(renderer, vec4(lit.mul(split).mul(vignette), 1));
  };
  const day = graded(sharp.add(glare));
  const night = graded(sharp.add(glow));
  const plain = new RenderPipeline(renderer, colour);
  return { fit, day, night, plain, strength, sunScreen, sunTint };
}
