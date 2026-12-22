import test from 'node:test';
import assert from 'node:assert/strict';
import { Color } from 'three';
import { LOOK, untone } from '../../js/render/tone.js';

const times = (m, v) => [0, 1, 2].map((r) => m[0][r] * v[0] + m[1][r] * v[1] + m[2][r] * v[2]);
const WIDE = [
  [0.6274, 0.0691, 0.0164],
  [0.3293, 0.9195, 0.088],
  [0.0433, 0.0113, 0.8956],
];
const NARROW = [
  [1.6605, -0.1246, -0.0182],
  [-0.5876, 1.1329, -0.1006],
  [-0.0728, -0.0083, 1.1187],
];
const INSET = [
  [0.856627153315983, 0.137318972929847, 0.11189821299995],
  [0.0951212405381588, 0.761241990602591, 0.0767994186031903],
  [0.0482516061458583, 0.101439036467562, 0.811302368396859],
];
const OUTSET = [
  [1.1271005818144368, -0.1413297634984383, -0.14132976349843826],
  [-0.11060664309660323, 1.157823702216272, -0.11060664309660294],
  [-0.016493938717834573, -0.016493938717834257, 1.2519364065950405],
];
const curve = (x) =>
  15.5 * x ** 6 - 40.14 * x ** 5 + 31.96 * x ** 4 - 6.868 * x ** 3 + 0.4298 * x ** 2 + 0.1191 * x - 0.00232;

function streetTone(light, exposure) {
  const wide = times(
    INSET,
    times(
      WIDE,
      light.map((v) => v * exposure),
    ),
  );
  const film = wide.map((v) => curve((Math.log2(Math.max(v, 1e-10)) + 12.47393) / 16.499999));
  const agx = times(
    NARROW,
    times(OUTSET, film).map((v) => Math.max(0, v) ** 2.2),
  );
  const grey = agx[0] * 0.2126 + agx[1] * 0.7152 + agx[2] * 0.0722;
  return agx
    .map((v) => Math.max(0, grey + (v - grey) * LOOK.saturation))
    .map((v) => v * (1 - LOOK.contrast + LOOK.contrast * v) * 1.05);
}

test('sky and fog colours come out of the tone curve as they were chosen', () => {
  for (const hex of [0xcfe2f0, 0x7da7d9, 0x8a8f94, 0xf0c8a0, 0x1a1c2c, 0x30323c])
    for (const exposure of [1.08, 1.25]) {
      const colour = new Color(hex);
      const seen = new Color(...streetTone(untone(colour, exposure).toArray(), exposure));
      const [wanted, got] = [colour, seen].map((c) => c.clone().convertLinearToSRGB().toArray());
      wanted.forEach((v, i) => assert.ok(Math.abs(v - got[i]) < 0.025, `${hex.toString(16)}: ${v} became ${got[i]}`));
    }
});
