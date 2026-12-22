import { Fn, agxToneMapping, dot, max, min, mix, smoothstep, vec3 } from 'three/tsl';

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
