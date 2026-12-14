import test from 'node:test';
import assert from 'node:assert/strict';
import { stationEntrances } from '../../tools/city_places.js';

test('station signs use mapped entrances and stable station ids regardless of input order', () => {
  const node = (id, lat, tags) => ({ id, lat, lon: 0, type: 'node', tags });
  const entrance = { railway: 'subway_entrance' };
  const rows = [
    node(4, 3, entrance),
    node(9, 4, { railway: 'station', name: 'North' }),
    node(8, 2, { railway: 'halt', name: 'South' }),
    node(2, 9, { ...entrance, name: 'Market' }),
    node(1, 7, { ...entrance, access: 'private' }),
    node(6, 12, entrance),
  ];
  const compile = (nodes) =>
    stationEntrances(
      nodes,
      (x, z) => ({ x, z }),
      (x) => x < 10,
    );
  const expected = compile(rows);
  assert.deepEqual(
    expected.map((p) => [p.id, p.name, p.x]),
    [
      [2, 'Market', 9],
      [4, 'South', 3],
    ],
  );
  assert.deepEqual(compile([...rows.reverse(), rows[0]]), expected);
});
