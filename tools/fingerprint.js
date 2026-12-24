import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CITY_DRIVES_FILE, CITY_SEEDS, driveTrace, readJson, writeJson } from '../test/helpers/fingerprint.js';
import { addAll } from '../js/core/util.js';

const USAGE = `node tools/fingerprint.js <command>
  check-city   drive the ${CITY_SEEDS.length} demonstration exams in the whole city of Offenbach and compare with test/fingerprints/city-drives.json
  write-city   drive them and write test/fingerprints/city-drives.json`;

function runJobs(jobs, freshWorkerEach) {
  const cores = +process.env.FINGERPRINT_WORKERS || Math.max(1, (os.availableParallelism?.() || os.cpus().length) - 1);
  const count = freshWorkerEach ? jobs.length : Math.min(jobs.length, cores);
  const parts = Array.from({ length: count }, (_, i) => jobs.filter((_, j) => j % count === i));
  let done = 0;
  let next = 0;
  const runPart = (part) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: part });
      const results = [];
      worker.on('message', (r) => {
        results.push(r);
        done++;
        process.stderr.write(`\r${done}/${jobs.length}`);
      });
      worker.on('error', reject);
      worker.on('exit', (code) => (code ? reject(new Error('worker exit ' + code)) : resolve(results)));
    });
  const pool = Array.from({ length: Math.min(cores, parts.length) }, async () => {
    const out = [];
    while (next < parts.length) addAll(out, await runPart(parts[next++]));
    return out;
  });
  return Promise.all(pool).then((lists) => {
    process.stderr.write('\n');
    return lists.flat();
  });
}

function work(jobs) {
  for (const job of jobs) parentPort.postMessage({ ...job, result: driveTrace(job.seed) });
}

async function drives() {
  const out = {};
  for (const r of await runJobs(
    CITY_SEEDS.map((seed) => ({ seed })),
    true,
  ))
    out[r.seed] = r.result;
  return Object.fromEntries(CITY_SEEDS.map((seed) => [String(seed), out[seed]]));
}

function compare(name, expected, actual, describe) {
  const bad = [];
  for (const key of Object.keys(actual))
    if (JSON.stringify(expected[key]) !== JSON.stringify(actual[key])) bad.push(describe(key));
  if (!bad.length) {
    console.log(`${name}: all match`);
    return;
  }
  console.log(`${name}: ${bad.length} differ\n` + bad.join('\n'));
  process.exitCode = 1;
}

async function main(command) {
  const t0 = Date.now();
  if (command === 'write-city') writeJson(CITY_DRIVES_FILE, await drives());
  else if (command === 'check-city') {
    const expected = readJson(CITY_DRIVES_FILE);
    const actual = await drives();
    compare('city drives', expected, actual, (seed) => `  seed ${seed}: ${JSON.stringify(actual[seed])}`);
  } else {
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  console.log(`${command} took ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (isMainThread) await main(process.argv[2]);
else work(workerData);
