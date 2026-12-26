import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { MAP, START, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { pointAt } from '../../js/core/geo.js';
import { mapVersion } from '../../js/core/place-maps.js';
import { hyp } from '../../js/core/util.js';
import { SIM } from '../../js/core/state.js';
import { CITIES, CITY_BY_ID, WORLD_BY_ID } from '../../js/data/cities.js';
import { EXAM_AREAS } from '../../js/data/exam-areas.js';
import { AREA_BY_ID, PLACES, PLACE_BY_ID, PLACE_CITIES, PLACE_CITY_BY_ID } from '../../js/data/places.js';
import { STATES } from '../../js/data/town-names.js';
import { centresIn, citiesFor, examArea, pointOn, startIn, streetElsewhere, streetsOf } from '../../js/ui/area-map.js';
import { placeSpot, practiceStart } from '../../js/sim/place-spots.js';
import { roamFromStart, roamSpot } from '../../js/sim/roam.js';
import {
  CITY_PICK,
  MORE_LINES,
  MORE_PLACES,
  cityPickForTown,
  cityPickOf,
  placeName,
  placePic,
} from '../../js/ui/places.js';
import { cityAndPart, placeChange, placeWatch } from '../../js/ui/place-name.js';
import { readablePins } from '../../js/ui/spot-map.js';
import { lastStop } from '../../js/ui/last-stop.js';
import { asideText, cityListHtml, firstCentre, goText, startsWhereStopped } from '../../js/ui/start-screen.js';

const HTML = readFileSync(new URL('../../drive.html', import.meta.url), 'utf8');
const graphOf = (pack) =>
  JSON.parse(
    readFileSync(
      new URL(`../../public/towns/${pack}/v${CITY_BY_ID[pack].version}/graph.json`, import.meta.url),
      'utf8',
    ),
  );
const ids = (list) => list.map(({ id }) => id);

function openPack(pack) {
  const graph = graphOf(pack);
  setCityGraph(graph);
  Object.assign(MAP, { town: pack, city: true, cityOnly: !graph.areas, built: false, builtKey: null });
  assert.ok(buildPieceMap(7));
}

test('every place is complete in both languages and belongs to a known city, area and pack', () => {
  assert.equal(new Set(ids(PLACES)).size, PLACES.length);
  for (const city of PLACE_CITIES) {
    assert.ok(AREA_BY_ID[city.area], city.id);
    assert.ok(STATES[city.state], city.id);
    for (const key of ['shortDe', 'shortEn', 'de', 'en']) assert.ok(city[key], city.id + ' ' + key);
  }
  for (const place of PLACES) {
    assert.match(place.id, /^[a-z0-9-]+$/);
    assert.ok(PLACE_CITY_BY_ID[place.city], place.id);
    if (place.pack) assert.equal(CITY_BY_ID[place.pack]?.city, place.city, place.id);
    else assert.ok(WORLD_BY_ID[PLACE_CITY_BY_ID[place.city].area], place.id + ' has neither a pack nor a joined map');
    assert.equal(typeof place.testCentre, 'boolean', place.id);
    for (const key of place.testCentre ? ['de', 'en', 'lineDe', 'lineEn'] : ['de', 'en'])
      assert.ok(place[key], place.id + ' ' + key);
  }
  for (const { id } of CITIES)
    assert.ok(
      PLACES.some(({ pack }) => pack === id),
      id + ' has no place to start',
    );
});

for (const { id: pack } of CITIES)
  test(`every place in ${pack} puts the car on a street next to it`, () => {
    openPack(pack);
    for (const place of PLACES.filter((p) => p.pack === pack)) {
      const spot = placeSpot(place);
      assert.ok(spot?.edgeId, place.id);
      const { geo } = graphOf(pack);
      const x = (place.at[1] - geo[1]) * Math.cos((geo[0] * Math.PI) / 180) * 111320 + geo[2];
      const z = -(place.at[0] - geo[0]) * 110540 + geo[3];
      assert.ok(hyp(spot.x - x, spot.z - z) < 120, `${place.id} is ${Math.round(hyp(spot.x - x, spot.z - z))} m away`);
      const near = practiceStart(place);
      assert.ok(MAP.edges[near.edge], place.id);
      if (place.testCentre) assert.equal(near, START, place.id + ' practises around the test centre');
    }
  });

test('a second start in the same city moves the exercises there', () => {
  openPack('offenbach');
  const centre = practiceStart(PLACE_BY_ID['offenbach-start']);
  assert.notEqual(centre, START);
  assert.ok(MAP.edges[centre.edge]);
  assert.equal(practiceStart(PLACE_BY_ID['tuev-kalbach']), START, 'a place of another pack changes nothing here');
  assert.deepEqual(placeSpot(PLACE_BY_ID['tuev-kalbach']), roamFromStart(MAP, START));
});

test('a street clicked in another city is the same street once that city is loaded', () => {
  openPack('offenbach');
  const place = PLACE_BY_ID['frankfurt-start'];
  const graph = graphOf(place.pack);
  const on = pointOn(place.city, place.at);
  const own = pointAt(graph.geo, place.at);
  const picked = streetElsewhere(streetsOf(graph, { x: on.x - own.x, z: on.z - own.z }, place.pack), on.x, on.z);
  assert.deepEqual([picked.pack, picked.de], ['frankfurt', 'Barckhausstraße']);
  openPack(place.pack);
  const spot = roamSpot(MAP, picked.at[0], picked.at[1]);
  assert.match(spot.de, /^Barckhausstraße/);
  assert.ok(hyp(spot.x - own.x, spot.z - own.z) < 30);
});

test('every city has one calm start for free roam and at least one test centre with its area', () => {
  for (const { id } of citiesFor('exam')) {
    const start = startIn(id);
    assert.equal(start.testCentre, false, id);
    assert.equal(PLACES.filter((place) => place.city === id && place.start).length, 1, id);
    openPack(start.pack);
    const { edgeId, turnable } = placeSpot(start);
    assert.equal(MAP.edges[edgeId].kind, 'zone', id + ' starts in a 30 zone');
    assert.ok(turnable, id);
    assert.ok(centresIn(id).length, id);
    for (const centre of centresIn(id)) {
      assert.ok(EXAM_AREAS[centre.id]?.length > 5, centre.id);
      const { x, z } = pointOn(id, centre.at);
      const area = examArea(centre);
      const side = area.map((a, i) => {
        const b = area[(i + 1) % area.length];
        return Math.sign((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x));
      });
      assert.equal(new Set(side).size, 1, centre.id + ' lies in its own area');
    }
  }
});

test('the mock test starts at the last test centre of the city, or at its first', () => {
  assert.equal(firstCentre('offenbach', 'offenbach-start').id, 'tuev-offenbach');
  assert.equal(firstCentre('frankfurt', 'frankfurt-start').id, 'tuev-kalbach');
  assert.equal(firstCentre('frankfurt', 'rebstock').id, 'tuev-kalbach', 'a place without a test centre');
  assert.equal(firstCentre('frankfurt', 'tuev-offenbach').id, 'tuev-kalbach');
  const second = { ...PLACE_BY_ID['tuev-kalbach'], id: 'second-centre' };
  PLACES.push(second);
  assert.equal(firstCentre('frankfurt', second.id), second);
  assert.equal(firstCentre('frankfurt', 'frankfurt-start').id, 'tuev-kalbach');
  PLACES.pop();
});

test('free roam goes on where the last one ended, as long as that map still exists', () => {
  const stop = { pack: 'rhein-main', version: mapVersion('rhein-main'), at: [120, -40, 90] };
  assert.equal(lastStop('frankfurt', { frankfurt: stop }), stop);
  assert.equal(lastStop('offenbach', { frankfurt: stop }), null);
  for (const broken of [
    { ...stop, version: 0 },
    { ...stop, pack: 'gone' },
    { ...stop, pack: 'frankfurt-kalbach' },
    { ...stop, at: [1, 2] },
    { ...stop, at: ['1', 2, 3] },
  ])
    assert.equal(lastStop('frankfurt', { frankfurt: broken }), null);
  for (const stops of [undefined, null, {}]) assert.equal(lastStop('frankfurt', stops), null);
  const keep = SIM.opt.stops;
  SIM.opt.stops = { frankfurt: stop };
  assert.equal(startsWhereStopped({ purpose: 'roam', fromPause: false, city: 'frankfurt' }), stop);
  assert.equal(
    startsWhereStopped({ purpose: 'roam', fromPause: true, city: 'frankfurt' }),
    null,
    'the car is there now',
  );
  assert.equal(startsWhereStopped({ purpose: 'exam', fromPause: false, city: 'frankfurt' }), null);
  SIM.opt.stops = keep;
});

test('the city button only chooses a city: no drive, no test centre and no street', () => {
  const pick = { step: 'city', purpose: 'city', city: 'bamberg', more: '', town: null };
  assert.deepEqual(goText(pick), ['Bamberg wählen', 'Choose Bamberg']);
  assert.deepEqual(goText({ ...pick, more: 'dorf' }), ['Diesen Ort wählen', 'Choose this place']);
  assert.equal(asideText(pick), null);
  assert.deepEqual(asideText({ ...pick, purpose: 'roam' }), ['Startort selbst wählen', 'Choose where to start']);
  assert.equal(startsWhereStopped(pick), null);
  assert.deepEqual(ids(citiesFor('city')), ids(citiesFor('roam')));
});

test('the list names cities, not test centres, and folds the other towns away', () => {
  const html = cityListHtml(citiesFor('roam'), 'frankfurt');
  assert.ok(html.indexOf('city:frankfurt') < html.indexOf('city:offenbach'));
  assert.ok(!html.slice(0, html.indexOf('<details')).includes('TÜV'));
  assert.match(html, /<details class="fold" id="startMore"><summary>/);
  const folded = html.slice(html.indexOf('<details'));
  for (const key of MORE_PLACES) assert.ok(folded.includes(`data-start="more:${key}"`), key);
});

test('no fixed sentence of the start screen or the home screen names a city', () => {
  const read = (file) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
  const start = HTML.slice(HTML.indexOf('id="start"'), HTML.indexOf('id="settings"'));
  const menu = HTML.slice(HTML.indexOf('id="menu"'), HTML.indexOf('id="start"'));
  for (const text of [start, menu, read('js/ui/start-screen.js'), read('js/ui/home.js'), read('js/ui/germany-map.js')])
    for (const { shortDe } of PLACE_CITIES) assert.ok(!text.includes(shortDe), shortDe);
});

test('every town of the list has a name, a line and a picture', () => {
  for (const city of CITIES) {
    assert.equal(cityPickOf(city.pick)?.id, city.id);
    assert.equal(cityPickForTown(city.id, true), city.pick);
    assert.equal(cityPickForTown(city.id, false), null);
  }
  for (const key of [...MORE_PLACES, ...CITIES.map((c) => c.pick)]) {
    assert.equal(placeName(key).filter(Boolean).length, 2, key);
    assert.match(placePic(key), /^\.\/brand\/place-[a-z-]+\.webp$/);
    assert.ok(existsSync(new URL('../../public/' + placePic(key), import.meta.url)), 'picture missing for ' + key);
  }
  for (const key of MORE_PLACES) assert.equal(MORE_LINES[key].filter(Boolean).length, 2, key);
  assert.equal(placePic('auto'), './brand/place-klein.webp');
  assert.equal(placePic(CITY_PICK), './brand/place-offenbach.webp');
});

test('the place name appears once a new district or city is really reached', () => {
  const watch = placeWatch();
  const at = (t, city, part) => placeChange(watch, { city, part }, t);
  assert.equal(at(0, 'offenbach', 'Bieber'), null, 'not at the start of a drive');
  assert.equal(at(5, 'offenbach', null), null, 'not while it is unclear');
  assert.equal(at(6, 'offenbach', 'Tempelsee'), null);
  assert.equal(at(7, 'offenbach', 'Bieber'), null, 'not when the car only touches the border');
  assert.equal(at(9, 'offenbach', 'Bieber'), null);
  assert.equal(at(10, 'offenbach', 'Tempelsee'), null);
  assert.deepEqual(at(11.6, 'offenbach', 'Tempelsee'), { main: 'part', city: 'offenbach', part: 'Tempelsee' });
  assert.equal(watch.until, 14.6);
  assert.equal(at(12, 'offenbach', 'Tempelsee'), null, 'only once');
  at(20, 'offenbach', '');
  assert.equal(at(22, 'offenbach', ''), null, 'leaving the last district shows nothing');
  at(30, 'frankfurt', 'Oberrad');
  assert.deepEqual(at(31.6, 'frankfurt', 'Oberrad'), { main: 'city', city: 'frankfurt', part: 'Oberrad' });
  assert.equal(at(1, 'frankfurt', 'Oberrad'), null, 'a new drive starts quietly');
});

test('a district can name its own city, so one map can hold several', () => {
  const town = {
    areas: [
      ['Oberrad', 0, 0, 'frankfurt'],
      ['Kaiserlei', 4000, 0],
    ],
  };
  assert.deepEqual(cityAndPart(town, 'offenbach', 0, 0), { city: 'frankfurt', part: 'Oberrad' });
  assert.deepEqual(cityAndPart(town, 'offenbach', 4000, 0), { city: 'offenbach', part: 'Kaiserlei' });
  assert.equal(cityAndPart({}, 'frankfurt', 0, 0).city, 'frankfurt');
});

test('the game page has a calm home screen without required prep steps, the calibration controls and drivable moods', () => {
  for (const id of [
    'bTown',
    'townName',
    'bContinue',
    'bRoam',
    'bExam',
    'bPractice',
    'bLesson',
    'spotGoBtn',
    'startList',
    'startMap',
    'startHints',
    'bStartGo',
    'placeName',
    'instr',
    'hint',
    'speed',
    'limit',
    'consent',
    'bObCal',
    'bObRecenter',
    'bObFast',
    'bObLoadNoCam',
    'bObPrevNoCam',
    'repSummary',
    'bAgain',
    'bMenu2',
    'oFb',
  ])
    assert.ok(HTML.includes(`id="${id}"`), 'missing #' + id);
  for (const id of ['nav', 'lessonBar', 'mapbox', 'minimap', 'score', 'mood', 'modeBadge', 'guideToggle', 'chip'])
    assert.ok(!HTML.includes(`id="${id}"`), 'the drive shows each fact once, without #' + id);
  assert.ok(!HTML.includes('id="pathBox"'), 'required mock test prep strip should be removed from home');
  assert.ok(!HTML.includes('id="practice"'), 'redundant #practice modal should be removed');
  assert.ok(!HTML.includes('id="bRandomTown"'), 'random town shuffle should not clutter home');
  const timeSelect = HTML.match(/<select id="oTime">[\s\S]*?<\/select>/)?.[0] || '';
  const weatherSelect = HTML.match(/<select id="oWeather">[\s\S]*?<\/select>/)?.[0] || '';
  assert.ok(timeSelect.includes('value="tag"') && timeSelect.includes('value="abend"'));
  assert.ok(timeSelect.includes('value="nacht"') && !timeSelect.includes('daemmerung'));
  assert.ok(weatherSelect.includes('value="klar"') && weatherSelect.includes('value="bewoelkt"'));
  assert.ok(!weatherSelect.includes('regen') && !weatherSelect.includes('nebel'));
});

test('a name on the map stands whole and beside its own point, or point and name are both left out', () => {
  const [w, h] = [600, 400];
  const inside = (x, y) => x > 0 && y > 0 && x < w && y < h;
  const pin = (id, x, y, chosen = false) => ({ id, x, y, chosen, r: chosen ? 9 : 6, half: 40, text: id });
  const ids = (pins) => pins.map(({ id }) => id).toSorted();
  const boxOf = ({ textX, textY, half }) => [textX - half, textY - 7.5, textX + half, textY + 7.5];
  const place = (...pins) => {
    const drawn = readablePins(pins, inside);
    const boxes = drawn.filter(({ text }) => text).map(boxOf);
    boxes.forEach(([left, top, right, bottom], i) => {
      assert.ok(inside(left, top) && inside(right, bottom), 'the whole name is in the picture');
      for (const { x, y } of drawn) assert.ok(x < left || x > right || y < top || y > bottom, 'no name on a point');
      for (const other of boxes.slice(i + 1))
        assert.ok(right < other[0] || left > other[2] || bottom < other[1] || top > other[3], 'no name on a name');
    });
    return drawn;
  };
  assert.deepEqual(ids(place(pin('in', 300, 200, true), pin('left', -1, 200), pin('low', 300, 401))), ['in']);
  assert.ok(place(pin('right', 590, 200))[0].textX < 590, 'the name moves to the side with room');
  assert.deepEqual(place(pin('corner', 300, 3)), [], 'half a name is no name');
  assert.deepEqual(ids(place(pin('a', 300, 200), pin('b', 340, 200, true), pin('c', 260, 200))), ['a', 'b', 'c']);
  assert.deepEqual(ids(place(pin('a', 300, 200), pin('b', 303, 200, true))), ['b'], 'the chosen one comes first');
  const [wide] = readablePins([{ ...pin('wide', 300, 200, true), half: 400 }], inside);
  assert.deepEqual([wide.x, wide.text], [300, ''], 'the chosen point stays without room for its name');
});
