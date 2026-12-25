import test from 'node:test';
import assert from 'node:assert/strict';
import { hyp } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { layOut, openPack } from '../../tools/city_check.js';
import { compareWithModel, describeLimit, pageOf } from '../../tools/city_pictures.js';
import { packDir } from '../../tools/city_sources.js';
import { spotsOf } from '../../tools/city_spots.js';
import { pointAt } from '../../js/core/geo.js';
import { PLACES } from '../../js/data/places.js';
import { startDirections } from '../../js/sim/roam.js';

const MODEL = { menu: 4, download: 20, picture: 10, memory: 200 };

test('a city may need at most one and a half times as much as the model city', () => {
  assert.ok(compareWithModel({ menu: 6, download: 30, picture: 15, memory: 300 }, MODEL).every(({ ok }) => ok));
  const [menu, download, picture, memory] = compareWithModel(
    { menu: 6.1, download: 12, picture: 16, memory: 301 },
    MODEL,
  );
  assert.deepEqual([menu.ok, download.ok, picture.ok, memory.ok], [false, true, false, false]);
  assert.match(describeLimit(menu), /^TOO MUCH .*6\.1 s, at most 6\.0/);
});

test('the page shows every picture and every fault, and no name can add code to it', () => {
  const page = pageOf({
    id: 'ulm',
    spots: [{ name: 'bridge', street: '<b>Weg', address: '?at=1_2_3', pictures: [{ look: 'day', file: '1-day.jpg' }] }],
    limits: compareWithModel(MODEL, MODEL),
    errors: ['broken'],
    lines: ['ulm: ready'],
  });
  for (const part of ['ulm: ready', 'src="1-day.jpg"', '&lt;b&gt;Weg', 'Error in the game: broken'])
    assert.ok(page.includes(part), part);
  assert.ok(!page.includes('<b>'));
});

test('the pictures of each large city show different places on its streets', () => {
  for (const { id } of CITIES.filter(({ profile }) => profile !== 'district')) {
    const pack = openPack(packDir(id));
    const M = layOut(pack);
    const spots = spotsOf(M, pack);
    assert.ok(spots.length >= 6, `${id} has ${spots.length} places`);
    assert.equal(new Set(spots.map(({ name }) => name)).size, spots.length);
    for (const { name, x, z } of spots)
      assert.ok(
        M.edgeList.some(
          (e) => hyp(e.poly.at(e.poly.project(x, z).s).x - x, e.poly.at(e.poly.project(x, z).s).z - z) < 2,
        ),
        `${id}: ${name}`,
      );
  }
});

test('the picture of a tram, a fast road and a start shows what its name says', () => {
  const seen = new Set();
  for (const { id } of CITIES) {
    const pack = openPack(packDir(id));
    const M = layOut(pack);
    for (const { name, x, z } of spotsOf(M, pack)) {
      const street = M.edgeList.find((e) => e.poly.project(x, z).dist < 2 && startDirections(M, e).length);
      assert.ok(street, `${id}: no drive can begin at ${name}`);
      seen.add(name);
      if (name === 'fast road') assert.ok(street.limit >= 70, `${id}: ${street.limit} km/h`);
      if (name === 'tram')
        assert.ok(
          pack.graph.tram.some((line) => line.some((at, i) => i % 2 === 0 && hyp(at - x, line[i + 1] - z) < 60)),
          `${id}: no tracks at the tram picture`,
        );
      const centre = PLACES.find((place) => place.en === name && place.testCentre);
      if (centre) {
        const at = pointAt(pack.graph.geo, centre.at);
        assert.ok(hyp(at.x - x, at.z - z) < 150, `${id}: ${name} is ${Math.round(hyp(at.x - x, at.z - z))} m away`);
      }
    }
  }
  assert.ok(seen.has('tram') && seen.has('fast road'));
});
