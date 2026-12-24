import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PRACTICE, SITUATIONS, closing } from '../../js/site/situations.js';
import { LESSONS } from '../../js/data/lessons.js';
import { cityGraphPath, cityLength, landingMaps } from '../../tools/landing_map.js';

const ROOT = path.join(import.meta.dirname, '..', '..');
const LANDING = path.join(ROOT, 'public', 'landing');
const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const drive = fs.readFileSync(path.join(ROOT, 'drive.html'), 'utf8');
const meta = (name, html = page) => html.match(`<meta (?:name|property)="${name}" content="([^"]+)">`)?.[1];
const bothLanguages = (text) => text.length === 2 && text.every((part) => part.trim().length > 1);

test('every situation on the start page has one right answer and texts in both languages', () => {
  for (const situation of SITUATIONS) {
    assert.equal(situation.answers.filter((answer) => answer.right).length, 1, situation.id);
    const texts = [situation.alt, situation.ask, situation.why, situation.line, ...situation.answers.map((a) => a.say)];
    for (const text of texts) assert.ok(bothLanguages(text), situation.id + ': ' + text);
  }
  for (let mistakes = 0; mistakes <= SITUATIONS.length; mistakes++) assert.ok(bothLanguages(closing(mistakes)));
});

test('every situation has its picture and leads to a practice that exists', () => {
  const lessons = new Set(LESSONS.map((lesson) => lesson.id));
  for (const situation of SITUATIONS) {
    assert.ok(fs.existsSync(path.join(LANDING, situation.picture)), situation.picture);
    const query = new URLSearchParams(PRACTICE[situation.practice]);
    assert.equal(query.get('town'), 'offenbach');
    assert.ok(query.get('go') === 'picker' || lessons.has(query.get('lesson')), situation.practice);
  }
});

test('every file the start page names is there', () => {
  const named = [...page.matchAll(/(?:src|href|poster)="\.\/((?:landing|brand|css|js)\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(named.length > 10);
  for (const file of new Set([...named, meta('og:image').replace(meta('og:url'), '')]))
    assert.ok(fs.existsSync(path.join(ROOT, 'public', file)) || fs.existsSync(path.join(ROOT, file)), file);
});

test('the start page says everything in German and in English', () => {
  const count = (lang) => page.split(`<span class="${lang}">`).length - 1;
  assert.ok(count('de') > 40);
  assert.equal(count('de'), count('en'));
});

test('a shared link says in English what this is and where it runs', () => {
  assert.match(page, /<html lang="en" data-lang="en"/);
  assert.match(page, /<title data-de="[^"]*Fahrprüfung im Browser üben" [^>]*>[^<]*German driving test simulator</);
  assert.match(meta('og:title'), /German driving test simulator/);
  assert.match(meta('description'), /^Practise the German practical driving test/);
  assert.equal(meta('og:description'), 'Not available on phones. Play it on a laptop or computer.');
});

test('a shared link to a drive has the same preview and stands for its own address', () => {
  const title = (html) => html.match(/<title[\s\S]*?<\/title>/)[0];
  assert.equal(title(drive), title(page));
  assert.match(drive, /<html lang="en">/);
  for (const name of ['description', 'og:type', 'og:title', 'og:description', 'og:image', 'twitter:card'])
    assert.equal(meta(name, drive), meta(name), name);
  assert.equal(meta('og:url', drive), undefined);
});

test('the start page, the game and the privacy page tell machines that text and data mining is reserved', () => {
  const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  for (const html of [page, drive, privacy]) assert.equal(meta('tdm-reservation', html.split('</head>')[0]), '1');
});

test('a phone reads the same two lines before the four situations and after them', () => {
  const told = [...page.matchAll(/<div class="onComputer forPhone">([\s\S]*?)<\/div>/g)].map((m) =>
    m[1].replace(/\s+/g, ' ').trim(),
  );
  assert.equal(told.length, 2);
  assert.equal(told[0], told[1]);
  for (const line of [
    'Nicht fürs Handy',
    'Not available on phones',
    'Spiel es am Laptop oder Computer.',
    'Play it on a laptop or computer.',
  ])
    assert.ok(told[0].includes(`>${line}<`), line);
});

test('the start page loads nothing from other servers and stays light', () => {
  assert.match(page, /default-src 'self'/);
  assert.doesNotMatch(page, /<(?:script|img|video|link)[^>]+(?:src|href)="https?:/);
  const size = (name) => fs.statSync(path.join(LANDING, name)).size;
  assert.ok(size('drive.mp4') < 2e6);
  const first = ['drive.webp', 'stop.webp', 'D-DIN.woff2', 'D-DIN-Bold.woff2', 'D-DINCondensed-Bold.woff2'];
  assert.ok(first.reduce((sum, name) => sum + size(name), 0) < 600000);
});

test('the city maps on the start page are drawn from the streets of today', () => {
  const maps = landingMaps((id) => JSON.parse(fs.readFileSync(cityGraphPath(ROOT, id))));
  for (const [name, map] of Object.entries(maps))
    assert.equal(fs.readFileSync(path.join(LANDING, name), 'utf8'), map, name + ': node tools/build_landing_maps.js');
});

test('the kilometres and street names on the start page are those of the city', () => {
  const texts = [...page.matchAll(/<p data-for="([^"]+)"[^>]*>(.*?)<\/p>/g)].filter(([, , text]) =>
    /\d+ kilometres/.test(text),
  );
  assert.ok(texts.length > 0);
  for (const [, id, text] of texts) {
    const graph = JSON.parse(fs.readFileSync(cityGraphPath(ROOT, id)));
    for (const [, km, names] of text.matchAll(/(\d+) (?:Kilometer Straße und|kilometres of road and) (\d+)/g)) {
      assert.ok(Math.abs(km - cityLength(graph)) < 2, `${id}: ${cityLength(graph).toFixed(0)} km`);
      assert.equal(+names, graph.names.length, id);
    }
  }
});
