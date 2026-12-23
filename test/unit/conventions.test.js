import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT = path.join(import.meta.dirname, '..', '..');
const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const PY_COMMENTS = `
import sys, tokenize
for f in sys.argv[1:]:
    with open(f, 'rb') as h:
        for t in tokenize.tokenize(h.readline):
            if t.type == tokenize.COMMENT and not (t.start[0] == 1 and t.string.startswith('#!')):
                print(f + ':' + str(t.start[0]))
`;

test('no comments in Python, shell scripts, workflow files, the page or generated data (ESLint covers JavaScript)', () => {
  const bad = [];
  const py = files.filter((f) => f.endsWith('.py'));
  if (py.length) {
    const r = spawnSync('python3', ['-I', '-c', PY_COMMENTS, ...py], { cwd: ROOT, encoding: 'utf8' });
    if (r.status === 0) bad.push(...r.stdout.split('\n').filter(Boolean));
  }
  for (const f of files) {
    if (/\.(sh|ya?ml)$/.test(f))
      read(f)
        .split('\n')
        .forEach((l, i) => {
          if (/^\s*#/.test(l) && !(i === 0 && l.startsWith('#!'))) bad.push(f + ':' + (i + 1));
        });
    if (f === 'index.html' || f === 'drive.html') {
      const s = read(f);
      if (s.includes('<!--')) bad.push(f + ': <!--');
      for (const m of s.matchAll(/<style>([\s\S]*?)<\/style>/g))
        if (m[1].includes('/*')) bad.push(f + ': /* in <style>');
    }
    if (/^js\/data\/.*\.js$/.test(f) && /^\s*\/[/*]/.test(read(f).slice(0, 200))) bad.push(f);
  }
  assert.deepEqual(bad, []);
});

test('every browser that a tool or test starts is muted, so scripted drives make no sound', () => {
  const launchers = files.filter((f) => /\.(js|mjs)$/.test(f) && /chromium\.launch\(/.test(read(f)));
  assert.ok(launchers.length > 0);
  const loud = launchers.filter((f) => !read(f).includes("'--mute-audio'"));
  assert.deepEqual(loud, []);
});
