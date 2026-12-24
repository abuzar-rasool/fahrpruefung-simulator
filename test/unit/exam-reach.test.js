import test from 'node:test';
import assert from 'node:assert/strict';
import { reach, roadNet } from '../../js/core/exam-route.js';
import { MAP } from '../../js/core/map.js';
import { useTown } from '../helpers/district.js';

test('one search from many places finds the same nearest way as one search from each place', () => {
  useTown('frankfurt-rebstock');
  const net = roadNet(MAP);
  const places = net.edges.map((_, k) => k * 2).filter((k) => k % 14 === 0);
  const cost = (link) => (link.c.out.kind === 'ramp' ? Infinity : link.secs);
  const together = reach(net, places, { cost, back: true });
  const each = places.map((k) => reach(net, k, { cost, back: true }));
  assert.ok(places.length > 5);
  for (const what of ['dist', 'secs'])
    for (let k = 0; k < net.out.length; k++)
      assert.equal(together[what][k], Math.min(...each.map((tree) => tree[what][k])), `${what} of ${k}`);
});
