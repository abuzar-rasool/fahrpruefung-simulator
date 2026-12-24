import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CITIES } from '../../js/data/cities.js';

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
  const areas = CITIES.map((city) => city.areaDe);
  for (const city of CITIES) {
    assert.ok(readme.includes(city.de.split(' · ')[0]), city.id);
    assert.ok(readme.includes(city.areaDe), city.areaDe);
  }
  const named = [...readme.matchAll(/TÜV \p{Lu}\p{L}+/gu)].map(([name]) => name);
  assert.deepEqual(
    named.filter((name) => !areas.includes(name)),
    [],
  );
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
