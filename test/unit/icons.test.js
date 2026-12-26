import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ICONS, dirIcon, dirInner, icon, iconSprite } from '../../js/ui/icons.js';

const ROOT = path.join(import.meta.dirname, '..', '..');

test('every icon has drawing markup and no hard-coded colour', () => {
  assert.ok(Object.keys(ICONS).length >= 40);
  for (const [name, inner] of Object.entries(ICONS)) {
    assert.match(inner, /<(path|circle|rect)\b/, name);
    assert.doesNotMatch(inner, /#[0-9a-f]{3,8}\b/i, name);
    assert.doesNotMatch(inner, /\b(fill|stroke)="(?!currentColor|none)/, name);
    assert.doesNotMatch(inner, /\bid=/, name);
  }
});

test('the sprite holds one symbol per icon', () => {
  const sprite = iconSprite();
  const ids = [...sprite.matchAll(/<symbol id="i-([a-z-]+)" viewBox="0 0 24 24">/g)].map((m) => m[1]);
  assert.deepEqual(ids, Object.keys(ICONS));
  assert.doesNotMatch(sprite, /display:\s*none/);
});

test('a roundabout direction icon carries its exit number', () => {
  assert.match(dirIcon('rb', 2), /<use href="#i-dir-roundabout"\/><text[^>]*>2<\/text>/);
  assert.doesNotMatch(dirIcon('rb', 0), /<text/);
  assert.doesNotMatch(dirIcon('left', 2), /<text/);
  assert.equal(dirInner('nowhere', 1), '');
});

test('only the ABS telltale holds text', () => {
  const withText = Object.keys(ICONS).filter((name) => ICONS[name].includes('<text'));
  assert.deepEqual(withText, ['tt-abs']);
});

test('every icon the page and the HUD code ask for exists', () => {
  const sources = ['drive.html', 'hud', 'prompts', 'toasts', 'taskhint', 'direction', 'intro-text', 'fullscreen'].map(
    (f) => fs.readFileSync(path.join(ROOT, f === 'drive.html' ? f : 'js/ui/' + f + '.js'), 'utf8'),
  );
  const asked = new Set();
  for (const src of sources) {
    for (const m of src.matchAll(/["']#i-([a-z-]+)["']/g)) asked.add(m[1]);
    for (const m of src.matchAll(/'((?:tt|dir|ind)-[a-z]+)'/g)) asked.add(m[1]);
    for (const m of src.matchAll(/\bicon\('([a-z-]+)'/g)) asked.add(m[1]);
    for (const m of src.matchAll(/\], '([a-z-]+)', '/g)) asked.add(m[1]);
  }
  assert.ok(asked.size > 15);
  assert.deepEqual(
    [...asked].filter((name) => !ICONS[name]),
    [],
  );
  assert.match(icon('good'), /^<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-good"\/><\/svg>$/);
});

test('no HUD element that holds an icon is rewritten on a language change', () => {
  const html = fs.readFileSync(path.join(ROOT, 'drive.html'), 'utf8');
  const drive = html.slice(html.indexOf('<div id="drive"'), html.indexOf('<div id="tRotate"'));
  assert.ok(drive.includes('#i-tt-lights'));
  assert.doesNotMatch(drive, /data-de=/);
});
