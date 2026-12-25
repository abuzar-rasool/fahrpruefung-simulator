import test from 'node:test';
import assert from 'node:assert/strict';

const page = (hidden) => {
  const doc = { hidden, addEventListener: (type, hear) => (doc.hear = hear) };
  return doc;
};
globalThis.document = page(false);
const { hiddenTime } = await import('../../js/app/hidden-time.js');

test('time in a hidden tab counts from the page start, also when the tab opened in the background', () => {
  let now = 40;
  const doc = page(true);
  const hidden = hiddenTime(doc, () => now);
  now = 1000;
  assert.equal(hidden(), 1000);
  const turn = (away, at) => {
    now = at;
    doc.hidden = away;
    doc.hear();
  };
  turn(false, 2000);
  now = 5000;
  assert.equal(hidden(), 2000);
  turn(true, 6000);
  turn(false, 6500);
  now = 9000;
  assert.equal(hidden(), 2500);
});
