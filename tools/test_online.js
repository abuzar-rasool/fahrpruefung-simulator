import { execFileSync } from 'node:child_process';
import { Stop, branchFor, gitIn, snapshot } from './online_upload.js';
import { bringBack, tidyCaches } from './city_online.js';

const USAGE = `npm run test:online              every test that your change can reach, on GitHub
npm run test:online -- deep      the long drives and the bot exams
npm run test:online -- cities    the check of every city
npm run city:online -- bamberg munich   builds and checks these cities on GitHub and brings the files back
npm run city:online -- munich --fresh   the same, with all raw data loaded again; the same city twice compares two builds
npm run test:online -- check     only show what would be uploaded
npm run test:online -- clean     remove the upload branch, for example after you stopped the command
GitHub gets one snapshot of your last commit, without history, on the branch wip/<your branch>.`;

const KINDS = { ci: 'ci.yml', deep: 'deep.yml', cities: 'cities.yml', build: 'cities.yml' };
const LOOK_EVERY = 30;
const git = gitIn(process.cwd());
const pause = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

function gh(args) {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    if (error.code === 'ENOENT') throw new Stop('Install the GitHub command line tool first: https://cli.github.com');
    throw error;
  }
}
const ask = (args) => JSON.parse(gh(args));
const attempt = (run, otherwise) => {
  try {
    return run();
  } catch (error) {
    if (error instanceof Stop) throw error;
    return otherwise(error);
  }
};

function whereToRun() {
  attempt(
    () => gh(['auth', 'status']),
    () => {
      throw new Stop('Sign in first: gh auth login');
    },
  );
  const fields = 'nameWithOwner,viewerPermission,parent,url';
  const origin = git(['remote', 'get-url', 'origin']).trim();
  const here = ask(['repo', 'view', origin, '--json', fields]);
  const project = here.parent ? `${here.parent.owner.login}/${here.parent.name}` : here.nameWithOwner;
  if (['ADMIN', 'MAINTAIN', 'WRITE'].includes(here.viewerPermission))
    return { project, target: here.nameWithOwner, remote: 'origin' };
  const user = gh(['api', 'user', '--jq', '.login']);
  const own = attempt(
    () => ask(['repo', 'view', `${user}/${project.split('/')[1]}`, '--json', fields]),
    () => null,
  );
  if (!own?.parent) throw new Stop(`You cannot write to ${project}. Make your own copy first: gh repo fork ${project}`);
  return { project, target: own.nameWithOwner, remote: own.url + '.git' };
}

function checkRunnable(target, file) {
  const state = attempt(
    () => gh(['api', `repos/${target}/actions/workflows/${file}`, '--jq', '.state']),
    () => 'missing',
  );
  if (state !== 'active')
    throw new Stop(
      `GitHub cannot start ${file} in ${target} (${state}). In a fork, open https://github.com/${target}/actions, ` +
        'switch the workflows on, and bring the main branch of the fork up to date (Sync fork).',
    );
}

function releaseRuns(target) {
  return ask(['run', 'list', '-R', target, '--limit', '40', '--json', 'status,headBranch']).filter(
    ({ status, headBranch }) =>
      status !== 'completed' && (headBranch === 'main' || /^(release\/|v\d)/.test(headBranch)),
  ).length;
}

async function findRun(target, file, commit) {
  for (let tries = 0; tries < 20; tries++) {
    const runs = ask(['run', 'list', '-R', target, '--workflow', file, '--commit', commit, '--json', 'databaseId,url']);
    if (runs.length) return runs[0];
    await pause(6);
  }
  throw new Stop('GitHub has not started the run. Try again.');
}

async function follow(target, { databaseId, url }) {
  console.log(`Running: ${url}`);
  let shown = '';
  for (let misses = 0; ;) {
    const run = attempt(
      () => ask(['run', 'view', String(databaseId), '-R', target, '--json', 'status,conclusion,jobs']),
      () => null,
    );
    if (!run && ++misses > 10) throw new Stop(`GitHub does not answer. Look at ${url}`);
    if (run) {
      misses = 0;
      const done = run.jobs.filter((job) => job.status === 'completed').length;
      const now = `${done} of ${run.jobs.length} jobs done`;
      if (now !== shown) console.log((shown = now));
      if (run.status === 'completed') return run;
    }
    await pause(LOOK_EVERY);
  }
}

function report(target, { databaseId, url }, { conclusion, jobs }) {
  console.log(`\nResult: ${conclusion}  ${url}`);
  for (const job of jobs)
    if (!['success', 'skipped'].includes(job.conclusion)) console.log(`  ${job.conclusion}: ${job.name}`);
  if (conclusion === 'cancelled') console.log('A newer run of the same branch stops the older one.');
  if (conclusion === 'failure') console.log(`Read why: gh run view ${databaseId} -R ${target} --log-failed`);
}

function removeBranch(remote, ref, commit) {
  attempt(
    () =>
      git([
        'push',
        '-q',
        ...(commit ? [`--force-with-lease=refs/heads/${ref}:${commit}`] : []),
        remote,
        `:refs/heads/${ref}`,
      ]),
    () => console.log(`${ref} was not removed: a newer run uses it, or it is gone already.`),
  );
}

async function main([mode = 'ci', ...rest]) {
  const fresh = mode === 'build' && rest.includes('--fresh');
  const cities = rest.filter((word) => word !== '--fresh');
  if ((mode === 'build') !== cities.length > 0 || (!KINDS[mode] && !['check', 'clean'].includes(mode))) {
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const { project, target, remote } = whereToRun();
  const name = git(['branch', '--show-current']).trim() || git(['rev-parse', '--short', 'HEAD']).trim();
  const ref = branchFor(name);
  if (mode === 'clean') {
    removeBranch(remote, ref);
    return;
  }
  git(['fetch', '-q', `https://github.com/${project}.git`, 'main']);
  const { commit, hidden, untracked, size } = snapshot(process.cwd(), git(['rev-parse', 'FETCH_HEAD']).trim(), ref);
  console.log(`Different from main: ${size || 'nothing'}`);
  if (hidden.length) console.log(`Left out, because git ignores them: ${hidden.join(', ')}`);
  if (untracked.length) console.log(`Not in a commit, so not uploaded: ${untracked.join(', ')}`);
  if (mode === 'check') return;
  checkRunnable(target, KINDS[mode]);
  if (releaseRuns(target)) throw new Stop('A release is being tested and goes first. Try again later.');
  git(['push', '-q', '--force', remote, `${commit}:refs/heads/${ref}`]);
  let finished = false;
  try {
    const wanted = cities.length ? ['-f', `build=${cities.join(' ')}`, '-f', `fresh=${fresh}`] : [];
    gh(['workflow', 'run', KINDS[mode], '-R', target, '--ref', ref, ...wanted]);
    const run = await findRun(target, KINDS[mode], commit);
    const result = await follow(target, run);
    report(target, run, result);
    finished = true;
    if (result.conclusion !== 'success') process.exitCode = 1;
    if (mode !== 'build') return;
    attempt(
      () => tidyCaches(gh, target, `refs/heads/${ref}`),
      () => null,
    );
    bringBack(gh, target, run.databaseId);
  } finally {
    if (finished) removeBranch(remote, ref, commit);
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`STOP: ${error instanceof Stop ? error.message : String(error.stderr || error.message).trim()}`);
  process.exitCode = 1;
}
