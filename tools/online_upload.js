import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_MB = 60;
const TOKEN_FILES = [path.join(os.homedir(), '.config', 'glowlane', 'mapillary-token')];
const PUBLIC_MAIL =
  /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|gmx|web|posteo|proton(mail)?|users\.noreply\.github)\./;
const SKILL_LINKS = ['.agents/skills', '.claude/skills'];
const NOBODY = { name: 'Test run', email: 'test-run@example.invalid' };

const SECRETS = [
  ['a personal folder', /(\/Users\/|\/home\/|[A-Z]:\\{1,2}Users\\{1,2})(?!runner\b)[\w.-]+/],
  ['a private key', /BEGIN [A-Z ]*PRIVATE KEY/],
  ['a GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20})/],
  ['a Mapillary token', /MLY\|[0-9]/],
  ['an access key', /\b(AKIA[0-9A-Z]{16}|AIza[\w-]{35}|sk-[\w-]{20}|xox[abpr]-[\w-]{10})/],
];

export class Stop extends Error {}

const lines = (text) => text.split('\n').filter(Boolean);

export function gitIn(cwd) {
  return (args, { env = {}, input } = {}) =>
    execFileSync('git', args, {
      cwd,
      input,
      encoding: 'utf8',
      maxBuffer: 1 << 30,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
    });
}

const setting = (git, name) => {
  try {
    return lines(git(['config', '--get-all', name]));
  } catch {
    return [];
  }
};

function ownWords(git) {
  const mails = setting(git, 'user.email');
  const firms = mails.map((mail) => mail.split('@')[1]).filter((domain) => domain && !PUBLIC_MAIL.test(domain));
  const tokens = [
    process.env.MAPILLARY_TOKEN,
    ...TOKEN_FILES.map((f) => fs.existsSync(f) && fs.readFileSync(f, 'utf8')),
  ];
  return [
    ...tokens.filter((t) => t && t.trim()).map((t) => ['a token of this computer', t.trim()]),
    ...mails.map((mail) => ['your e-mail address', mail]),
    ...firms.map((domain) => ['an address of your own domain', '@' + domain]),
    ...setting(git, 'online.refuse').map((word) => ['a word from git config online.refuse', word]),
  ];
}

export function addedLines(diff) {
  const added = [];
  let file = '';
  let line = 0;
  let inHunk = false;
  for (const row of diff.split('\n')) {
    if (row.startsWith('diff --git ')) inHunk = false;
    const hunk = row.match(/^@@ -\S+ \+(\d+)/);
    if (hunk) {
      line = Number(hunk[1]);
      inHunk = true;
    } else if (!inHunk && row.startsWith('+++ ')) file = row.slice(4).replace(/^b\//, '').trim();
    else if (inHunk && row.startsWith('+')) added.push({ file, line: line++, text: row.slice(1) });
  }
  return added;
}

export function findPrivate(added, words = []) {
  const found = [];
  for (const { file, line, text } of added) {
    for (const [what, pattern] of SECRETS) if (pattern.test(text)) found.push(`${what} in ${file}:${line}`);
    for (const [what, word] of words) if (text.includes(word)) found.push(`${what} in ${file}:${line}`);
  }
  return found;
}

function contains(git, base) {
  try {
    git(['merge-base', '--is-ancestor', base, 'HEAD']);
    return true;
  } catch {
    return false;
  }
}

export function snapshot(cwd, base, name = 'work') {
  const root = gitIn(cwd)(['rev-parse', '--show-toplevel']).trim();
  const git = gitIn(root);
  if (git(['status', '--porcelain', '--untracked-files=no']).trim()) throw new Stop('Commit your changes first.');
  if (!contains(git, base))
    throw new Stop('Your branch does not contain the newest main, so the result would be wrong. Merge main first.');
  const hidden = git(['ls-files', '-z', '--cached', '--ignored', '--exclude-standard']).split('\0').filter(Boolean);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'online-'));
  const env = { GIT_INDEX_FILE: path.join(folder, 'index') };
  let tree;
  try {
    git(['read-tree', 'HEAD'], { env });
    if (hidden.length)
      git(['update-index', '--force-remove', '-z', '--stdin'], { env, input: hidden.join('\0') + '\0' });
    tree = git(['write-tree'], { env }).trim();
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  const links = lines(git(['ls-tree', '-r', tree]))
    .filter((row) => row.startsWith('120000'))
    .map((row) => row.split('\t')[1])
    .filter((file) => {
      const target = git(['cat-file', 'blob', `${tree}:${file}`]);
      return /^(\/|\w:|.*\.\.)/.test(target) && !(SKILL_LINKS.includes(file) && target === '../skills');
    });
  if (links.length) throw new Stop(`These links lead out of the project, remove them from git: ${links.join(', ')}`);
  const diff = (extra) =>
    git([
      '-c',
      'core.quotePath=false',
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--no-color',
      ...extra,
      base,
      tree,
    ]);
  const patch = diff(['--text', '--unified=0', '--src-prefix=a/', '--dst-prefix=b/']);
  const added = addedLines(patch);
  const found = findPrivate(added, ownWords(git));
  if (found.length)
    throw new Stop(
      `The project is public, so this must not be uploaded:\n  ${[...new Set(found)].slice(0, 20).join('\n  ')}`,
    );
  const megabytes = Math.round(added.reduce((sum, { text }) => sum + text.length, 0) / 1e6);
  if (megabytes > MAX_MB) throw new Stop(`${megabytes} MB of changes are too much, the limit is ${MAX_MB} MB.`);
  const commit = git(['commit-tree', tree, '-p', base, '-m', `Test run: ${name}`], {
    env: {
      GIT_AUTHOR_NAME: NOBODY.name,
      GIT_AUTHOR_EMAIL: NOBODY.email,
      GIT_COMMITTER_NAME: NOBODY.name,
      GIT_COMMITTER_EMAIL: NOBODY.email,
    },
  }).trim();
  const untracked = lines(git(['ls-files', '--others', '--exclude-standard']));
  return { commit, hidden, untracked, size: diff(['--shortstat']).trim() };
}

export const branchFor = (branch) =>
  'wip/' +
  (branch
    .toLowerCase()
    .replace(/^wip\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'work');
