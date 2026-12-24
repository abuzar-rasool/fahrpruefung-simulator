import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP, START, buildMap, setCityGraph } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { enoughPlaces } from '../../js/core/topic-round.js';
import { CITIES, CITY_BY_ID } from '../../js/data/cities.js';
import { JUNCTIONS } from '../../js/data/hotspots.js';
import { PLACE_CITIES, PLACES } from '../../js/data/places.js';
import { TOPICS } from '../../js/data/topics.js';
import { practiceStart } from '../../js/sim/place-spots.js';
import { placesFor } from '../../js/sim/topic-places.js';
import { startIn } from '../../js/ui/area-map.js';
import { practiceJunctions, useFacts } from '../../js/ui/hotspots.js';
import { choiceListHtml, choicesIn } from '../../js/ui/start-screen.js';
import { rememberStop } from '../../js/ui/last-stop.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { openFacts } from '../../tools/facts_files.js';

Object.defineProperty(globalThis, 'localStorage', { value: { setItem() {}, getItem: () => null }, configurable: true });
const folder = (id) => path.join(import.meta.dirname, '..', '..', 'public', 'towns', id, 'v1');

function openPack(id) {
  const graph = JSON.parse(fs.readFileSync(path.join(folder(id), 'graph.json'), 'utf8'));
  setCityGraph(graph);
  const cityOnly = CITY_BY_ID[id].profile === 'district';
  Object.assign(MAP, { town: id, city: true, cityOnly, seed: 7, built: false, builtKey: null, world: null });
  buildMap();
  useFacts(openFacts(folder(id), graph));
}

const topicsFrom = (start) => TOPICS.map(({ id }) => id).filter((id) => enoughPlaces(placesFor(MAP, id, start)));
const practicePlace = (city, pack) => {
  const choices = choicesIn(city, 'practice');
  return choices.length > 1 ? choices.find((place) => place.pack === pack) : startIn(city);
};

for (const { id: pack, city } of CITIES)
  test(`the start screen offers every topic and every junction of the map ${pack} to practise`, () => {
    const place = practicePlace(city, pack);
    assert.equal(place?.pack, pack);
    openPack(pack);
    const offered = topicsFrom(practiceStart(place));
    for (const topic of topicsFrom(START)) assert.ok(offered.includes(topic), topic);
    assert.equal(practiceJunctions().length, JUNCTIONS[pack].length);
  });

test('only a city with several small maps asks for a place to practise, each with its own name', () => {
  for (const { id } of PLACE_CITIES) {
    const packs = CITIES.filter(({ city }) => city === id);
    assert.equal(choicesIn(id, 'practice').length, packs.length, id);
  }
  const html = choiceListHtml('frankfurt', 'practice');
  for (const name of ['Innenstadt', 'City centre', 'TÜV Kalbach', 'Rebstock']) assert.ok(html.includes(name), name);
});

test('practising on a small map does not change where the last free drive ended', () => {
  openPack('offenbach');
  const place = PLACES.find(({ id }) => id === 'offenbach-start');
  const { edge, s } = practiceStart(place);
  const { x, z } = MAP.edges[edge].poly.at(s);
  const stops = { offenbach: { pack: 'rhein-main', version: 1, at: [1, 2, 3] } };
  Object.assign(SIM, { mode: 'free' });
  Object.assign(SIM.opt, { stops });
  Object.assign(EX, { roam: true });
  Object.assign(P, { x, z, h: 0 });
  rememberStop();
  assert.equal(SIM.opt.stops, stops);
});
