import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptText } from '../../js/ui/receipt.js';

const of = (code, sev, n = 1) => Array.from({ length: n }, (_, i) => ({ code, sev, t: i, de: code, en: code }));
const drive = { state: 'fail', seed: 4711, place: ['Offenbach', 'Offenbach'], when: '22.12.2026', address: 'x.de' };

test('the receipt lists every kind of mistake with its number and always costs nothing', () => {
  const bon = receiptText([...of('ind', 1, 2), ...of('offroad', 3)], drive, 'de');
  assert.deepEqual(bon.items, [
    ['1 × Straße verlassen', '0,00'],
    ['2 × Blinker vergessen', '0,00'],
  ]);
  assert.deepEqual(bon.sum, ['Zu zahlen', '0,00 €']);
  assert.equal(bon.stamp, 'NICHT BESTANDEN');
  assert.equal(bon.head[2], 'Strecke Nr. 4711 · 22.12.2026');
  assert.equal(bon.thanks, 'Vielen Dank für deine Fehler!');
});

test('a clean drive, one mistake and a very long list read well in English', () => {
  assert.deepEqual(receiptText([], { ...drive, state: 'pass' }, 'en').items, [['Mistakes: none', '0.00']]);
  assert.equal(receiptText(of('ind', 1), drive, 'en').thanks, 'Thank you for your mistake!');
  const many = Array.from({ length: 12 }, (_, i) => of('unknown fault number ' + i, 1, 1)).flat();
  const bon = receiptText(many, drive, 'en');
  assert.equal(bon.items.length, 9);
  assert.equal(bon.items.at(-1)[0], '4 × other');
  assert.ok(bon.items.every(([name]) => name.length <= 29));
});
