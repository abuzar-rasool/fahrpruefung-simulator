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

test('the order also holds while the search goes on adding steps', () => {
  const random = mulberry32(5);
  const open = new OpenList();
  const waiting = [];
  for (let i = 0; i < 2000; i++) {
    if (random() < 0.6 || !waiting.length) {
      const d = Math.floor(random() * 40);
      open.push(i, d);
      waiting.push({ i, d });
      continue;
    }
    waiting.sort((a, b) => a.d - b.d || a.i - b.i);
    const next = waiting.shift();
    assert.equal(open.pop(), next.i);
    assert.equal(open.d, next.d);
    assert.equal(open.size, waiting.length);
  }
});
