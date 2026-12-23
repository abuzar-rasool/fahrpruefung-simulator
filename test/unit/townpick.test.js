import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { CITIES } from '../../js/data/cities.js';
import { MAP, REAL_TOWNS, TOWN_STYLES, buildMap, defaultToCity, pinTown, realTown } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { CITY_PICK, MENU_TOWNS, TOWN_LINES, townNeedsBuild, townPending } from '../../js/ui/seedui.js';

mock.method(Math, 'random', mulberry32(1));
setRng(mulberry32(1));

const built = (builtTown, builtStyle) => ({ builtTown, builtStyle, wantNew: false });

test('picking another real town needs a new build before the drive', () => {
  assert.equal(townNeedsBuild({ pick: 'hanau', ...built('offenbach', 'vorstadt') }), true);
  assert.equal(townNeedsBuild({ pick: 'offenbach', ...built(null, 'klein') }), true);
});

test('keeping the real town that is already built needs no new build', () => {
  assert.equal(townNeedsBuild({ pick: 'offenbach', ...built('offenbach', 'vorstadt') }), false);
});

test('leaving a real town for a generated one needs a new build, even when the style matches', () => {
  assert.equal(townNeedsBuild({ pick: 'vorstadt', ...built('offenbach', 'vorstadt') }), true);
  assert.equal(townNeedsBuild({ pick: 'auto', ...built('hanau', 'klein') }), true);
});

test('a generated town only needs a new build when its style changes or a surprise town is wanted', () => {
  assert.equal(townNeedsBuild({ pick: 'alt', ...built(null, 'alt') }), false);
  assert.equal(townNeedsBuild({ pick: 'dorf', ...built(null, 'alt') }), true);
  assert.equal(townNeedsBuild({ pick: 'auto', ...built(null, 'alt') }), false);
  assert.equal(townNeedsBuild({ pick: 'auto', builtTown: null, builtStyle: 'alt', wantNew: true }), true);
});

test('the whole-city Beta pick needs a city build; the box town of Offenbach does not count as one', () => {
  assert.equal(townNeedsBuild({ pick: CITY_PICK, ...built('offenbach', 'vorstadt') }), true);
  assert.equal(townNeedsBuild({ pick: CITY_PICK, ...built(CITY_PICK, 'vorstadt') }), false);
  assert.equal(townNeedsBuild({ pick: 'offenbach', ...built(CITY_PICK, 'vorstadt') }), true);
});

test('a saved whole-city pick turns on city mode, but an address with its own town wins', () => {
  pinTown('', { town: 'offenbach', city: true });
  assert.equal(MAP.city, true);
  assert.equal(MAP.cityOnly, false, 'the menu pick plans the full exam with the A 3');
  pinTown('?seed=3&town=offenbach&city=1&route=exam', { town: 'auto', city: false });
  assert.equal(MAP.cityOnly, false);
  pinTown('?seed=3&town=offenbach', { town: 'offenbach', city: true });
  assert.equal(MAP.city, false);
  pinTown('?seed=3&town=offenbach&city=1', { town: 'auto', city: false });
  assert.equal(MAP.city, true);
  assert.equal(MAP.cityOnly, true);
  pinTown('', { town: 'hanau', city: true });
  assert.equal(MAP.city, false);
  pinTown('', { town: 'auto', city: false });
  assert.equal(MAP.city, false);
});

function bootOn(search, town, townStyle) {
  Object.assign(SIM.opt, { town, townStyle });
  pinTown(search, SIM.opt);
  MAP.built = false;
  buildMap();
  return MAP.builtKey;
}

test.after(() => {
  Object.assign(SIM.opt, { town: 'auto', townStyle: 'auto' });
  MAP.town = null;
  MAP.styleChoice = undefined;
});

test('picking a real town on a plain address keeps the built town, so starting the test reloads the page', () => {
  const key = bootOn('', 'auto', 'dorf');
  SIM.opt.town = 'offenbach';
  assert.equal(townPending(), true);
  buildMap();
  assert.equal(MAP.builtKey, key);
  assert.equal(realTown(), null);
  assert.equal(townPending(), true);
});

test('leaving a saved real town for a generated style on a plain address still reloads the page', () => {
  const key = bootOn('', 'offenbach', 'vorstadt');
  assert.equal(realTown().id, 'offenbach');
  Object.assign(SIM.opt, { town: 'auto', townStyle: 'vorstadt' });
  assert.equal(townPending(), true);
  buildMap();
  assert.equal(MAP.builtKey, key);
  assert.equal(realTown().id, 'offenbach');
});

