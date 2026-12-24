import test from 'node:test';
import assert from 'node:assert/strict';
import { toastMs } from '../../js/ui/faulttitles.js';
import { cardClass, cardHtml, toastStep } from '../../js/ui/toasts.js';

const fault = (code, sev) => ({ code, sev, cat: 'VB', de: code, en: code });
const YELLOW = { code: 'yellow', sev: 2, cat: 'VB', de: 'Nichtbeachten des Gelblichts', en: 'Entered on amber' };

test('only one fault card is shown, and a new fault of the same weight replaces it', () => {
  const first = toastStep(null, fault('mir', 1), 0);
  const second = toastStep(first, fault('sh', 1), 500);
  assert.deepEqual([second.code, second.count], ['sh', 1]);
});

test('a minor fault is not shown while a serious one is still on screen', () => {
  const serious = toastStep(null, fault('yellow', 2), 0);
  assert.equal(toastStep(serious, fault('mir', 1), 900), null);
  assert.equal(toastStep(serious, fault('turnok', 0), 900), null, 'praise waits too');
  assert.equal(toastStep(serious, fault('mir', 1), toastMs(serious) - 1), null);
  assert.equal(toastStep(serious, fault('mir', 1), toastMs(serious)).code, 'mir');
  assert.equal(toastStep(serious, fault('red', 3), 900).code, 'red');
});

test('a repeated fault counts up and keeps the worse version', () => {
  const live = toastStep(null, fault('speed', 1), 0);
  const worse = toastStep(live, fault('speed', 2), 400);
  assert.deepEqual([worse.sev, worse.fault.sev, worse.count, worse.t], [2, 2, 2, 400]);
  const milder = toastStep(worse, fault('speed', 1), 800);
  assert.deepEqual([milder.sev, milder.fault.sev, milder.count], [2, 2, 3]);
});

test('a fault card says how bad it is, what happened and which key explains it', () => {
  const html = cardHtml(YELLOW, 3, { key: 'T' });
  assert.match(html, /Schwerer Fehler/);
  assert.match(html, /Serious fault/);
  assert.match(html, /Bei Gelb gefahren/);
  assert.match(html, /×3/);
  assert.match(html, /Erklärung mit/);
  assert.match(html, /Explanation:/);
  assert.match(html, /<kbd class="kc">T<\/kbd>/);
  assert.doesNotMatch(cardHtml(YELLOW, 1, { key: 'T' }), /×/);
});

test('on touch the fault card shows no key', () => {
  const html = cardHtml(YELLOW, 1, { key: 'T', touch: true });
  assert.match(html, /Erklärung ansehen/);
  assert.match(html, /See explanation/);
  assert.doesNotMatch(html, /<kbd/);
});

test('praise is one line without a severity or a key', () => {
  const html = cardHtml({ ...YELLOW, sev: 0 }, 1, { key: 'T' });
  assert.doesNotMatch(html, /<kbd|class="tl"|class="tk"/);
});

test('the card class carries the severity and marks notes', () => {
  assert.equal(cardClass({ code: 'mir', sev: 1 }), 'toast s1');
  assert.equal(cardClass({ code: 'red', sev: 3 }), 'toast s3');
  assert.equal(cardClass({ code: 'nav', sev: 0 }), 'toast s0 note');
});
