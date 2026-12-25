import fs from 'node:fs';
import path from 'node:path';
import { GAME, serve, browser, waitFor } from '../test/helpers/browser.js';

const ROOT = path.join(import.meta.dirname, '..');
const [range = '1-10', mode = 'exam', pre = '', cond = '', maxS = '3600'] = process.argv.slice(2);
const [a, b = a] = range.split('-').map(Number);
const followTrap = mode === 'trap';
const town = process.env.BOT_TOWN
  ? '&town=' + process.env.BOT_TOWN
  : '&town=offenbach&city=1' + (process.env.BOT_ROUTE === 'exam' ? '&route=exam' : '');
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
  await page.goto(srv.url + GAME + '?nointro&mute&seed=' + seed + town);
  await waitFor(page, () => document.documentElement.dataset.street === 'complete', 120000);
  let r;
  try {
    r = await page.evaluate(
      ([seed, bot, mode, pre, cond, maxS, followTrap]) => {
        Math.random = mulberry32(seed * 7919);
        startDrive(followTrap ? 'exam' : mode);
        eval(bot);
        BOT.maxErr = 0;
        BOT.wrong.trap = followTrap;
        if (pre) eval(pre);
        const out = [];
        const stands = [];
        let since = null;
        const around = () =>
          TR.veh
            .map((v) => ({ v, metres: Math.hypot(v.x - P.x, v.z - P.z) }))
            .filter(({ v, metres }) => metres < 30 || (metres < 150 && v.v < 0.5))
            .map(({ v, metres }) =>
              [
                v.type + v.id,
                v.conn?.id || v.e?.id + '/' + v.idx,
                v.s.toFixed(0) + ' of ' + v.poly.len.toFixed(0),
                'v' + v.v.toFixed(1),
                metres.toFixed(0) + 'm',
                'next ' + v.next?.id,
                'stood ' + (v.stuckT || 0).toFixed(0),
                v.waiting ? 'waits ' + (v.waitT || 0).toFixed(0) : '',
                v.lead ? 'for ' + (v.lead === P ? 'the bot' : v.lead.type + v.lead.id) : '',
                v.jamHold ? 'held in a jam' : '',
              ].join(' '),
            );
        const noteStanding = () => {
          if (P.v > 0.3) since = null;
          else since ??= EX.t;
          if (since == null || EX.t - since < 100 || EX.t - (stands.at(-1)?.at ?? 0) < 100) return;
          if (stands.length < 4)
            stands.push({
              since,
              at: EX.t,
              road: P.e?.id,
              way: (P.conn || P.apConn)?.id,
              toLine: P.apDist,
              gear: P.gear,
              hand: P.hand,
              task: EX.task?.type,
              step: EX.plan[0],
              noRoomFor: BOT.me.roomT,
              jam: JAM.on && {
                node: JAM.on.node.id,
                stood: JAM.on.standT,
                until: JAM.on.head.jamHold?.until - TR.time,
              },
              around: around(),
            });
        };
        const entered = () => EX.faults.some((f) => f.code === 'closed' || f.code === 'wrongway');
        const until = cond
          ? eval('(' + cond + ')')
          : followTrap
            ? () => EX.phase !== 'drive' || entered()
            : () => EX.phase !== 'drive';
        for (let guard = 0; guard < 30; guard++) {
          out.push(BOT.run(() => noteStanding() || until(), +maxS));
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
          followed: BOT.followed || null,
          entered: entered(),
          stands,
        };
      },
      [seed, bot, mode, pre, cond, maxS, followTrap],
    );
  } catch (e) {
    console.log('town', seed, 'ERROR', String(e).slice(0, 400));
    continue;
  }
  if (followTrap) {
    const ok = !errs.length && (r.followed ? r.entered : r.phase === 'done');
    if (ok) clean++;
    console.log('town', seed, 'trap followed', r.followed, 'closed-road fault', r.entered, ok ? 'ok' : 'FAILED');
    for (const f of r.faults) console.log('   F', f);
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
  for (const stand of r.stands) console.log('     STANDS', JSON.stringify(stand));
  if (process.env.V) console.log('   good', r.good.join(','));
  if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'end_' + seed + '.png') });
}
console.log('TOTAL faults', faults, 'clean towns', clean, '/', b - a + 1);
await br.close();
srv.close();
process.exitCode = clean === b - a + 1 ? 0 : 1;
