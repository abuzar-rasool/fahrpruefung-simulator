#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.dirname(import.meta.dirname);
const LOGS = path.join(ROOT, 'logs');
const args = process.argv.slice(2);
const opt = (k) => args.includes(k);
const val = (k) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : null;
};
const withPraise = opt('--praise');

function newestLog() {
  let fl = [];
  try {
    fl = fs
      .readdirSync(LOGS)
      .filter((f) => /^live-.*\.jsonl$/.test(f))
      .sort();
  } catch (e) {}
  return fl.length ? path.join(LOGS, fl[fl.length - 1]) : null;
}
function readEvents(file) {
  const out = [];
  for (const ln of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!ln.trim()) continue;
    try {
      out.push(JSON.parse(ln));
    } catch (e) {}
  }
  return out;
}
const isFault = (e) => e.type === 'fault' && (withPraise || e.fault.sev >= 1);
const SEV = ['praise', 'minor', 'SEVERE', 'FAIL'];
const f1 = (x) => (x == null ? '-' : typeof x === 'number' ? x.toFixed(1) : String(x));
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);
const turnTxt = (c) => (c ? c.in + '>' + c.out + ' ' + c.turn + (c.bike ? ' (bike path)' : '') : '-');
function shortLine(e, k) {
  if (e.type === 'start') return 'START seed ' + e.seed + ' ' + e.mode + ' sid ' + e.sid;
  if (e.type === 'end')
    return (
      'END ' +
      e.reason +
      ' seed ' +
      e.seed +
      ' t=' +
      f1(e.t) +
      's faults: ' +
      (e.faults || [])
        .filter((f) => f.sev > 0)
        .map((f) => f.code + f.sev)
        .join(',')
    );
  const f = e.fault;
  const p = e.now && e.now.p;
  return (
    'FAULT #' +
    k +
    ' t=' +
    f1(e.t) +
    's seed ' +
    e.seed +
    ' [' +
    f.code +
    ' ' +
    SEV[f.sev] +
    '] ' +
    f.en +
    ' | ' +
    (p ? f1(p.kmh) + ' km/h, ' + (p.jx ? 'in junction ' + p.jx : 'edge ' + p.e) : '') +
    (e.jc ? ' | node ' + e.jc.node + ' ' + e.jc.type : '') +
    ' | ' +
    (e.shotPath || 'no shot')
  );
}

