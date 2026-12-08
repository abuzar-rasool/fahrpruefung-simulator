import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  ALL_SEEDS,
  CITY_DRIVES_FILE,
  CITY_SEEDS,
  DRIVES_FILE,
  DRIVE_SEEDS,
  STYLES,
  TOWNS_FILE,
  driveTrace,
  readJson,
  townFingerprint,
  writeJson,
} from '../test/helpers/fingerprint.js';

const USAGE = `node tools/fingerprint.js <command>
  check          build all ${ALL_SEEDS.length * STYLES.length} generated towns and compare with test/fingerprints/towns.json
  write          build them and write test/fingerprints/towns.json (only when a town change is wanted)
  check-drives   drive the ${DRIVE_SEEDS.length} demonstration exams and compare with test/fingerprints/drives.json
  write-drives   drive them and write test/fingerprints/drives.json (only when a driving change is wanted)
  check-city     drive the ${CITY_SEEDS.length} demonstration exams in the whole city of Offenbach and compare with test/fingerprints/city-drives.json
  write-city     drive them and write test/fingerprints/city-drives.json`;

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
    while (next < parts.length) out.push(...(await runPart(parts[next++])));
    return out;
  });
  return Promise.all(pool).then((lists) => {
    process.stderr.write('\n');
    return lists.flat();
  });
}

function work(jobs) {
  for (const job of jobs)
    parentPort.postMessage(
      job.drive
        ? { ...job, result: driveTrace(job.seed, !!job.city) }
        : { ...job, result: townFingerprint(job.seed, job.style) },
    );
}

async function towns() {
  const jobs = STYLES.flatMap((style) => ALL_SEEDS.map((seed) => ({ style, seed })));
  const out = Object.fromEntries(STYLES.map((style) => [style, {}]));
  for (const r of await runJobs(jobs)) out[r.style][r.seed] = r.result;
  for (const style of STYLES)
    out[style] = Object.fromEntries(ALL_SEEDS.map((seed) => [String(seed), out[style][seed]]));
  return out;
}

async function drives(city = false) {
  const seeds = city ? CITY_SEEDS : DRIVE_SEEDS;
  const out = {};
  for (const r of await runJobs(
    seeds.map((seed) => ({ seed, drive: true, city })),
    true,
  ))
    out[r.seed] = r.result;
  return Object.fromEntries(seeds.map((seed) => [String(seed), out[seed]]));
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
  if (command === 'write') writeJson(TOWNS_FILE, await towns());
  else if (command === 'write-drives') writeJson(DRIVES_FILE, await drives());
  else if (command === 'write-city') writeJson(CITY_DRIVES_FILE, await drives(true));
  else if (command === 'check') {
    const expected = readJson(TOWNS_FILE);
    const actual = await towns();
    const flat = (data) =>
      Object.fromEntries(STYLES.flatMap((st) => ALL_SEEDS.map((s) => [st + ' ' + s, data[st][s]])));
    compare('towns', flat(expected), flat(actual), (key) => '  ' + key);
  } else if (command === 'check-drives') {
    const expected = readJson(DRIVES_FILE);
    const actual = await drives();
    compare('drives', expected, actual, (seed) => `  seed ${seed}: ${JSON.stringify(actual[seed])}`);
  } else if (command === 'check-city') {
    const expected = readJson(CITY_DRIVES_FILE);
    const actual = await drives(true);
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
