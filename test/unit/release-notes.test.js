import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseNotes } from '../../tools/release_notes.js';

const changelog =
  '# Changelog\n\n## 1.10.0 (2026-12-22)\n\n### Added\n- Skyline\n\n## 1.1.0 (2026-11-01)\n\n- First lesson\n';

test('a release takes exactly its own changelog section', () => {
  assert.equal(releaseNotes(changelog, 'v1.10.0'), '### Added\n- Skyline\n');
  assert.equal(releaseNotes(changelog, 'v1.1.0'), '- First lesson\n');
});

test('a tag without a changelog section stops the release', () => {
  assert.throws(() => releaseNotes(changelog, 'v1.1'), /no section for v1\.1/);
});
