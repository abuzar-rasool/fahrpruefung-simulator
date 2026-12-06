import fs from 'node:fs';
import path from 'node:path';
import { serve, browser, waitFor } from '../test/helpers/browser.js';

const ROOT = path.join(import.meta.dirname, '..');
const [range = '1-10', mode = 'exam', pre = '', cond = '', maxS = '2400'] = process.argv.slice(2);
const [a, b = a] = range.split('-').map(Number);
const bot = fs.readFileSync(path.join(ROOT, 'tools', 'testbot.js'), 'utf8');

const srv = await serve();
const br = await browser();
const page = await (
  await br.newContext({ viewport: { width: 1280, height: 800 }, bypassCSP: true, locale: 'de-DE' })
).newPage();
let errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text());
  if (m.type() === 'log' && /^BOTLOG/.test(m.text())) console.log(m.text());
});

let faults = 0;
let clean = 0;
for (let seed = a; seed <= b; seed++) {
  errs = [];
  await page.goto(srv.url + '?nointro&seed=' + seed + (process.env.BOT_TOWN ? '&town=' + process.env.BOT_TOWN : ''));
  await waitFor(page, () => !!window.renderer, 60000);
  await page.waitForTimeout(1000);
  let r;
  try {
    r = await page.evaluate(
      ([seed, bot, mode, pre, cond, maxS]) => {
        Math.random = mulberry32(seed * 7919);
        startDrive(mode);
        eval(bot);
        BOT.maxErr = 0;
        if (pre) eval(pre);
        const out = [];
        const until = cond ? eval('(' + cond + ')') : () => EX.phase !== 'drive';
        for (let guard = 0; guard < 30; guard++) {
          out.push(BOT.run(until, +maxS));
          if (SIM.state === 'crash') {
            out.push('CRASH ' + EX.crash.de + ' @' + (P.e && P.e.id));
            recover();
            continue;
          }
          break;
        }
        if (SIM.state === 'drive') SIM.state = 'pause';
        return {
          out,
          phase: EX.phase,
          t: EX.t,
          left: EX.plan.length,
          info: JSON.stringify(MAP.info.route),
          faults: EX.faults
            .filter((f) => f.sev > 0)
            .map((f) => f.code + f.sev + '@' + f.road + '/' + f.t.toFixed(0) + ' ' + f.en),
          good: EX.faults.filter((f) => f.sev === 0).map((f) => f.code),
          signTraps: EX.faults.filter((f) => f.code === 'trapok').length,
        };
      },
      [seed, bot, mode, pre, cond, maxS],
    );
  } catch (e) {
    console.log('town', seed, 'ERROR', String(e).slice(0, 400));
    continue;
  }
  faults += r.faults.length;
  if (r.phase === 'done' && !r.faults.length && !errs.length) clean++;
  console.log(
    'town',
    seed,
    'phase',
    r.phase,
    't',
    r.t.toFixed(0),
    'left',
    r.left,
    'faults',
    r.faults.length,
    'sign traps obeyed',
    r.signTraps,
    r.info,
    errs.length ? 'PAGE ERRORS ' + JSON.stringify(errs.slice(0, 3)) : '',
  );
  for (const f of r.faults) console.log('   F', f);
  if (r.faults.length || r.phase !== 'done') console.log('    ', r.out[r.out.length - 1]);
  for (const o of r.out) if (/CRASH/.test(o)) console.log('    ', o);
  if (process.env.V) console.log('   good', r.good.join(','));
  if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'end_' + seed + '.png') });
}
console.log('TOTAL faults', faults, 'clean towns', clean, '/', b - a + 1);
await br.close();
srv.close();
process.exitCode = clean === b - a + 1 ? 0 : 1;
