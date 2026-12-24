import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { contactTime } from '../../js/sim/contact.js';
import { TR, mkVeh, mustWait, setPose } from '../../js/sim/traffic.js';
import { DT, useTown } from '../helpers/district.js';

const carsOn = (c) =>
  Array.from({ length: Math.ceil(c.poly.len * 2) + 1 }, (_, i) => {
    const v = mkVeh('car');
    Object.assign(v, { conn: c, jn: c.node, poly: c.poly, s: Math.min(i / 2, c.poly.len), len: 4.5, wid: 2 });
    setPose(v);
    return v;
  });
const halves = (into, out) => into.in === out.out && !into.in.oneway && into.out.oneway && out.in.oneway;
const demoWaits = (c) => mustWait({ isGhost: true, v: 3, len: 4.3, waitT: 0, stopped: true }, c.node, c, 3, DT, false);
function waitForGreen(c) {
  Object.assign(TR, { time: 0, player: null, peds: [], veh: [] });
  while (demoWaits(c) && TR.time < 200) TR.time++;
  return !demoWaits(c);
}

test('where a street splits into two halves, the demo car waits until no turning car can touch it any more', () => {
  for (const { id } of CITIES) {
    useTown(id);
    let places = 0;
    for (const { conns = [] } of MAP.nodeList)
      for (const [own, other] of conns.flatMap((a) => conns.map((b) => [a, b]))) {
        if (own.bike || other.bike || !(halves(own, other) || halves(other, own))) continue;
        const demo = carsOn(own);
        const touching = carsOn(other).filter((v) => demo.some((w) => contactTime(v, w) < Infinity));
        if (!touching.length) continue;
        places++;
        assert.ok(waitForGreen(own), `${id}: ${own.id} alone`);
        for (const v of touching) {
          TR.veh = [v];
          assert.equal(demoWaits(own), 2, `${id}: ${own.id} beside ${other.id}, ${v.s.toFixed(1)} m on its way`);
        }
      }
    assert.ok(places, `${id}: ${places} places`);
  }
});
