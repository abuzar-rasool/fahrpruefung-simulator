import {
  Fn,
  agxToneMapping,
  clamp,
  dot,
  exp2,
  float,
  log,
  mat3,
  max,
  min,
  mix,
  smoothstep,
  toneMappingExposure,
  vec3,
} from 'three/tsl';
import { LOOK, UNTONE } from './tone.js';

export const untoned = Fn(([shown]) => {
  const { luma, curve, from, range, wide, film, light } = UNTONE;
  const k = 1 - LOOK.contrast;
  const flat = max(shown, 0)
    .mul((4 * LOOK.contrast) / 1.05)
    .add(k * k)
    .sqrt()
    .sub(k)
    .div(2 * LOOK.contrast)
    .toVar();
  const grey = vec3(dot(flat, vec3(...luma)));
  const calm = max(mix(grey, flat, 1 / LOOK.saturation), 0);
  const y = clamp(mat3(film).mul(max(mat3(wide).mul(calm), 0).pow(1 / 2.2)), 0, 0.97).toVar();
  const x = y
    .mul(curve[3])
    .add(curve[2])
    .mul(y)
    .add(curve[1])
    .mul(y)
    .add(curve[0])
    .add(log(y.add(0.006)).mul(curve[4]))
    .add(log(float(1.01).sub(y)).mul(curve[5]));
  return max(mat3(light).mul(exp2(x.mul(range).add(from))), 0).div(toneMappingExposure);
});

export const streetTone = ({ saturation, contrast, lampFrom, lampTo }) =>
  Fn(
    ([color, exposure]) => {
      const light = vec3(color).mul(exposure).toVar();
      const agx = agxToneMapping(color, exposure).toVar();
      const grey = dot(agx, vec3(0.2126, 0.7152, 0.0722));
      const strong = max(mix(vec3(grey), agx, saturation), 0);
      const toned = strong
        .mul(strong.mul(contrast).add(1 - contrast))
        .mul(1.05)
        .clamp(0, 1);
      const peak = max(light.r, max(light.g, light.b));
      const low = min(light.r, min(light.g, light.b));
      const lamp = smoothstep(lampFrom, lampTo, low.div(max(peak, 0.0001)).oneMinus()).mul(
        smoothstep(0.45, 0.85, peak),
      );
      return mix(toned, min(light, 1), lamp);
    },
    { color: 'vec3', exposure: 'float', return: 'vec3' },
  );
