import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CITIES } from '../js/data/cities.js';
import { SITUATIONS } from '../js/sim/situations.js';
import { stopText } from '../test/helpers/longest-stop.js';
import { driveMockTest, useRoute } from '../test/helpers/mock-test.js';
import { placesOnMap, tryPlace } from '../test/helpers/planned-place.js';
import { PLACE_PARTS } from './ci_plan.js';

const MOST_IN_PART = 250;
const USAGE = `node tools/situation_drives.js <numbers, e.g. 1-10 or 2,5> [exam|train|free|without|places] [drives at a time]
  a careful driver drives the mock tests with these route numbers in every city. The table shows how often each
  traffic situation is met. "train" is the mock test with hints, "free" follows the rules of free roam, "without"
  leaves the situations out, to compare the faults.
  Fails on a crash, a serious fault, an unfinished drive, somebody who appears in view, or two things at once.
  "places" drives to the junctions of the whole map where a situation fits, without other traffic, once with care
  and once without looking. Each number is one part of ${PLACE_PARTS}: 1-${PLACE_PARTS} tries every junction of every city, but
  at most ${PLACE_PARTS * MOST_IN_PART} places in a very large city.
  Fails when the careful driver gets a fault that the same way without the situation does not bring, or when the
  situation does not work at more than one place in ten: the careful driver meets nobody, or the other one gets no
  fault for it`;
const KINDS = ['exam', 'train', 'free', 'without', 'places'];
const MOST = { exam: { situations: 6, surprises: 1 }, train: { situations: 12, surprises: 1 } };
const LEAST = 0.9;

const count = (list) => {
  const sums = {};
  for (const name of list) sums[name] = (sums[name] || 0) + 1;
  return Object.entries(sums).sort((a, b) => b[1] - a[1]);
};
const table = (list, per = 1) =>
  list.map(([name, n]) => `${name} ${Number((n * per).toFixed(1))}`).join(', ') || 'none';

const serious = (drive) => drive.faults.filter((f) => /^[a-zA-Z]+\d*[23]@/.test(f));
const drives = {
  problems(drive, kind) {
    const list = [
      ...drive.appeared.map((who) => `in view: ${who}`),
      ...drive.together.map((what) => `at once: ${what}`),
    ];
    if (drive.crash) list.push(`crash: ${drive.crash}`);
    else if (!drive.ended && kind !== 'free') list.push('not finished');
    for (const f of serious(drive)) list.push(`serious: ${f}`);
    for (const [what, most] of Object.entries(MOST[kind] || {}))
      if (drive[what].length > most) list.push(`${drive[what].length} ${what}`);
    return list;
  },
  line(drive) {
    const situations = drive.situations.map(({ id, state }) => (state === 'met' ? id : `${id} (${state})`));
    return [
      `${drive.minutes.toFixed(1)} min`,
      stopText(drive.longestStop),
      `situations ${situations.join(' ') || '-'} of ${drive.planned.length} planned`,
      `surprise ${drive.surprises.join(' ') || '-'}`,
      `faults ${drive.faults.join(', ') || '-'}`,
    ].join(', ');
  },
  totals(all) {
    const { length } = all;
    const met = all.flatMap((d) => d.situations.filter(({ state }) => state === 'met').map(({ id }) => id));
    const faults = all.flatMap((d) => d.faults);
    const codes = faults.map((f) => f.split('@')[0]);
    const during = faults.filter((f) => f.includes(' situation')).length;
    const longest = all.map((d) => d.longestStop).sort((a, b) => b.seconds - a.seconds)[0];
    return [
      `  ${stopText(longest)}`,
      `  faults in 100 drives: ${((faults.length * 100) / length).toFixed(1)} (${table(count(codes), 100 / length)})`,
      `  during a situation: ${during} of ${faults.length}`,
      `  met in 10 drives: ${table(count(met), 10 / length)}`,
      `  surprises in 10 drives: ${table(count(all.flatMap((d) => d.surprises)), 10 / length)}`,
    ].join('\n');
  },
};

const kindOf = ({ name }) => name.split(' ')[0];
const texts = (tried, what) => tried.flatMap((place) => place[what].map((text) => `${place.name}: ${text}`));
const places = {
  problems: ({ tried }) => texts(tried, 'problems'),
  line: ({ tried, of }) =>
    [`${tried.length} of ${of} places`, ...texts(tried, 'known'), ...texts(tried, 'missed')].join('\n       '),
  totals(all) {
    const tried = all.flatMap((route) => route.tried);
    const missed = tried.filter((place) => place.missed.length);
    return `  places: ${table(count(tried.map(kindOf)))}\n  not working: ${table(count(missed.map(kindOf)))}`;
  },
  inAll(all) {
    const tried = all.flatMap((route) => route.tried);
    const works = tried.filter(({ missed }) => !missed.length).length;
    return works < tried.length * LEAST ? [`the situations work at only ${works} of ${tried.length} places`] : [];
  },
};

function drive({ id, seed }, kind) {
  const city = CITIES.find((c) => c.id === id);
  if (kind !== 'places') return driveMockTest(city, seed, kind);
  useRoute(city, 1);
  const all = SITUATIONS.flatMap((sit) => [...placesOnMap(sit.id)]);
  const step = Math.max(PLACE_PARTS, Math.ceil(all.length / MOST_IN_PART));
  return { city: id, seed, of: all.length, tried: all.filter((_, i) => i % step === seed % step).map(tryPlace) };
}

function numbers(text) {
  return text.split(',').flatMap((part) => {
    const [from, to = from] = part.split('-').map(Number);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
}

async function driveAll(jobs, kind, atOnce, onDrive) {
  const oneAfterAnother = () =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: kind });
      const next = () => (jobs.length ? worker.postMessage(jobs.shift()) : resolve(worker.terminate()));
      worker.on('error', reject).on('message', (result) => {
        onDrive(result);
        next();
      });
      next();
    });
  await Promise.all(Array.from({ length: Math.min(jobs.length, atOnce) }, oneAfterAnother));
}

async function main([seeds = '', kind = 'exam', atOnce = availableParallelism()]) {
  const list = numbers(seeds);
  if (!list.length || list.some((s) => !(s > 0)) || !KINDS.includes(kind)) {
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const { problems, line, totals, inAll = () => [] } = kind === 'places' ? places : drives;
  const cities = CITIES.filter((city) => city.mockTest);
  const jobs = list.flatMap((seed) => cities.map(({ id }) => ({ id, seed })));
  const all = [];
  const bad = new Set();
  await driveAll(jobs, kind, +atOnce, (result) => {
    const { city, seed } = result;
    const wrong = problems(result, kind);
    if (wrong.length) bad.add(`node tools/situation_drives.js ${seed} ${kind}`);
    all.push(result);
    const verdict = wrong.length ? 'FAIL' : 'ok  ';
    console.log([`${verdict} ${city} ${seed} ${kind}: ${line(result)}`, ...wrong].join('\n       '));
  });
  for (const { id } of cities) console.log(`${id}\n${totals(all.filter(({ city }) => city === id))}`);
  console.log(`all ${all.length} routes\n${totals(all)}`);
  const wrongInAll = inAll(all);
  for (const text of wrongInAll) console.log(`FAIL ${text}`);
  for (const command of bad)
    console.log(`${process.env.GITHUB_ACTIONS ? '::warning::' : ''}Drive it again: ${command}`);
  process.exitCode = bad.size || wrongInAll.length ? 1 : 0;
}

if (isMainThread) await main(process.argv.slice(2));
else parentPort.on('message', (job) => parentPort.postMessage(drive(job, workerData)));
