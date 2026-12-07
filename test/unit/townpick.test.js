import test from 'node:test';
import assert from 'node:assert/strict';
import { townNeedsBuild } from '../../js/ui/seedui.js';

const built = (builtTown, builtStyle) => ({ builtTown, builtStyle, wantNew: false });

test('picking another real town needs a new build before the drive', () => {
  assert.equal(townNeedsBuild({ pick: 'hanau', ...built('offenbach', 'vorstadt') }), true);
  assert.equal(townNeedsBuild({ pick: 'offenbach', ...built(null, 'klein') }), true);
});

test('keeping the real town that is already built needs no new build', () => {
  assert.equal(townNeedsBuild({ pick: 'offenbach', ...built('offenbach', 'vorstadt') }), false);
});

test('leaving a real town for a generated one needs a new build, even when the style matches', () => {
  assert.equal(townNeedsBuild({ pick: 'vorstadt', ...built('offenbach', 'vorstadt') }), true);
  assert.equal(townNeedsBuild({ pick: 'auto', ...built('hanau', 'klein') }), true);
});

test('a generated town only needs a new build when its style changes or a surprise town is wanted', () => {
  assert.equal(townNeedsBuild({ pick: 'alt', ...built(null, 'alt') }), false);
  assert.equal(townNeedsBuild({ pick: 'dorf', ...built(null, 'alt') }), true);
  assert.equal(townNeedsBuild({ pick: 'auto', ...built(null, 'alt') }), false);
  assert.equal(townNeedsBuild({ pick: 'auto', builtTown: null, builtStyle: 'alt', wantNew: true }), true);
});
