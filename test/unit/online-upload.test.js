import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Stop, branchFor, gitIn, snapshot } from '../../tools/online_upload.js';

const MAIL = 'learner@driving.example';

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'online-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = gitIn(dir);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const commit = () => {
    git(['add', '--all', '--force']);
    git(['commit', '-q', '-m', 'A step']);
    return git(['rev-parse', 'HEAD']).trim();
  };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.name', 'Learner']);
  git(['config', 'user.email', MAIL]);
  git(['config', 'commit.gpgsign', 'false']);
  write('game.js', 'drive();\n');
  write('.gitignore', 'private/\n');
  const base = commit();
  return { dir, git, write, commit, base, exclude: (text) => write('.git/info/exclude', text) };
}

const refusal = (dir, base) => {
  try {
    snapshot(dir, base);
  } catch (error) {
    assert.ok(error instanceof Stop, error.stack);
    return error.message;
  }
  return null;
};

test('online run: one commit on top of main goes up, without the history, the name or the address of its author', (t) => {
  const { dir, git, write, commit, base } = project(t);
  write('game.js', 'drive();\nbrake();\n');
  commit();
  write('game.js', 'drive();\nstop();\n');
  commit();
  const sent = snapshot(dir, base, 'wip/stop').commit;
  assert.equal(git(['rev-parse', `${sent}^`]).trim(), base);
  assert.equal(git(['show', `${sent}:game.js`]), 'drive();\nstop();\n');
  assert.doesNotMatch(git(['cat-file', 'commit', sent]), /Learner|driving\.example/);
  assert.equal(git(['status', '--porcelain']), '', 'the work folder and its index stay as they were');
});

test('online run: files that git ignores stay at home, even when somebody committed them', (t) => {
  const { dir, git, write, commit, base, exclude } = project(t);
  exclude('/notes\n/PLAN.md\n');
  write('private/plan.txt', 'a secret plan\n');
  write('notes/deep/idea.md', 'an idea\n');
  write('PLAN.md', 'the plan\n');
  write('docs/PLAN.md', 'a public plan\n');
  commit();
  const { commit: sent, hidden } = snapshot(dir, base);
  assert.deepEqual(hidden.sort(), ['PLAN.md', 'notes/deep/idea.md', 'private/plan.txt']);
  assert.deepEqual(git(['ls-tree', '-r', '--name-only', sent]).trim().split('\n').sort(), [
    '.gitignore',
    'docs/PLAN.md',
    'game.js',
  ]);
});

test('online run: secrets, personal folders and addresses stop the upload, and the message does not repeat them', (t) => {
  const { dir, git, write, commit, base } = project(t);
  git(['config', '--add', 'online.refuse', '@company.example']);
  const faults = {
    'a personal folder': ['/Users' + '/learner/game', '/home' + '/learner/game', 'C:' + '\\Users\\learner'],
    'a private key': ['-----BEGIN RSA ' + 'PRIVATE KEY-----'],
    'a GitHub token': ['ghp' + '_' + 'a1B2'.repeat(9), 'github_pat' + '_' + 'a1B2'.repeat(9)],
    'a Mapillary token': ['MLY' + '|1234|abc'],
    'an access key': ['AKIA' + 'ABCDEFGHIJKLMNOP'],
    'your e-mail address': [MAIL],
    'an address of your own domain': ['colleague@driving.example'],
    'a word from git config online.refuse': ['somebody@company.example'],
  };
  for (const [what, examples] of Object.entries(faults))
    for (const example of examples) {
      write('tools/new file.js', `one();\nconst a = '${example}';\n`);
      commit();
      const message = refusal(dir, base);
      assert.ok(message?.includes(`${what} in tools/new file.js:2`), `${what}: ${message}`);
      assert.ok(!message.includes(example), 'the secret itself is not printed');
    }
  write('tools/new file.js', "const home = '/home/runner/work';\n++counter;\n");
  commit();
  assert.equal(refusal(dir, base), null);
});

test('online run: a secret is found in a binary file and behind a line that looks like a file name', (t) => {
  const { dir, write, commit, base } = project(t);
  write('picture.bin', Buffer.concat([Buffer.from([0, 255, 0, 10]), Buffer.from('MLY' + '|99|x\n')]));
  commit();
  assert.match(refusal(dir, base), /a Mapillary token in picture\.bin/);
  write('picture.bin', 'clean\n');
  write('list.txt', `++ other.txt\n${'MLY' + '|99|x'}\n`);
  commit();
  assert.match(refusal(dir, base), /a Mapillary token in list\.txt:2/);
});

test('online run: a token that this computer keeps for the city tools stops the upload', (t) => {
  const { dir, write, commit, base } = project(t);
  const before = process.env.MAPILLARY_TOKEN;
  t.after(() => (before === undefined ? delete process.env.MAPILLARY_TOKEN : (process.env.MAPILLARY_TOKEN = before)));
  process.env.MAPILLARY_TOKEN = 'plain-looking-token\n';
  write('game.js', "load('plain-looking-token');\n");
  commit();
  assert.match(refusal(dir, base), /a token of this computer in game\.js:1/);
});

test('online run: open changes, links out of the project and too much data stop the upload', (t) => {
  const { dir, write, commit, base } = project(t);
  write('game.js', 'half();\n');
  assert.match(refusal(dir, base), /Commit your changes/);
  commit();
  fs.symlinkSync('../../elsewhere', path.join(dir, 'packages'));
  commit();
  assert.match(refusal(dir, base), /links lead out of the project.*packages/);
  fs.rmSync(path.join(dir, 'packages'));
  write('huge.txt', ('x'.repeat(999) + '\n').repeat(62000));
  commit();
  assert.match(refusal(dir, base), /62 MB of changes/);
});

test('online run: the two links to the skills folder go up, any other target or place stops', (t) => {
  const { dir, git, write, commit, base } = project(t);
  const link = (target, name) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.symlinkSync(target, path.join(dir, name));
  };
  write('skills/one/SKILL.md', 'Do this.\n');
  link('../skills', '.agents/skills');
  link('../skills', '.claude/skills');
  commit();
  const sent = snapshot(dir, base).commit;
  assert.match(git(['ls-tree', '-r', '--name-only', sent]), /\.agents\/skills\n\.claude\/skills\n/);
  link('../skills', 'docs/skills');
  commit();
  assert.match(refusal(dir, base), /links lead out of the project.*: docs\/skills$/);
  fs.rmSync(path.join(dir, 'docs/skills'));
  fs.rmSync(path.join(dir, '.claude/skills'));
  link('../../skills', '.claude/skills');
  commit();
  assert.match(refusal(dir, base), /links lead out of the project.*: \.claude\/skills$/);
});

test('online run: a branch without the newest main has to take it in first', (t) => {
  const { dir, git, write, commit, base } = project(t);
  git(['switch', '-q', '-c', 'work']);
  write('game.js', 'steer();\n');
  commit();
  git(['switch', '-q', 'main']);
  write('news.js', 'horn();\n');
  const newest = commit();
  git(['switch', '-q', 'work']);
  assert.match(refusal(dir, newest), /does not contain the newest main/);
  git(['merge', '-q', '--no-edit', 'main']);
  assert.equal(refusal(dir, newest), null);
  assert.equal(refusal(dir, base), null);
});

test('online run: every branch name becomes one short branch below wip/', () => {
  assert.equal(branchFor('dev/Online_Work'), 'wip/dev-online-work');
  assert.equal(branchFor('wip/again'), 'wip/again');
  assert.equal(branchFor('ä/ö'), 'wip/work');
  assert.ok(branchFor('x'.repeat(200)).length <= 64);
});