function report(e, k) {
  const f = e.fault;
  const out = [];
  const P = (s) => out.push(s);
  P('==== Fault #' + k + '  t=' + f1(e.t) + ' s   seed ' + e.seed + '   ' + e.mode + '   ' + (e.recv || e.wall || ''));
  P('  [' + f.code + '  ' + SEV[f.sev] + '  ' + f.cat + ']  ' + f.en);
  P('  ' + f.de);
  P(
    '  Screenshot: ' +
      (e.shotPath ? path.join(ROOT, e.shotPath) : 'none (' + (e.shotWhy || e.shotErr || '?') + ')') +
      (e.shotBlank ? '   WARNING: blank' : ''),
  );
  const p = e.now && e.now.p;
  if (p)
    P(
      '  Car now: ' +
        f1(p.kmh) +
        ' km/h, gas ' +
        f1(p.gas) +
        ', brake ' +
        f1(p.brk) +
        ', ind ' +
        (p.ind < 0 ? 'L' : p.ind > 0 ? 'R' : '-') +
        ', ' +
        (p.jx
          ? 'inside junction ' + p.jx + ' via ' + turnTxt(p.conn)
          : 'edge ' + p.e + ' dir ' + p.dir + ' lat ' + f1(p.lat) + '/' + f1(p.lw)) +
        (p.ap
          ? ', next junction ' + p.ap.node + ' (' + p.ap.type + ') in ' + f1(p.ap.dist) + ' m via ' + turnTxt(p.ap.conn)
          : '') +
        ', stood ' +
        f1(p.waitT) +
        ' s',
    );
  const buf = (e.buf || []).filter((s) => s.t >= e.t - 10.05);
  if (buf.length) {
    P('');
    P('  The car in the 10 s before (one row per second):');
    P('     t      km/h  gas  brk  ind  where                         lat   sig  view°  look');
    let last = -1e9;
    for (const s of buf) {
      if (s.t - last < 0.95 && s !== buf[buf.length - 1]) continue;
      last = s.t;
      const q = s.p;
      const where = q.jx
        ? 'IN ' + q.jx + ' ' + (q.conn ? q.conn.turn : '')
        : (q.e || '?') + (q.ap ? ' ->' + q.ap.node + ' ' + f1(q.ap.dist) + 'm' : '');
      P(
        '   ' +
          lpad(f1(s.t), 6) +
          ' ' +
          lpad(f1(q.kmh), 6) +
          ' ' +
          lpad(f1(q.gas), 4) +
          ' ' +
          lpad(f1(q.brk), 4) +
          '  ' +
          pad(q.ind < 0 ? 'L' : q.ind > 0 ? 'R' : '-', 3) +
          ' ' +
          pad(where, 28) +
          ' ' +
          lpad(f1(q.lat), 5) +
          '  ' +
          pad(q.sig || (q.stopSign ? 'STOP' : '-'), 4) +
          ' ' +
          lpad(q.yaw != null ? Math.round(q.yaw * 57.3) : '-', 5) +
          '  ' +
          (s.look ? s.look.look + '@' + f1(s.look.simT) : '-') +
          (s === buf[buf.length - 1] ? '   <- fault' : ''),
      );
    }
    const stops = [];
    let st = null;
    for (const s of buf) {
      if (s.p.kmh < 1) {
        if (!st)
          st = {
            a: s.t,
            b: s.t,
            where: s.p.ap ? s.p.ap.node + ' ' + f1(s.p.ap.dist) + ' m before' : s.p.jx ? 'inside ' + s.p.jx : s.p.e,
          };
        else st.b = s.t;
      } else if (st) {
        stops.push(st);
        st = null;
      }
    }
    if (st) stops.push(st);
    if (buf.some((x) => x.p.yaw != null)) {
      const sw = [];
      let cur = null;
      for (const x of buf) {
        const d = (x.p.yaw || 0) * 57.3;
        if (Math.abs(d) > 72) {
          if (!cur) cur = { a: x.t, b: x.t, mx: d };
          else {
            cur.b = x.t;
            if (Math.abs(d) > Math.abs(cur.mx)) cur.mx = d;
          }
        } else if (cur) {
          sw.push(cur);
          cur = null;
        }
      }
      if (cur) sw.push(cur);
      P(
        '  View past 72° (shoulder view): ' +
          (sw.length
            ? sw
                .map(
                  (x) => f1(x.a) + '-' + f1(x.b) + ' s, max ' + Math.round(x.mx) + '° ' + (x.mx > 0 ? 'left' : 'right'),
                )
                .join('; ')
            : 'none') +
          '   head tracking: ' +
          (buf[buf.length - 1].p.ht || '?'),
      );
    }
    P(
      '  Stops in this window: ' +
        (stops.length
          ? stops.map((x) => f1(x.a) + '-' + f1(x.b) + ' s (' + f1(x.b - x.a) + ' s, ' + x.where + ')').join('; ')
          : 'none'),
    );
  }
  const j = e.jc;
  P('');
  if (j) {
    P(
      '  Junction ' +
        j.node +
        ' (' +
        j.type +
        (j.bend ? ', bent priority' : '') +
        (j.quiet ? ', quiet zone exit' : '') +
        '), player ' +
        j.via +
        (j.signal ? ', signal ' + j.signal : '') +
        (j.rowFlag ? ', row already flagged' : ''),
    );
    P('    priority roads: ' + JSON.stringify(j.prio) + '   stop signs on: ' + JSON.stringify(j.stop));
    P('    player path: ' + turnTxt(j.player));
    if (j.cars.length) P('    Vehicles at this junction (who has right of way):');
    for (const c of j.cars) {
      const who =
        c.playerYields == null
          ? 'n/a'
          : c.playerYields
            ? 'PLAYER MUST YIELD'
            : c.itYields
              ? 'it must yield to player'
              : 'no conflict rule';
      P(
        '     #' +
          pad(c.id, 4) +
          pad(c.type, 5) +
          pad(c.where, 9) +
          pad(turnTxt(c.conn), 22) +
          ' ' +
          lpad(f1(c.v * 3.6), 5) +
          ' km/h acc ' +
          lpad(f1(c.acc), 5) +
          (c.waiting ? ' waiting' : '') +
          (c.tookPrio ? ' TOOK-PRIO' : '') +
          (c.waitedAgo != null && c.waitedAgo < 10 ? ' waited ' + f1(c.waitedAgo) + 's ago' : '') +
          '  -> ' +
          who +
          (c.paths_cross ? '' : ' (paths do not cross)'),
      );
    }
  } else P('  No junction near.');
  if (e.trEvents && e.trEvents.length)
    P(
      '  Hard-brake events right now: ' +
        e.trEvents.map((x) => x.type + ' veh #' + x.veh + ' acc ' + x.acc + (x.ab ? ' (Autobahn)' : '')).join('; '),
    );
  if (e.ex)
    P(
      '  Examiner: limit ' +
        e.ex.limit +
        ', next instruction ' +
        JSON.stringify(e.ex.plan0) +
        ', last exit ' +
        (e.ex.lastExit ? e.ex.lastExit.node + ' at ' + e.ex.lastExit.t : '-') +
        ', lead ' +
        (e.ex.lead != null && e.ex.leadGap < 1e6 ? '#' + e.ex.lead + ' gap ' + f1(e.ex.leadGap) + ' m' : '-') +
        ', task ' +
        (e.ex.task || '-'),
    );
  if (e.looks && e.looks.length)
    P(
      '  Looks (last 10 s): ' +
        e.looks
          .filter((l) => l.simT != null && l.simT > e.t - 10)
          .map((l) => l.look + '@' + f1(l.simT) + '(' + l.src + ')')
          .join(' ') || '-',
    );
  const o = (e.now && e.now.o) || [];
  if (o.length) {
    P('');
    P('  Near at the fault (fwd = metres ahead, rt = metres to the right):');
    const near = o
      .slice()
      .sort((a, b) => Math.hypot(a.fwd, a.rt) - Math.hypot(b.fwd, b.rt))
      .slice(0, 10);
    for (const w of near)
      P(
        '     #' +
          pad(w.id, 4) +
          pad(w.type, 6) +
          ' fwd ' +
          lpad(f1(w.fwd), 6) +
          ' rt ' +
          lpad(f1(w.rt), 6) +
          '  ' +
          lpad(f1(w.v * 3.6), 5) +
          ' km/h' +
          (w.acc != null ? ' acc ' + lpad(f1(w.acc), 5) : '') +
          (w.conn ? ' IN ' + turnTxt(w.conn) : w.next ? ' next ' + turnTxt(w.next) + ' in ' + f1(w.apDist) + 'm' : '') +
          (w.waiting ? ' waiting' : '') +
          (w.tookPrio ? ' TOOK-PRIO' : '') +
          (w.state ? ' ' + w.state + (w.onRoad ? ' on road' : '') : ''),
      );
    const ids = near
      .filter((w) => Math.hypot(w.fwd, w.rt) < 35 && w.type !== 'ped')
      .slice(0, 4)
      .map((w) => w.id);
    if (ids.length && buf.length) {
      P('  How they moved (fwd/rt m, km/h), every 2 s:');
      let last = -1e9;
      for (const s of buf) {
        if (s.t - last < 1.95 && s !== buf[buf.length - 1]) continue;
        last = s.t;
        P(
          '   ' +
            lpad(f1(s.t), 6) +
            '  ' +
            ids
              .map((id) => {
                const w = s.o.find((x) => x.id === id);
                return (
                  '#' + id + ' ' + (w ? f1(w.fwd) + '/' + f1(w.rt) + ' ' + f1(w.v * 3.6) + (w.waiting ? 'W' : '') : '-')
                );
              })
              .map((x) => pad(x, 24))
              .join(''),
        );
      }
    }
  }
  return out.join('\n');
}

