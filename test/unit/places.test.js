import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CITIES, CITY_GROUPS } from '../../js/data/cities.js';
import {
  ALL_PLACES,
  CITY_PICK,
  PLACE_GROUPS,
  PLACE_LINES,
  RECOMMENDED_PLACES,
  cityGroupForPick,
  cityPickForTown,
  cityPickOf,
  placeName,
  placePic,
} from '../../js/ui/places.js';

const HTML = readFileSync(new URL('../../drive.html', import.meta.url), 'utf8');

test('recommended places stay focused on real test cities with other areas under more', () => {
  assert.deepEqual(
    PLACE_GROUPS.map((g) => g.id),
    ['recommended', 'more'],
  );
  for (const group of CITY_GROUPS) assert.ok(RECOMMENDED_PLACES.includes(group.defaultPick), group.defaultPick);
  assert.equal(
    RECOMMENDED_PLACES.filter((k) => cityPickOf(k)?.city === 'frankfurt').length,
    1,
    'multi-center city stays one card in recommended places',
  );
  const areas = (city) => CITIES.filter((c) => c.city === city).length;
  assert.equal(cityGroupForPick('frankfurt-kalbach-city').areas.length, areas('frankfurt'));
  assert.equal(cityGroupForPick(CITY_PICK).areas.length, areas('offenbach'));
  for (const city of CITIES) {
    assert.equal(cityPickOf(city.pick)?.id, city.id);
    assert.equal(cityPickForTown(city.id, true), city.pick);
    assert.equal(cityPickForTown(city.id, false), null);
  }
  assert.ok(ALL_PLACES.includes('dorf'));
  assert.ok(ALL_PLACES.includes('alt'));
  assert.ok(ALL_PLACES.includes('hanau'));
  assert.ok(ALL_PLACES.includes('auto'));
  for (const key of ALL_PLACES) {
    const name = placeName(key);
    assert.equal(name.length, 2, key);
    assert.ok(name[0] && name[1], key);
    assert.ok(PLACE_LINES[key] && PLACE_LINES[key].length === 2, key);
    assert.match(placePic(key), /^\.\/brand\/place-[a-z-]+\.webp$/);
    assert.ok(existsSync(new URL('../../public/' + placePic(key), import.meta.url)), 'picture missing for ' + key);
  }
  assert.equal(placePic('auto'), './brand/place-klein.webp');
  assert.equal(placePic(CITY_PICK), './brand/place-offenbach.webp');
});

test('the game page has a calm home screen without required prep steps, the calibration controls and drivable moods', () => {
  for (const id of [
    'bContinue',
    'bRoam',
    'bExam',
    'bPractice',
    'bLesson',
    'spotGoBtn',
    'bTown',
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
  assert.ok(!timeSelect.includes('daemmerung') && !timeSelect.includes('nacht'));
  assert.ok(weatherSelect.includes('value="klar"') && weatherSelect.includes('value="bewoelkt"'));
  assert.ok(!weatherSelect.includes('regen') && !weatherSelect.includes('nebel'));
});
