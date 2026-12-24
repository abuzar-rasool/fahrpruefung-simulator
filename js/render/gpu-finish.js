import { BlendMode, MaterialBlending, RenderPipeline, Vector3, Vector4 } from 'three/webgpu';
import {
  abs,
  dot,
  exp,
  float,
  length,
  max,
  metalness,
  min,
  mix,
  mrt,
  normalView,
  output,
  pass,
  perspectiveDepthToViewZ,
  roughness,
  screenSize,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export function finishTier({ native, lowEnd, graphics = 0, hasPipeline = true }) {
  if (!native || lowEnd || !hasPipeline || graphics >= 2) return 'off';
  return graphics === 0 ? 'full' : 'lite';
}

export function finishedPicture(renderer, scene, camera, tier = 'full') {
  const full = tier === 'full';
  const pipeline = new RenderPipeline(renderer);
  const drawn = pass(scene, camera, { samples: 4 });
  if (full) {
    const gbuf = mrt({
      output,
      normal: vec4(normalView, 0),
      metalrough: vec4(metalness, roughness, 0, 0),
    });
    const keepOpaque = new BlendMode(MaterialBlending);
    gbuf.setBlendMode('normal', keepOpaque);
    gbuf.setBlendMode('metalrough', keepOpaque);
    drawn.setMRT(gbuf);
  }
  const colour = drawn.getTextureNode('output');
  const glow = bloom(colour, 0.2, 0.52, 1.04);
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
  const ssrMix = uniform(0.35);
  const aoMix = uniform(0.68);
  let base = sharp;
  let corners = null;
  let reflections = null;
  if (full) {
    const depth = drawn.getTextureNode('depth');
    const normal = drawn.getTextureNode('normal');
    const metalrough = drawn.getTextureNode('metalrough');
    const safeRough = metalrough.y.lessThan(0.015).select(float(1), metalrough.y);
    corners = ao(depth, null, camera);
    corners.resolutionScale = 0.5;
    corners.samples.value = 6;
    corners.radius.value = 0.45;
    corners.distanceExponent.value = 1.8;
    corners.scale.value = 1.18;
    corners.thickness.value = 0.45;
    const aoTex = corners.getTextureNode();
    reflections = ssr(colour, depth, normal, {
      roughnessNode: safeRough,
      metalnessNode: metalrough.x,
      reflectNonMetals: true,
      camera,
    });
    reflections.resolutionScale = 0.5;
    reflections.quality.value = 0.26;
    reflections.maxDistance.value = 48;
    reflections.thickness.value = 0.35;
    const viewDist = perspectiveDepthToViewZ(depth, camera.near, camera.far).negate().toVar();
    const aoStep = step.mul(2.5);
    const tapAO = (dx, dy) => {
      const uvAt = screenUV.add(vec2(aoStep.x.mul(dx), aoStep.y.mul(dy)));
      const z = perspectiveDepthToViewZ(depth.sample(uvAt), camera.near, camera.far).negate();
      const weight = exp(abs(z.sub(viewDist)).mul(-1.6));
      return vec2(aoTex.sample(uvAt).r.mul(weight), weight);
    };
    const a0 = vec2(aoTex.r, float(1));
    const aSum = a0.add(tapAO(1, 1)).add(tapAO(-1, 1)).add(tapAO(1, -1)).add(tapAO(-1, -1));
    const smoothAO = aSum.x.div(aSum.y);
    const aoFade = smoothstep(1.2, 2.8, viewDist).mul(smoothstep(95, 35, viewDist));
    const glossMask = smoothstep(0.42, 0.1, safeRough);
    const ssrFade = smoothstep(2.2, 4.2, viewDist).mul(glossMask);
    const occluded = sharp.mul(mix(float(1), smoothAO, aoMix.mul(aoFade)));
    base = mix(occluded, reflections.rgb, reflections.a.mul(ssrMix).mul(ssrFade).clamp(0, 0.58));
  }
  const sunScreen = uniform(new Vector4(0.5, 0.2, 0, 1.6));
  const sunTint = uniform(new Vector3(1, 0.9, 0.72));
  const dSun = screenUV.sub(sunScreen.xy).mul(vec2(sunScreen.w, 1));
  const rSun = length(dSun);
  const veil = exp(rSun.mul(-2.8))
    .mul(0.2)
    .add(exp(rSun.mul(-10)).mul(0.28));
  const streak = exp(dSun.y.abs().mul(-22))
    .mul(exp(dSun.x.abs().mul(-2.4)))
    .mul(0.12);
  const glare = sunTint.mul(veil.add(streak)).mul(sunScreen.z);
  const lit = base.add(glow.rgb).add(glare).toVar();
  const lum = dot(lit, vec3(0.2126, 0.7152, 0.0722));
  const shadowW = smoothstep(0.02, 0.3, lum).oneMinus();
  const hiW = smoothstep(0.35, 1.15, lum);
  const split = mix(vec3(1), vec3(0.94, 0.98, 1.06), shadowW.mul(0.7)).mul(
    mix(vec3(1), vec3(1.04, 1.01, 0.95), hiW.mul(0.65)),
  );
  const edge = length(screenUV.sub(0.5).mul(vec2(1.15, 1)));
  const vignette = mix(float(1), smoothstep(0.95, 0.36, edge), 0.16);
  pipeline.outputNode = vec4(lit.mul(split).mul(vignette), 1);
  const dispose = () => {
    drawn.dispose();
    glow.dispose();
    corners?.dispose();
    reflections?.dispose();
  };
  return { tier, pipeline, strength: glow.strength, ssrMix, aoMix, sunScreen, sunTint, dispose };
}