const file = val('--file') || newestLog();
if (opt('--watch')) {
  let cur = file;
  let pos = cur && fs.existsSync(cur) ? fs.statSync(cur).size : 0;
  let k = cur && fs.existsSync(cur) ? readEvents(cur).filter(isFault).length : 0;
  let rest = '';
  console.log('watching ' + (cur || LOGS + '/live-*.jsonl') + ' (faults so far: ' + k + ')');
  setInterval(() => {
    const nf = val('--file') || newestLog();
    if (!nf) return;
    if (nf !== cur) {
      cur = nf;
      pos = 0;
      k = 0;
      rest = '';
    }
    let size;
    try {
      size = fs.statSync(cur).size;
    } catch (e) {
      return;
    }
    if (size < pos) {
      pos = 0;
      rest = '';
    }
    if (size === pos) return;
    const fd = fs.openSync(cur, 'r');
    const b = Buffer.alloc(size - pos);
    fs.readSync(fd, b, 0, b.length, pos);
    fs.closeSync(fd);
    pos = size;
    const lines = (rest + b.toString('utf8')).split('\n');
    rest = lines.pop();
    for (const ln of lines) {
      let e;
      try {
        e = JSON.parse(ln);
      } catch (x) {
        continue;
      }
      if (e.type === 'track' || (e.type === 'fault' && !isFault(e))) continue;
      if (e.type === 'fault') k++;
      console.log(shortLine(e, k));
    }
  }, 300);
} else {
  if (!file || !fs.existsSync(file)) {
    console.log('No log yet. Start: python3 tools/livelog_server.py, then open http://localhost:8765/drive.html?live');
    process.exit(0);
  }
  const faults = readEvents(file).filter(isFault);
  if (!faults.length) {
    console.log('No faults in ' + file);
    process.exit(0);
  }
  if (opt('--list')) faults.forEach((e, i) => console.log(shortLine(e, i + 1)));
  else if (opt('--all')) faults.forEach((e, i) => console.log(report(e, i + 1) + '\n'));
  else {
    const n = args.find((a) => /^-?\d+$/.test(a));
    const i = n == null ? faults.length - 1 : +n < 0 ? faults.length + +n : +n - 1;
    if (!faults[i]) {
      console.log('No fault #' + n + ' (there are ' + faults.length + ')');
      process.exit(1);
    }
    console.log(report(faults[i], i + 1));
  }
}
