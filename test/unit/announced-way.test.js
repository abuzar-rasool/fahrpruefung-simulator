import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { P } from '../../js/sim/player.js';
import { updatePlayerNav } from '../../js/sim/traffic.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';

const PER_CITY = 150;
const SPEED = 7;
const BEFORE = 6;

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);
const isOpen = (c) => !c.bike && !c.closed && !c.lead && !c.appr;

function straightOnInsteadOfTurning() {
  return MAP.nodeList
    .filter(({ type }) => ['light', 'prio', 'rvl'].includes(type))
    .flatMap((n) => n.conns)
    .filter((c) => c.turn === 'straight' && isOpen(c) && c.in.lane[c.inIdx].len > 15)
    .flatMap((c) =>
      c.node.connMap[c.in.id].filter((o) => isOpen(o) && o.turn !== 'straight').map((announced) => [c, announced]),
    );
}

function takenForTurning(c, announced) {
  const from = c.in.lane[c.inIdx];
  putCar(c.in, c.inIdx, BEFORE, SPEED);
  P.ind = 0;
  for (let s = -BEFORE; s < c.poly.len / 2; s += SPEED * DT) {
    if (s <= 0) moveTo(from, from.len + s, SPEED);
    else moveTo(c.poly, s, SPEED);
    P.wantOut = announced.node.id + '>' + announced.out.id;
    updatePlayerNav(P);
    if (P.conn === announced) return true;
  }
  return false;
}

test('in every city, who goes straight on without a signal is not taken for turning, also when a turn was announced', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const ways = evenly(straightOnInsteadOfTurning(), PER_CITY);
    assert.ok(ways.length > 50, id);
    const wrong = ways.filter(([c, announced]) => takenForTurning(c, announced));
    assert.deepEqual(
      wrong.map(([c, announced]) => `${c.id} taken for ${announced.id}`),
      [],
      id,
    );
  }
});
