import test from 'node:test';
import assert from 'node:assert/strict';
import { ANALYTICS, countPhoneVisit } from '../../js/app/usage.js';

function scriptsLoadedAt(hostname) {
  const loaded = [];
  const before = { location: globalThis.location, document: globalThis.document };
  Object.assign(globalThis, {
    location: { hostname },
    document: { createElement: () => ({}), head: { appendChild: (script) => loaded.push(script.src) } },
  });
  try {
    countPhoneVisit('de');
  } finally {
    Object.assign(globalThis, before);
  }
  return loaded;
}

test('a visit to the live site is counted, a visit to a local address is not', () => {
  assert.deepEqual(scriptsLoadedAt('abuzar-rasool.github.io'), [ANALYTICS.assets + '/static/array.js']);
  for (const local of ['localhost', '127.0.0.1', '[::1]']) assert.deepEqual(scriptsLoadedAt(local), [], local);
});
