import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { mapOf } from '../../js/core/place-maps.js';
import { CITIES } from '../../js/data/cities.js';
import { PLACES } from '../../js/data/places.js';
import { cityRecord, sourcesOf } from '../../tools/city_sources.js';

const ROOT = path.join(import.meta.dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const FILES = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter((file) => file && fs.existsSync(path.join(ROOT, file)));
const FOLDERS = new Set(FILES.flatMap((file) => file.split('/').map((_, i, parts) => parts.slice(0, i).join('/'))));
const NAMES = new Set(FILES.map((file) => path.posix.basename(file)));

const HISTORY = 'CHANGELOG.md';
const DOCUMENTS = FILES.filter((file) => /^((docs\/|\.github\/)?[^/]+|skills\/[^/]+\/SKILL)\.md$/.test(file));
const GUIDES = DOCUMENTS.filter((file) => file !== HISTORY);

const withoutCode = (text) => text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
const codeIn = (text) => {
  const blocks = [...text.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map((m) => m[1]);
  const rest = text.replace(/^```[\s\S]*?^```/gm, '');
  return [...blocks, ...[...rest.matchAll(/`([^`]+)`/g)].map((m) => m[1])];
};
const linksIn = (text) =>
  [...withoutCode(text).matchAll(/\]\(([^)\s]+)\)|(?:href|src)="([^"]+)"/g)].map((m) => m[1] || m[2]);
const anchorsIn = (text) =>
  [...text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/^#+ (.+)$/gm)].map(([, title]) =>
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-'),
  );
const wrong = (find) => GUIDES.flatMap((file) => find(read(file), file).map((what) => file + ': ' + what));

test('every link in a guide leads to a file and a heading that exist', () => {
  const dead = (text, file) =>
    linksIn(text).filter((link) => {
      if (/^[a-z]+:/.test(link)) return false;
      const [target, anchor] = link.split('#');
      const to = target ? path.posix.join(path.posix.dirname(file), target) : file;
      if (!FILES.includes(to) && !FOLDERS.has(to.replace(/\/$/, ''))) return true;
      return !!anchor && to.endsWith('.md') && !anchorsIn(read(to)).includes(anchor);
    });
  assert.deepEqual(wrong(dead), []);
});

const FILE_NAME = /(?<![\w./:<>*@-])\w[\w.-]*(?:\/[\w.-]+)*\.(?:js|ts|json|md|html|css|py|sh|yml)(?![\w/<*-])/g;
const exists = (name) => {
  if (name.includes('/')) return FILES.includes(name) || FILES.includes('js/' + name);
  return name.endsWith('.json') || NAMES.has(name);
};

test('every file name in a guide belongs to a file that exists', () => {
  const dead = (text) =>
    codeIn(text)
      .flatMap((code) => code.match(FILE_NAME) || [])
      .filter((name) => !exists(name));
  assert.deepEqual(wrong(dead), []);
});

test('every npm command in a guide exists', () => {
  const { scripts } = JSON.parse(read('package.json'));
  const dead = (text) =>
    codeIn(text)
      .flatMap((code) => [...code.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]))
      .filter((name) => !scripts[name]);
  assert.deepEqual(wrong(dead), []);
});

test('the README, the changelog and the game have the same version', () => {
  const { version } = JSON.parse(read('package.json'));
  const inReadme = [...read('README.md').matchAll(/Version (\d[\d.]*\d)"|version-v(\d[\d.]*\d)-/g)].map(
    (m) => m[1] || m[2],
  );
  assert.deepEqual(inReadme, [version, version]);
  assert.equal(read(HISTORY).match(/^## (\d[\d.]*)/m)[1], version);
});

test('the README names the cities and test centres of the game, and no others', () => {
  const readme = read('README.md');
  const places = PLACES.map((place) => place.de);
  for (const { de } of [...CITIES.map((city) => ({ de: city.de.split(' · ')[0] })), ...PLACES.filter(mapOf)])
    assert.ok(readme.includes(de), de);
  const named = [...readme.matchAll(/TÜV \p{Lu}\p{L}+/gu)].map(([name]) => name);
  assert.deepEqual(
    named.filter((name) => !places.includes(name)),
    [],
  );
});

const LICENCE_LINKS = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'dl-de/by-2-0': 'https://www.govdata.de/dl-de/by-2-0',
  'dl-de/zero-2.0': 'https://www.govdata.de/dl-de/zero-2-0',
};
const creditsOf = (record) => {
  const { buildings, aerial, trees } = sourcesOf(record);
  return [buildings, aerial, trees].filter(Boolean).map(({ credit }) => ({
    source: credit
      .replace(/^(LoD2 · |Ground cover: [^,]+, (© )?)/, '')
      .split(/(?: · |, )(?=CC BY|dl-de|bearbeitet)/)[0],
    licence: Object.keys(LICENCE_LINKS).find((name) => credit.includes(name)),
  }));
};
const missingInHelp = (name, record) => {
  const help = read('drive.html').match(/<section id="helpSources">([\s\S]*?)<\/section>/)[1];
  const entries = [...help.matchAll(/<li><span class="de">(.*?)<\/span><span class="en">(.*?)<\/span><\/li>/g)];
  return creditsOf(record).flatMap(({ source, licence }) =>
    ['bearbeitet', 'modified']
      .filter((edited, language) => {
        const named = entries.find((entry) => {
          const text = entry[language + 1].split(/<[^>]*>/).join('');
          return [name, source, licence || '', edited].every((part) => text.includes(part));
        });
        return !named || (licence && !named[language + 1].includes(`href="${LICENCE_LINKS[licence]}"`));
      })
      .map((edited) => `${name}: ${source} (${edited})`),
  );
};

test('the help, the README and the credits name the sources of the houses, lawns and trees of every city', () => {
  for (const { id, de } of CITIES) {
    const record = cityRecord(id);
    assert.deepEqual(missingInHelp(de.split(' · ')[0], record), []);
    for (const { source } of creditsOf(record))
      for (const file of ['README.md', 'docs/CREDITS.md'])
        assert.ok(
          read(file)
            .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
            .replace(/\s+/g, ' ')
            .includes(source),
          `${file}: ${source}`,
        );
  }
});

test('a new city is noticed when the help does not name its sources, also in a state that is there already', () => {
  for (const state of ['DE-BW', 'DE-BY'])
    assert.equal(missingInHelp('Neustadt', { id: 'neustadt', state }).length, 4, state);
});

test('every picture in docs/images is shown in a document', () => {
  const shown = new Set(
    DOCUMENTS.flatMap((file) => linksIn(read(file)).map((link) => path.posix.join(path.posix.dirname(file), link))),
  );
  const pictures = FILES.filter((file) => file.startsWith('docs/images/'));
  assert.deepEqual(
    pictures.filter((file) => !shown.has(file)),
    [],
  );
});
