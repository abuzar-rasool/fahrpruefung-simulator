import { MAP } from '../js/core/map.js';
import { SIM } from '../js/core/state.js';
import { EX } from '../js/sim/examiner.js';
import { AP } from '../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../js/sim/drive.js';
import { useCity } from '../test/helpers/fingerprint.js';
import { stopText, watchStops } from '../test/helpers/longest-stop.js';

const USAGE = `node tools/city_drives.js <city|exam> <seeds, e.g. 1-10 or 2,5>
  drives the demonstration exams in the whole city of Offenbach and fails when one does not finish
  or gets a serious fault; a drive that meets the soft edge of the city fails too`;

const kind = process.argv[2];
const list = (process.argv[3] || '').split(',').flatMap((part) => {
  const [a, b] = part.split('-').map(Number);
  return Array.from({ length: (b || a) - a + 1 }, (_, i) => a + i);
});
if (!/^(city|exam|full)$/.test(kind || '') || !list.length || list.some((s) => !(s > 0))) {
  console.log(USAGE);
  process.exit(2);
}

const bad = [];
for (const seed of list) {
  SIM.opt.townStyle = 'auto';
  const t0 = process.cpuUsage();
  useCity(seed, kind);
  const plan = MAP.info.plan || {};
  startSimDrive('demo');
  const edge = [];
  EX.onSay = (de) => {
    if (
      /^(Bitte wenden Sie, sobald es möglich ist|An der nächsten Ausfahrt bitte raus|Wir fahren hier weiter)\./.test(de)
    )
      edge.push(`${de.split(',')[0].split('.')[0]}@${Math.round(EX.t)}`);
  };
  const stops = watchStops();
  for (let steps = 0; steps < 60 * 90 * 60 && EX.phase === 'drive' && !EX.crash && AP.on; steps++) {
    driveStep(1 / 60, {}, null);
    stops.step();
  }
  const serious = EX.faults.filter((f) => f.sev >= 2).map((f) => `${f.code}${f.sev}@${Math.round(f.t)} ${f.road}`);
  const minor = EX.faults.filter((f) => f.sev === 1).map((f) => f.code);
  const ok = EX.phase === 'done' && !EX.crash && !serious.length && !edge.length;
  if (!ok) bad.push(`node tools/city_drives.js ${kind} ${seed}`);
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${kind} ${seed}: ${plan.turn}/${plan.area} phase ${EX.phase}${EX.crash ? ' crash' : ''}, ${(EX.t / 60).toFixed(1)} min, ${stopText(stops.longest)}, ` +
      `serious [${serious.join(', ')}], minor ${minor.length} [${minor.join(' ')}], ` +
      (edge.length ? `soft edge [${edge.join(', ')}], ` : '') +
      `${Math.round(process.cpuUsage(t0).user / 1e6)} s CPU`,
  );
}
for (const command of bad) console.log(`${process.env.GITHUB_ACTIONS ? '::warning::' : ''}Drive it again: ${command}`);
process.exitCode = bad.length ? 1 : 0;
