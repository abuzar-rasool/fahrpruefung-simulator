import { execFileSync } from 'node:child_process';
import path from 'node:path';

const USAGE = `node tools/same_tree.js <artifact name> [job name]
  prints the address of an earlier green run of this project that kept an artifact with this name, or nothing
  with a job name: only a run in which this job passed too`;
const WORKFLOW = '.github/workflows/ci.yml';

export const candidates = (artifacts, own) =>
  artifacts
    .filter(({ expired, workflow_run: run }) => !expired && run && String(run.id) !== String(own))
    .filter(({ workflow_run: run }) => run.repository_id === run.head_repository_id)
    .map(({ workflow_run: run }) => run.id);

export const trusted = (run) => run.path === WORKFLOW && run.status === 'completed' && run.conclusion === 'success';

export const passedJob = (jobs, name) => jobs.some((job) => job.name === name && job.conclusion === 'success');

function main([name, job]) {
  if (!name) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: own } = process.env;
  const ask = (address) =>
    JSON.parse(execFileSync('gh', ['api', `repos/${repo}/actions/${address}`], { encoding: 'utf8' }));
  const { artifacts } = ask(`artifacts?per_page=30&name=${encodeURIComponent(name)}`);
  for (const id of candidates(artifacts, own)) {
    const run = ask(`runs/${id}`);
    if (!trusted(run)) continue;
    if (job && !passedJob(ask(`runs/${id}/jobs?per_page=100`).jobs, job)) continue;
    console.log(run.html_url);
    return;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main(process.argv.slice(2));
