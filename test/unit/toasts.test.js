import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM } from '../../js/core/state.js';
import { cardClass, cardHtml, domOrder, toastStep } from '../../js/ui/toasts.js';

const fault = (code, sev) => ({ code, sev, cat: 'VB', de: code, en: code });

function show(list, f, now) {
  const next = toastStep(list, f, now);
  return next ? next.list : list;
}

test('the newest fault card is first on screen', () => {
  let live = [];
  live = show(live, fault('mir', 1), 0);
  live = show(live, fault('yellow', 2), 500);
  assert.deepEqual(
    domOrder(live).map((q) => q.code),
    ['yellow', 'mir'],
  );
});

test('a repeated fault moves to the front and counts up', () => {
  let live = [];
  live = show(live, fault('mir', 1), 0);
  live = show(live, fault('yellow', 2), 500);
  const again = toastStep(live, fault('mir', 1), 900);
  const order = domOrder(again.list);
  assert.equal(again.fresh, false);
  assert.deepEqual(
    order.map((q) => q.code),
    ['mir', 'yellow'],
  );
  assert.equal(order[0].count, 2);
  assert.equal(order[0].t, 900);
});

test('a repeated fault that got worse shows the worse fault', () => {
  const live = show([], fault('speed', 1), 0);
  const worse = toastStep(live, fault('speed', 2), 400);
  assert.equal(worse.entry.sev, 2);
  assert.equal(worse.entry.fault.sev, 2);
  const milder = toastStep(worse.list, fault('speed', 1), 800);
  assert.equal(milder.entry.fault.sev, 2);
  assert.equal(milder.entry.count, 3);
});

test('up to three faults show together, newest on top, and a fourth replaces the mildest card', () => {
  let live = [];
  live = show(live, fault('mir', 1), 0);
  live = show(live, fault('yellow', 2), 100);
  live = show(live, fault('row', 2), 150);
  assert.deepEqual(
    domOrder(live).map((q) => q.code),
    ['row', 'yellow', 'mir'],
  );
  const fourth = toastStep(live, fault('red', 2), 200);
  assert.deepEqual(
    fourth.evicted.map((q) => q.code),
    ['mir'],
  );
  assert.deepEqual(
    domOrder(fourth.list).map((q) => q.code),
    ['red', 'row', 'yellow'],
  );
  assert.equal(toastStep(fourth.list, fault('kerb', 1), 300), null);
});

test('every fault card on screen has the same class shape, whatever its age', () => {
  const a = cardClass(fault('mir', 1), 'Spiegel');
  const b = cardClass(fault('row', 1), 'Vorfahrt');
  assert.equal(a, b);
  assert.doesNotMatch(a, /old/);
});

test('a fault card shows its category icon, one short title, the count and no severity line', () => {
  SIM.opt.lang = 'de';
  const f = { code: 'yellow', sev: 2, cat: 'VB', de: 'Nichtbeachten des Gelblichts', en: 'Entered on amber' };
  const html = cardHtml(f, 3, 'T');
  assert.match(html, /<use href="#i-signal"\/>/);
  assert.match(html, /Bei Gelb gefahren/);
  assert.match(html, /×3/);
  assert.match(html, /<kbd class="kc q">T<\/kbd>/);
  assert.match(html, /--ms:6000ms/);
  assert.doesNotMatch(html, /Schwerer Fehler/);
  assert.doesNotMatch(cardHtml(f, 1, ''), /×|<kbd/);
  assert.doesNotMatch(cardHtml({ ...f, sev: 0 }, 1, 'T'), /<kbd/);
});

test('a long title gets the smaller type and a note its own colour', () => {
  assert.equal(cardClass({ code: 'mir', sev: 1 }, 'Spiegelblick vergessen'), 'toast s1 long');
  assert.equal(cardClass({ code: 'red', sev: 3 }, 'Rot überfahren'), 'toast s3');
  assert.equal(cardClass({ code: 'nav', sev: 0 }, 'Not the announced way'), 'toast s0 note long');
});
