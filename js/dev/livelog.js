import { SIM } from '../core/state.js';
import { busOn } from '../core/events.js';
import { MAP, sigState, yieldsTo } from '../core/map.js';
import { TR } from '../sim/traffic.js';
import { EX, exSummary } from '../sim/examiner.js';
import { HT } from '../input/headtrack.js';
import { render, renderer } from '../render/view.js';

(function () {
  if (!/[?&]live(?:[=&]|$)/.test(location.search)) return;
  const URL_EV = 'http://localhost:8766/ev';
  const SAMPLE = 0.2;
  const KEEP = 15;
  const NEAR = 60;
  const L = (window.LIVELOG = {
    buf: [],
    sent: 0,
    failed: 0,
    sid: null,
    acc: 0,
    trackAcc: 0,
    driving: false,
    lastShot: null,
  });
  const r2 = (x) => (typeof x === 'number' && isFinite(x) ? Math.round(x * 100) / 100 : x);
  const r1 = (x) => (typeof x === 'number' && isFinite(x) ? Math.round(x * 10) / 10 : x);
  const cinfo = (c) =>
    c
      ? {
          id: c.id,
          node: c.node && c.node.id,
          in: c.in && c.in.id,
          out: c.out && c.out.id,
          turn: c.turn,
          bike: !!c.bike,
        }
      : null;
  const prim = (o) => {
    if (!o) return o;
    const r = {};
    for (const k in o) {
      const v = o[k];
      if (v == null || typeof v !== 'object') r[k] = typeof v === 'number' ? r2(v) : v;
      else if (v.id != null && typeof v.id !== 'object') r[k] = v.id;
    }
    return r;
  };

  function post(ev) {
    ev.sid = L.sid;
    ev.wall = new Date().toISOString();
    let body;
    try {
      body = JSON.stringify(ev);
    } catch (e) {
      L.failed++;
      return;
    }
    try {
      fetch(URL_EV, { method: 'POST', mode: 'cors', headers: { 'Content-Type': 'text/plain' }, body }).then(
        () => {
          L.sent++;
        },
        () => {
          L.failed++;
        },
      );
    } catch (e) {
      L.failed++;
    }
  }

  function playerState() {
    const P = EX.P;
    if (!P) return null;
    return {
      x: r2(P.x),
      z: r2(P.z),
      h: r2(P.h),
      v: r2(P.v),
      kmh: r1(P.v * 3.6),
      ind: P.ind,
      wheel: r2(P.wheel),
      gas: r2(P.throttle),
      brk: r2(P.brakeIn),
      gear: P.gear,
      hand: !!P.hand,
      e: P.e ? P.e.id : null,
      loc:
        P.loc && P.loc.e
          ? { e: P.loc.e.id, dist: r2(P.loc.dist), hw: r2(P.loc.e.hw), ehw: P.e ? r2(P.e.hw) : null }
          : null,
      dir: P.dir,
      es: r1(P.es),
      lat: r2(P.lat),
      lw: P.e ? r2(P.e.lw) : null,
      jx: P.jx ? P.jx.node.id : null,
      conn: cinfo(P.jx ? P.conn : null),
      ap: P.apNode ? { node: P.apNode.id, type: P.apNode.type, dist: r1(P.apDist), conn: cinfo(P.apConn) } : null,
      waitT: r1(P.waitT),
      lookAt: P.lookAt || null,
      yaw: r2(P.lookYaw),
      pitch: r2(P.lookPitch),
      ht: HT.on ? (HT.face ? 'face' : 'noface') : 'off',
      hy: HT.on && HT.raw && HT.zero ? r2(HT.raw.yaw - HT.zero.yaw) : null,
      sig: sigNow(P),
      stopSign: !!(P.apNode && P.e && !P.jx && P.apNode.stop && P.apNode.stop.includes(P.e.id)),
    };
  }
  function sigNow(P) {
    try {
      const n = P.jx ? P.jx.node : P.apNode;
      const c = P.jx ? P.conn : P.apConn;
      if (!n || n.type !== 'light' || !c) return null;
      return sigState(n, c.in.id, TR.time, c.turn);
    } catch (e) {
      return null;
    }
  }
  function nearby(P) {
    const out = [];
    const ch = Math.cos(P.h);
    const sh = Math.sin(P.h);
    const add = (W, kind) => {
      const dx = W.x - P.x;
      const dz = W.z - P.z;
      if (dx * dx + dz * dz > NEAR * NEAR) return;
      const o = {
        id: W.id,
        type: kind === 'veh' ? W.type : kind === 'ab' ? 'ab' : W.ball ? 'ball' : W.child ? 'child' : 'ped',
        fwd: r1(dx * ch + dz * sh),
        rt: r1(-dx * sh + dz * ch),
        dh: r2(Math.atan2(Math.sin(W.h - P.h), Math.cos(W.h - P.h))),
        v: r1(W.v),
      };
      if (kind === 'veh')
        Object.assign(o, {
          acc: r1(W.acc),
          brake: !!W.brake,
          ind: W.ind,
          e: W.e && W.e.id,
          conn: cinfo(W.conn),
          next: cinfo(W.next),
          apNode: W.apNode && W.apNode.id,
          apDist: r1(W.apDist),
          jn: W.jn && W.jn.id,
          waiting: !!W.waiting,
          tookPrio: !!W.tookPrio,
          stopped: !!W.stopped,
          commit: !!W.commit,
          waitT: r1(W.waitT),
          aggr: !!W.aggr,
          pull: !!W.pull,
          siren: !!W.siren,
        });
      if (kind === 'ped') Object.assign(o, { state: W.state, onRoad: !!W.onRoad, zebra: !!W.zebra });
      out.push(o);
    };
    for (const W of TR.veh) add(W, 'veh');
    for (const W of TR.ab || []) add(W, 'ab');
    for (const W of TR.peds) add(W, 'ped');
    for (const W of TR.parked || []) {
      const dx = W.x - P.x;
      const dz = W.z - P.z;
      if (dx * dx + dz * dz < NEAR * NEAR)
        out.push({
          id: 'p' + (W.id != null ? W.id : ''),
          type: 'parked',
          fwd: r1(dx * ch + dz * sh),
          rt: r1(-dx * sh + dz * ch),
          bay: !!W.bay,
        });
    }
    return out;
  }
  function lastLook(P) {
    const g = P.lookLog;
    if (!g || !g.length) return null;
    const e = g[g.length - 1];
    return { look: e.look, src: e.src, simT: r2(e.simT) };
  }
  function sample() {
    const P = EX.P;
    if (!P) return null;
    return { t: r2(EX.t), trT: r2(TR.time), p: playerState(), look: lastLook(P), o: nearby(P) };
  }

  function junction() {
    const P = EX.P;
    let n = null;
    let pc = null;
    let via = null;
    if (P.jx) {
      n = P.jx.node;
      pc = P.conn;
      via = 'in';
    } else if (P.apNode && P.apDist < 80) {
      n = P.apNode;
      pc = P.apConn;
      via = 'approach';
    } else if (EX.lastExit && EX.t - EX.lastExit.t < 6) {
      n = EX.lastExit.node;
      pc = EX.lastExit.conn;
      via = 'leftAgo' + r1(EX.t - EX.lastExit.t) + 's';
    }
    if (!n) return null;
    const j = {
      node: n.id,
      type: n.type,
      prio: n.prio || null,
      stop: n.stop || null,
      bend: !!n.bend,
      quiet: !!n.quiet,
      arrows: !!n.arrows,
      via,
      apDist: r1(P.apDist),
      player: cinfo(pc),
      rowFlag: !!(P.jx && P.jx.row),
      cars: [],
    };
    try {
      if (n.type === 'light' && pc) j.signal = sigState(n, pc.in.id, TR.time, pc.turn);
    } catch (e) {}
    for (const W of TR.veh) {
      if (Math.hypot(W.x - P.x, W.z - P.z) > NEAR) continue;
      const wc =
        W.conn && W.conn.node === n
          ? W.conn
          : W.apNode === n
            ? W.apConn
            : W.lastConn && W.lastConn.node === n
              ? W.lastConn
              : W.next && W.next.node === n
                ? W.next
                : null;
      const c = {
        id: W.id,
        type: W.type,
        where:
          W.conn && W.conn.node === n
            ? 'in'
            : W.apNode === n
              ? 'approach'
              : W.lastConn && W.lastConn.node === n
                ? 'exited'
                : wc
                  ? 'next'
                  : 'other',
        conn: cinfo(wc),
        apDist: r1(W.apDist),
        v: r1(W.v),
        acc: r1(W.acc),
        waiting: !!W.waiting,
        tookPrio: !!W.tookPrio,
        waitedAgo: W.waitedAt != null ? r1(TR.time - W.waitedAt) : null,
      };
      if (pc && wc) {
        try {
          c.playerYields = !!yieldsTo(pc, wc);
          c.itYields = !!yieldsTo(wc, pc);
          c.paths_cross = !!(n.cr && (n.cr[pc.id + '|' + wc.id] || n.cr[wc.id + '|' + pc.id]));
        } catch (e) {
          c.err = String(e);
        }
      }
      j.cars.push(c);
    }
    return j;
  }

  const shotCv = document.createElement('canvas');
  const tinyCv = document.createElement('canvas');
  tinyCv.width = 32;
  tinyCv.height = 18;
  function screenshot() {
    const t0 = performance.now();
    try {
      if (!renderer) return { shot: null, why: 'no renderer' };
      render();
      const src = renderer.domElement;
      const w = Math.min(960, src.width);
      const h = Math.round((src.height * w) / src.width);
      shotCv.width = w;
      shotCv.height = h;
      shotCv.getContext('2d').drawImage(src, 0, 0, w, h);
      const tc = tinyCv.getContext('2d');
      tc.drawImage(shotCv, 0, 0, 32, 18);
      const d = tc.getImageData(0, 0, 32, 18).data;
      let mn = 255;
      let mx = 0;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) {
        const y = (d[i] + d[i + 1] + d[i + 2]) / 3;
        mn = Math.min(mn, y);
        mx = Math.max(mx, y);
        sum += y;
      }
      const blank = mx - mn < 6;
      return {
        shot: shotCv.toDataURL('image/jpeg', 0.6),
        blank,
        lum: [Math.round(mn), Math.round(mx), Math.round(sum / (d.length / 4))],
        ms: Math.round(performance.now() - t0),
      };
    } catch (e) {
      return { shot: null, why: String(e) };
    }
  }

  function startSession(mode) {
    L.sid = Date.now().toString(36);
    L.buf.length = 0;
    L.acc = 0;
    L.trackAcc = 0;
    L.driving = true;
    let env = null;
    try {
      env = prim(SIM.env);
    } catch (e) {}
    post({
      type: 'start',
      seed: MAP.seed,
      mode,
      env,
      trans: SIM.opt && SIM.opt.trans,
      dens: SIM.opt && SIM.opt.dens,
      route: (MAP.route || []).map((x) => (x && x.id) || x).slice(0, 80),
      plan: (EX.plan || []).map(prim),
      ua: navigator.userAgent,
    });
  }
  function endSession(reason) {
    if (!L.driving) return;
    L.driving = false;
    let sum = null;
    try {
      sum = exSummary();
    } catch (e) {}
    post({
      type: 'end',
      reason,
      seed: MAP.seed,
      mode: SIM.mode,
      t: r2(EX.t),
      summary: sum && prim(sum),
      faults: (EX.faults || []).map((f) => ({
        t: r2(f.t),
        code: f.code,
        sev: f.sev,
        cat: f.cat,
        en: f.en,
        de: f.de,
        road: f.road,
      })),
    });
  }

  busOn('step', (dt) => {
    if (SIM.state !== 'drive' && SIM.state !== 'crash') return;
    L.acc += dt;
    if (L.acc >= SAMPLE - 1e-6) {
      L.acc = 0;
      const s = sample();
      if (s) {
        L.buf.push(s);
        if (L.buf.length > KEEP / SAMPLE) L.buf.shift();
      }
    }
    L.trackAcc += dt;
    if (L.trackAcc >= 1 - 1e-6 && L.driving) {
      L.trackAcc = 0;
      const s = L.buf[L.buf.length - 1];
      if (s)
        post({
          type: 'track',
          seed: MAP.seed,
          t: s.t,
          p: s.p,
          n: s.o.length,
          plan0: prim(EX.plan && EX.plan[0]),
          limit: EX.limitNow,
          ab: EX.ab ? EX.ab.zone : null,
        });
    }
  });
  busOn('fault', (f) => {
    if (!(f.sev >= 0 && L.driving)) return;
    const now = sample();
    if (now) {
      L.buf.push(now);
      if (L.buf.length > KEEP / SAMPLE) L.buf.shift();
    }
    const P = EX.P;
    const sh = f.sev >= 1 ? screenshot() : { shot: null, why: 'praise' };
    const ev = {
      type: 'fault',
      seed: MAP.seed,
      mode: SIM.mode,
      t: r2(EX.t),
      fault: { t: r2(f.t), code: f.code, sev: f.sev, cat: f.cat, de: f.de, en: f.en, road: f.road },
      now,
      jc: junction(),
      trEvents: (TR.events || []).map((e) => ({ type: e.type, veh: e.veh && e.veh.id, acc: r1(e.acc), ab: !!e.ab })),
      ex: {
        limit: EX.limitNow,
        plan0: prim(EX.plan && EX.plan[0]),
        task: EX.task ? EX.task.type : null,
        look: prim(EX.look),
        lastExit: EX.lastExit
          ? { t: r2(EX.lastExit.t), node: EX.lastExit.node.id, conn: cinfo(EX.lastExit.conn) }
          : null,
        pullOutT: r2(EX.pullOutT),
        lead: EX.lead ? EX.lead.id : null,
        leadGap: r1(EX.leadGap),
      },
      looks: (P.lookLog || []).slice(-20).map((e) => ({ look: e.look, src: e.src, simT: r2(e.simT) })),
      buf: L.buf.slice(),
      shot: sh.shot,
      shotBlank: sh.blank,
      shotLum: sh.lum,
      shotMs: sh.ms,
      shotWhy: sh.why,
    };
    L.lastShot = { blank: sh.blank, lum: sh.lum, ms: sh.ms, len: sh.shot ? sh.shot.length : 0 };
    post(ev);
  });
  busOn('beforeDrive', () => {
    if (L.driving) endSession('restart');
  });
  busOn('driveStart', (mode) => startSession(mode));
  busOn('examEnd', () => endSession('finish'));
  busOn('menu', () => endSession('menu'));
  window.addEventListener('pagehide', () => {
    if (!L.driving) return;
    L.driving = false;
    try {
      navigator.sendBeacon(
        URL_EV,
        new Blob(
          [
            JSON.stringify({
              type: 'end',
              reason: 'pagehide',
              sid: L.sid,
              wall: new Date().toISOString(),
              seed: MAP.seed,
              t: r2(EX.t),
              faults: (EX.faults || []).map((f) => ({ t: r2(f.t), code: f.code, sev: f.sev, en: f.en })),
            }),
          ],
          { type: 'text/plain' },
        ),
      );
    } catch (e) {}
  });
  console.info('[livelog] active: faults go to ' + URL_EV);
})();
