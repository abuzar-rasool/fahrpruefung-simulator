import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const TOKENS = Object.fromEntries(
  [...read('css/theme.css').matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]),
);

const AA_TEXT = 4.5;
const AA_UI = 3;

const PAIRS = [
  ['ink', 'bg', AA_TEXT],
  ['ink', 'surface', AA_TEXT],
  ['ink', 'surface-2', AA_TEXT],
  ['ink', 'surface-3', AA_TEXT],
  ['dim', 'bg', AA_TEXT],
  ['dim', 'surface', AA_TEXT],
  ['dim', 'surface-2', AA_TEXT],
  ['dim', 'surface-3', AA_TEXT],
  ['mute', 'surface', AA_TEXT],
  ['brand', 'surface', AA_TEXT],
  ['brand-ink', 'brand', AA_TEXT],
  ['brand-ink-dim', 'brand', AA_TEXT],
  ['accent-ink', 'accent', AA_TEXT],
  ['accent-text', 'bg', AA_TEXT],
  ['good', 'surface', AA_TEXT],
  ['good-ink', 'good', AA_TEXT],
  ['warn', 'surface', AA_TEXT],
  ['warn-ink', 'warn', AA_TEXT],
  ['serious', 'surface', AA_TEXT],
  ['serious-ink', 'serious', AA_TEXT],
  ['fault-ink', 'fault', AA_TEXT],
  ['fault-text', 'surface', AA_TEXT],
  ['minor', 'bg', AA_TEXT],
  ['minor', 'surface', AA_TEXT],
  ['ink', 'fault', AA_TEXT],
  ['fault', 'surface', AA_UI],
  ['key-ink', 'key-face', AA_TEXT],
  ['paper-ink', 'paper', AA_TEXT],
  ['paper-dim', 'paper', AA_TEXT],
  ['paper-good', 'paper', AA_TEXT],
  ['paper-warn', 'paper', AA_TEXT],
  ['paper-fault', 'paper', AA_TEXT],
  ['paper-link', 'paper', AA_TEXT],
  ['paper-rule', 'paper', 1.5],
];

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test('every theme colour pair used for text meets WCAG AA contrast', () => {
  const failing = [];
  for (const [fg, bg, min] of PAIRS) {
    assert.ok(TOKENS[fg], 'missing token --' + fg);
    assert.ok(TOKENS[bg], 'missing token --' + bg);
    const ratio = contrast(TOKENS[fg], TOKENS[bg]);
    if (ratio < min) failing.push(`--${fg} on --${bg}: ${ratio.toFixed(2)} < ${min}`);
  }
  assert.deepEqual(failing, []);
});

test('text on the drive display stays readable in front of a white sky', () => {
  const [r, g, b, a] = read('css/theme.css')
    .match(/--hud: rgba\(([^)]+)\)/)[1]
    .split(',')
    .map(Number);
  const flat =
    '#' +
    [r, g, b]
      .map((v) =>
        Math.round(v * a + 255 * (1 - a))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  for (const fg of ['ink', 'dim', 'brand-hi', 'minor', 'serious', 'fault-text', 'good', 'warn'])
    assert.ok(contrast(TOKENS[fg], flat) >= AA_TEXT, fg + ' ' + contrast(TOKENS[fg], flat).toFixed(2));
});

test('the contrast formula matches the WCAG reference values', () => {
  assert.equal(contrast('#000000', '#ffffff').toFixed(1), '21.0');
  assert.equal(contrast('#777777', '#ffffff').toFixed(2), '4.48');
});

test('both pages load the one theme file and no longer use the old colour names', () => {
  for (const page of ['index.html', 'privacy.html']) {
    const html = read(page);
    assert.match(html, /<link rel="stylesheet" href="\.\/css\/theme\.css">/, page);
    assert.doesNotMatch(html, /--(sign-yellow|sign-blue|sign-red|ok|amber)\b/, page);
    assert.doesNotMatch(html, /:root\s*\{/, page);
  }
});

test('the logo exists as SVG and PNG in every size the pages ask for', () => {
  const files = [
    'glowlane-icon.svg',
    'glowlane-logo-dark.svg',
    'glowlane-logo-light.svg',
    'glowlane-icon-16.png',
    'glowlane-icon-32.png',
    'glowlane-icon-180.png',
    'glowlane-icon-192.png',
    'glowlane-icon-512.png',
    'glowlane-logo-dark.png',
    'glowlane-logo-light.png',
  ];
  for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, 'public', 'brand', f)), f);
  for (const m of read('index.html').matchAll(/href="\.\/brand\/([^"]+)"/g))
    assert.ok(fs.existsSync(path.join(ROOT, 'public', 'brand', m[1])), m[1]);
});