test('a menu-demo restart after picking a new town style keeps the built town, so starting the test reloads the page', () => {
  bootOn('', 'auto', 'dorf');
  const nodes = MAP.nodeList.length;
  SIM.opt.townStyle = 'alt';
  assert.equal(townPending(), true);
  startSimDrive('demo', true);
  assert.equal(MAP.style, 'dorf');
  assert.equal(MAP.nodeList.length, nodes);
  assert.equal(townPending(), true);
});

test('a shared route number keeps the town in its address, whatever the saved choice', () => {
  bootOn('?seed=7', 'hanau', 'auto');
  assert.equal(realTown(), null);
  bootOn('?seed=7&town=hanau', 'auto', 'klein');
  assert.equal(realTown().id, 'hanau');
});

const BOOT = readFileSync(new URL('../../public/boot.js', import.meta.url), 'utf8');
const bootList = (name) => {
  const body = (BOOT.match(new RegExp('const ' + name + ' = \\{([^}]*)\\}')) || [])[1] || '';
  return Object.fromEntries([...body.matchAll(/'?([\w-]+)'?: (\[[^\]]*\]|'[^']*')/g)].map((m) => [m[1], m[2]]));
};

for (const town of REAL_TOWNS)
  test(`${town.de} shows in the town picker with its picture and line, and on the loading screen with its name`, () => {
    assert.ok(TOWN_LINES[town.id], 'add a line to PLACE_LINES in js/ui/places.js');
    assert.equal(TOWN_LINES[town.id].length, 2, 'German and English');
    assert.ok(
      existsSync(new URL('../../public/brand/place-' + town.id + '.webp', import.meta.url)),
      'add public/brand/place-' + town.id + '.webp',
    );
    assert.equal(bootList('REAL')[town.id], "'" + town.de + "'", 'add the name to REAL in public/boot.js');
  });

test('the loading screen knows the name of every city of the registry', () => {
  const names = bootList('REAL');
  for (const { id } of CITIES) assert.ok(names[id], `add ${id} to REAL in public/boot.js`);
});

test('the loading picture of a place stays small, because every first visit downloads one', () => {
  const dir = new URL('../../public/brand/', import.meta.url);
  const pictures = readdirSync(dir).filter((name) => name.startsWith('place-'));
  for (const city of CITIES) assert.ok(pictures.includes('place-' + city.id + '.webp'), city.id);
  for (const name of pictures) assert.ok(statSync(new URL(name, dir)).size <= 110000, name);
});

test('the loading screen names the same town styles as the game', () => {
  const styles = bootList('STYLES');
  assert.deepEqual(Object.keys(styles), Object.keys(TOWN_STYLES));
  for (const [id, s] of Object.entries(TOWN_STYLES)) assert.equal(styles[id], `['${s.de}', '${s.en}']`, id);
  for (const id of Object.keys(TOWN_STYLES))
    assert.ok(existsSync(new URL('../../public/brand/place-' + id + '.webp', import.meta.url)), id);
});

test('the town menu offers recommended places, a random town, and all town styles', () => {
  assert.ok(MENU_TOWNS.includes(CITY_PICK));
  assert.ok(MENU_TOWNS.includes('auto'));
  assert.ok(MENU_TOWNS.includes('dorf'));
  assert.ok(MENU_TOWNS.includes('alt'));
  assert.ok(MENU_TOWNS.includes('hanau'));
  assert.ok(MENU_TOWNS.includes('klein'));
  assert.ok(MENU_TOWNS.includes('vorstadt'));
  assert.ok(MENU_TOWNS.includes('offenbach'));
  assert.equal(townNeedsBuild({ pick: 'frankfurt-city', ...built(CITY_PICK, 'vorstadt') }), true);
  assert.equal(townNeedsBuild({ pick: 'frankfurt-city', ...built('frankfurt-city', 'vorstadt') }), false);
});

test('a plain address and a saved older choice both start in the whole city', () => {
  for (const saved of [
    { town: 'auto', city: false },
    { town: 'hanau', city: false },
    { town: 'offenbach', city: false },
  ]) {
    const opt = { ...saved, townStyle: 'dorf' };
    defaultToCity('', opt);
    pinTown('', opt);
    assert.equal(MAP.town, 'offenbach');
    assert.equal(MAP.city, true);
    assert.equal(MAP.cityOnly, false, 'the full exam with the A 3');
  }
});

test('old addresses keep their town for testing', () => {
  for (const [search, town, city] of [
    ['?town=hanau', 'hanau', false],
    ['?town=offenbach', 'offenbach', false],
    ['?seed=5', 'auto', false],
  ]) {
    const opt = { town: 'offenbach', city: true, townStyle: 'auto' };
    defaultToCity(search, opt);
    assert.equal(opt.town, 'offenbach', search + ' leaves the saved choice alone');
    pinTown(search, opt);
    assert.equal(MAP.town, town, search);
    assert.equal(MAP.city, city, search);
  }
});
