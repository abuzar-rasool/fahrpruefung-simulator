import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FAULT_ICON,
  FAULT_TITLES,
  ICON_VARIANTS,
  TITLE_VARIANTS,
  TOAST_GUARD_MS,
  TOAST_MAX,
  admitToast,
  faultIcon,
  faultLabel,
  faultTitle,
  toastMs,
} from '../../js/ui/faulttitles.js';
import { ICONS } from '../../js/ui/icons.js';

const SIM_DIR = path.join(import.meta.dirname, '..', '..', 'js', 'sim');

function closingParen(src, open) {
  let depth = 0;
  let quote = '';
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return src.length;
}

function firstArgument(call) {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < call.length; i++) {
    const c = call[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) return call.slice(0, i);
  }
  return call;
}

function faultCalls() {
  const calls = [];
  for (const file of fs.readdirSync(SIM_DIR).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(SIM_DIR, file), 'utf8');
    for (const m of src.matchAll(/\b(exFault|exPraise|exCrash)\(/g)) {
      if (/function\s+$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue;
      const open = m.index + m[0].length - 1;
      const call = src.slice(open + 1, closingParen(src, open));
      const codes = [...firstArgument(call).matchAll(/'([^']+)'/g)].map((q) => q[1]);
      const texts = [...call.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((q) => q[1]);
      calls.push({ file, codes, texts });
    }
  }
  return calls;
}

const withSides = (texts) => [...texts, texts.join('links'), texts.join('rechts')];
const words = (t) => t.trim().split(/\s+/).length;

test('every fault code the examiner can give has a short title in German and English', () => {
  const calls = faultCalls();
  const codes = new Set(calls.flatMap((c) => c.codes));
  assert.ok(codes.size > 100, 'found ' + codes.size + ' fault codes');
  assert.ok(codes.has('turnBad') && codes.has('revBad'), 'both codes of a computed code are found');
  const missing = [...codes].filter((code) => !FAULT_TITLES[code]).sort();
  assert.deepEqual(missing, [], 'add a short title to FAULT_TITLES in js/ui/faulttitles.js');
});

test('every short fault title has at most five words in each language', () => {
  const titles = [
    ...Object.values(FAULT_TITLES),
    ...Object.values(TITLE_VARIANTS).flatMap((list) => list.map(([, de, en]) => [de, en])),
  ];
  for (const [de, en] of titles) {
    assert.ok(words(de) >= 1 && words(de) <= 5, de);
    assert.ok(words(en) >= 1 && words(en) <= 5, en);
  }
});

test('every short fault title has at most 24 characters in each language', () => {
  const titles = [
    ...Object.values(FAULT_TITLES),
    ...Object.values(TITLE_VARIANTS).flatMap((list) => list.map(([, de, en]) => [de, en])),
  ];
  const long = titles.flat().filter((t) => t.length > 24);
  assert.deepEqual(long, []);
});

test('every fault code has an icon that exists', () => {
  assert.deepEqual(Object.keys(FAULT_ICON).sort(), Object.keys(FAULT_TITLES).sort());
  const codes = new Set(faultCalls().flatMap((c) => c.codes));
  assert.deepEqual(
    [...codes].filter((code) => !FAULT_ICON[code]).sort(),
    [],
    'add the code to ICON_CODES in js/ui/faulttitles.js',
  );
  const names = [
    ...Object.values(FAULT_ICON),
    ...Object.values(ICON_VARIANTS).flatMap((list) => list.map((v) => v[1])),
  ];
  assert.deepEqual(
    names.filter((name) => !ICONS[name]),
    [],
  );
});

test('every special icon matches a text the examiner really gives for that code', () => {
  const calls = faultCalls();
  for (const [code, list] of Object.entries(ICON_VARIANTS)) {
    const texts = calls.filter((c) => c.codes.includes(code)).flatMap((c) => withSides(c.texts));
    for (const [re] of list)
      assert.ok(
        texts.some((t) => re.test(t)),
        code + ' ' + re,
      );
  }
});

test('a left shoulder fault gets the left shoulder icon and a right one the right', () => {
  const left = { code: 'sh', sev: 1, cat: 'VB', de: 'Kein Schulterblick nach links vor dem Abbiegen' };
  const right = { code: 'sh', sev: 1, cat: 'VB', de: 'Kein Schulterblick nach rechts vor dem Abbiegen' };
  assert.equal(faultIcon(left), 'shoulder-l');
  assert.equal(faultIcon(right), 'shoulder-r');
  assert.notEqual(faultTitle(left).de, faultTitle(right).de);
  assert.notEqual(faultTitle(left).en, faultTitle(right).en);
});

test('a crash with a cyclist gets the cyclist icon', () => {
  assert.equal(faultIcon({ code: 'crash', sev: 3, cat: 'VB', de: 'Radfahrer angefahren' }), 'cyclist');
  assert.equal(faultIcon({ code: 'crash', sev: 3, cat: 'VB', de: 'Zusammenstoß mit einem Auto' }), 'collision');
  assert.equal(faultIcon({ code: 'rail', sev: 2, cat: 'FP', de: 'Leitplanke berührt' }), 'collision');
  assert.equal(faultIcon({ code: 'rail', sev: 3, cat: 'VB', de: 'Bahnübergang bei Rot überquert' }), 'signal');
});

test('an unknown code falls back by exam area', () => {
  assert.equal(faultIcon({ code: 'brandnew', sev: 1, cat: 'GA', de: '' }), 'speed');
  assert.equal(faultIcon({ code: 'brandnew', sev: 1, cat: 'KO', de: '' }), 'indicator');
  assert.equal(faultIcon({ code: 'brandnew', sev: 2, cat: 'FP', de: '' }), 'lane');
  assert.equal(faultIcon({ code: 'brandnew', sev: 1, cat: '', de: '' }), 'alert');
});

test('every special title matches a text the examiner really gives for that code', () => {
  const calls = faultCalls();
  for (const [code, list] of Object.entries(TITLE_VARIANTS)) {
    const texts = calls.filter((c) => c.codes.includes(code)).flatMap((c) => withSides(c.texts));
    for (const [re] of list)
      assert.ok(
        texts.some((t) => re.test(t)),
        code + ' ' + re,
      );
  }
});

test('a fault without a title falls back to the first clause of its text', () => {
  const t = faultTitle({ code: 'brandnew', de: 'Neuer Fehler: etwas (§ 1 StVO)', en: 'New fault – something' });
  assert.deepEqual(t, { de: 'Neuer Fehler', en: 'New fault' });
});

test('touching the crash barrier is not titled as a level-crossing fault', () => {
  for (const de of ['Leitplanke berührt', 'Mittelleitplanke berührt']) {
    const t = faultTitle({ code: 'rail', de, en: 'Hit the crash barrier' });
    assert.doesNotMatch(t.de, /Bahnübergang/);
    assert.doesNotMatch(t.en, /crossing/);
  }
  const crossing = faultTitle({ code: 'rail', de: 'Bahnübergang trotz rotem Blinklicht überquert', en: '' });
  assert.equal(crossing.de, FAULT_TITLES.rail[0]);
});

test('a late indicator gets a different title from a missing one', () => {
  const late = faultTitle({
    code: 'ind',
    de: 'Zu späte Fahrtrichtungsanzeige nach links',
    en: 'Indicated left too late',
  });
  const none = faultTitle({ code: 'ind', de: 'Unterlassene Fahrtrichtungsanzeige beim Abbiegen nach links', en: '' });
  assert.notEqual(late.de, none.de);
  assert.notEqual(late.en, none.en);
});

test('notes are labelled as notes, not as praise', () => {
  for (const code of ['nav', 'turnHint', 'abfast', 'timeout']) {
    const label = faultLabel({ code, sev: 0, cat: 'VB' });
    assert.equal(label.kind, 'note');
    assert.match(label.de, /^Hinweis/);
    assert.match(label.en, /^Note/);
  }
  assert.equal(faultLabel({ code: 'turnok', sev: 0, cat: 'VB' }).kind, 'good');
  const minor = faultLabel({ code: 'mir', sev: 1, cat: 'VB' });
  assert.deepEqual(minor, { kind: 'minor', de: 'Leichter Fehler, Beobachtung', en: 'Minor fault, Observation' });
});

test('a serious fault stays on screen longer than a minor one, and a fail longer still', () => {
  const ms = (sev) => toastMs({ code: 'x', sev });
  assert.ok(ms(1) >= 3500);
  assert.ok(ms(2) > ms(1));
  assert.ok(ms(3) > ms(2));
});

test('with three cards on screen a new minor fault never pushes out a serious one that is less than 3.5 s old', () => {
  const list = [
    { code: 'yellow', sev: 2, t: 1000 },
    { code: 'red', sev: 2, t: 1200 },
    { code: 'row', sev: 2, t: 1300 },
  ];
  assert.equal(TOAST_MAX, 3);
  assert.equal(admitToast(list, { code: 'mir', sev: 1 }, 2000), null);
  const later = admitToast(list, { code: 'mir', sev: 1 }, 1000 + TOAST_GUARD_MS + 1);
  assert.deepEqual(later.evict, [list[0]]);
  const mixed = [
    { code: 'yellow', sev: 2, t: 1000 },
    { code: 'sh', sev: 1, t: 1100 },
    { code: 'red', sev: 2, t: 1150 },
  ];
  assert.deepEqual(admitToast(mixed, { code: 'mir', sev: 1 }, 1200).evict, [mixed[1]]);
  assert.deepEqual(admitToast(mixed.slice(0, 2), { code: 'mir', sev: 1 }, 1200), { refresh: null, evict: [] });
  assert.deepEqual(admitToast([], { code: 'mir', sev: 1 }, 0), { refresh: null, evict: [] });
});

test('the same fault twice refreshes its card instead of adding a second one', () => {
  const list = [{ code: 'mir', sev: 1, t: 1000 }];
  assert.deepEqual(admitToast(list, { code: 'mir', sev: 1 }, 1500), { refresh: list[0], evict: [] });
});

test('a card label has no language separator, so a language change cannot cut it in half', () => {
  for (const f of [
    { code: 'mir', sev: 1, cat: 'VB' },
    { code: 'nav', sev: 0, cat: 'VB' },
    { code: 'red', sev: 3, cat: 'VB' },
    { code: 'turnok', sev: 0, cat: 'KO' },
  ]) {
    const label = faultLabel(f);
    assert.doesNotMatch(label.de + label.en, / · /);
  }
});
