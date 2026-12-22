import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenList } from '../../js/core/open-list.js';
import { mulberry32 } from '../../js/core/util.js';

test('the route search takes the cheapest step first, and of equal costs the one found first', () => {
  const R = mulberry32(5);
  const open = new OpenList();
  const items = Array.from({ length: 400 }, (_, id) => ({ id, d: Math.floor(R() * 20) }));
  for (const it of items) open.push(it);
  const order = [];
  while (open.size) order.push(open.pop().id);
  const expected = items.toSorted((a, b) => a.d - b.d || a.id - b.id).map((it) => it.id);
  assert.deepEqual(order, expected);
});
