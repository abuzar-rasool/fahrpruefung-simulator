window.BOT = {
  maxErr: 0,
  i: 0,
  log: [],
  wrong: {},
  me: {
    v: 0,
    stopped: false,
    stopT: 0,
    waitT: 0,
    id: 0,
    isGhost: true,
    aggr: false,
    tookPrio: false,
    type: 'car',
    len: 4.3,
  },
  pk: null,
  startT: 0,
  step0() {
    const T = EX.task;
    if (T && T.corner && !T.passed) return { node: T.I.n.id, out: T.I.B.id };
    const trap = this.wrong.trap && EX.trap && EX.trap.exitT == null ? EX.trap : null;
    if (trap && connFor(MAP.nodes[trap.node], MAP.edges[trap.inE], trap.edge)) {
      this.followed = trap.kind;
      return { node: trap.node, out: trap.edge };
    }
    return EX.plan[0];
  },
  path() {
    const st = this.step0();
    if (P.jx) {
      const c = connFor(P.jx.node, P.jx.inEdge, st && st.node === P.jx.node.id ? st.out : '') || P.conn;
      return c ? [c.poly, c.out.lane[c.outIdx]] : null;
    }
    if (!P.e || !P.e.lane[P.dir]) return null;
    let ln = P.e.lane[P.dir];
    let nx = null;
    if (P.apNode && st && st.node === P.apNode.id) {
      const c = connFor(P.apNode, P.e, st.out);
      if (c) {
        nx = c.poly;
        if ((c.appr || c.lead) && !this.wrong.lane) ln = c.appr || c.lead;
      }
    }
    return [ln, nx];
  },
  passChain(pl, nx, range) {
    const segs = [pl];
    if (P.jx || !P.e || !P.apNode || P.apNode.type !== 'pass') return segs;
    let n = P.apNode;
    let e = P.e;
    let total = pl.len;
    for (let k = 0; k < 6 && n.type === 'pass' && total < range; k++) {
      const list = n.connMap[e.id] || [];
      const c = (k === 0 && nx && list.find((q) => q.poly === nx)) || list.find((q) => !q.closed && !q.bike) || list[0];
      if (!c) break;
      const ln = c.out.lane[c.outIdx];
      if (!ln) break;
      segs.push(c.poly, ln);
      total += c.poly.len + ln.len;
      e = c.out;
      n = c.outIdx === 0 ? e.nb : e.na;
      if (!n || !n.connMap || !n.connMap[e.id]) break;
    }
    return segs;
  },
  ahead(pl, nx, s0, range) {
    const out = [];
    const segs = this.passChain(pl, nx, s0 + range);
    for (let d = 0; d < range; d += 1.5) {
      const s = s0 + d;
      let q;
      if (segs.length > 1) {
        let r = s;
        let g = segs[0];
        for (let i = 0; i < segs.length; i++) {
          g = segs[i];
          if (r <= g.len || i === segs.length - 1) break;
          r -= g.len;
        }
        q = g.at(Math.min(r, g.len));
      } else q = s > pl.len && nx ? nx.at(Math.min(s - pl.len, nx.len)) : pl.at(Math.min(s, pl.len));
      out.push([q.x, q.z, d]);
    }
    return out;
  },
  turnWithin(pl, nx, s0, range) {
    const at = (s) => (s > pl.len && nx ? nx.at(Math.min(s - pl.len, nx.len)) : pl.at(Math.min(s, pl.len)));
    let turn = 0;
    let prev = at(s0);
    for (let d = 2; d <= range; d += 2) {
      const q = at(s0 + d);
      turn += Math.abs(wrapPi(Math.atan2(q.dz, q.dx) - Math.atan2(prev.dz, prev.dx)));
      prev = q;
    }
    return turn;
  },
  tight(c) {
    if (c.sharpest == null) {
      c.sharpest = 0;
      for (let at = 0; at + 3 < c.poly.len; at += 0.5)
        c.sharpest = Math.max(c.sharpest, Math.abs(c.poly.turn(at, at + 3)) / 3);
    }
    return c.sharpest > 1 / 5;
  },
  comesOutOf(c) {
    if (c.turn === 'straight' || c.node.type === 'pass' || (!this.tight(c) && c.out.hw > 3)) return false;
    return TR.veh.some(
      (W) =>
        W.v > 0.5 &&
        W.type !== 'bike' &&
        (W.conn
          ? W.conn.in === c.out && W.s < 9
          : W.e === c.out && W.apNode === c.node && W.apDist < Math.max(16, W.v * 5)),
    );
  },
  entrySpeed(n, e) {
    if (n.type === 'roundabout') return ms(20);
    if (n.type === 'rvl' && hasRightArm(n, n.armOf[e.id])) return ms(17);
    if (n.type === 'prio' && !n.prio.includes(e.id)) return ms(20);
    return 99;
  },
  turnsInAgainst(w, e, mine) {
    if (w.type !== 'car' || (!w.conn && w.apDist >= 35)) return false;
    const c = w.conn || w.next;
    return !!c && c.out === e && c.outIdx !== mine;
  },
  nextJunction(c) {
    const e = c.out;
    const n = c.outIdx === 0 ? e.nb : e.na;
    const ln = e.lane[c.outIdx];
    if (!ln || !n || !n.armOf || !n.armOf[e.id] || ln.len > 40) return null;
    const halt = n.type === 'light' && /^[ry]/.test(sigState(n, e.id, TR.time, 'straight'));
    return { speed: halt ? ms(7) : this.entrySpeed(n, e), metres: c.poly.len + ln.len };
  },
  laneHold(pl, pr) {
    const was = this.lastE === P.e && this.lastDir === P.dir ? this.lastPl : null;
    this.lastPl = pl;
    this.lastE = P.e;
    this.lastDir = P.dir;
    if (!MAP.info.city || P.jx || !P.e) {
      this.lc = null;
      return 0;
    }
    if (was && was !== pl && Math.abs(pr.d) > 1) {
      const tl = P.e.tl && P.e.tl[P.dir];
      const rem = Math.max(12, pl.len - pr.s - (tl ? tl.len + tl.taper : 0) - 4);
      const hold = Math.min(Math.max(P.v * 1.8, 7), rem * 0.35);
      this.lc = { d: pr.d, s0: pr.s, hold, move: Math.min(Math.max(P.v * 2.6, 12), rem - hold) };
    }
    if (this.lc && pr.s - this.lc.s0 > this.lc.hold + this.lc.move) this.lc = null;
    return this.laneHoldAt(pr.s);
  },
  laneHoldAt(s) {
    const L = this.lc;
    if (!L) return 0;
    const t = clamp((s - L.s0 - L.hold) / L.move, 0, 1);
    return L.d * (1 - t * t * (3 - 2 * t));
  },
  laneAhead(pl, pr, off) {
    const e = P.e;
    if (!MAP.info.city || P.jx || !e || !e.lanes || !e.lanes[P.dir] || e.lanes[P.dir].length < 2) return null;
    const reach = P.v * 3.5 + 12;
    let ln = P.ln;
    for (let d = 0; d <= reach && pr.s + d <= pl.len; d += 2) {
      const q = pl.at(pr.s + d);
      const g = e.poly.project(q.x, q.z);
      const k = laneIndex(e, P.dir, (P.dir === 0 ? g.d : -g.d) + (d ? this.laneHoldAt(pr.s + d) : off), ln);
      if (k !== ln) return { side: k > ln ? -1 : 1, d };
      ln = k;
    }
    return null;
  },
  turnsOffAhead() {
    const from = P.jx ? P.jx.inEdge : P.e;
    const c = Math.cos(P.h);
    const s = Math.sin(P.h);
    let room = 1e9;
    for (const w of TR.veh) {
      const ahead = (w.x - P.x) * c + (w.z - P.z) * s;
      const beside = Math.abs((w.z - P.z) * c - (w.x - P.x) * s);
      if (w.conn && w.conn.in === from && w.conn.turn !== 'straight' && w.v < 5 && ahead > 0 && beside < 6)
        room = Math.min(room, ahead - (P.len + w.len) / 2);
    }
    return room;
  },
  someoneBehind() {
    const c = Math.cos(P.h);
    const s = Math.sin(P.h);
    return TR.veh.some((w) => {
      const back = -((w.x - P.x) * c + (w.z - P.z) * s) - (P.len + w.len) / 2;
      return back > -1 && back < 4 && Math.abs((w.z - P.z) * c - (w.x - P.x) * s) < 2.2;
    });
  },
  turnLines(c) {
    if (c.turnLines) return c.turnLines;
    const before = c.appr || c.in.lane[c.inIdx];
    const after = c.out.lane[c.outIdx];
    const near = 14;
    const first = c.poly.at(0);
    const last = before.at(before.len);
    const pts = [];
    for (let s = Math.max(0, before.len - near); s < before.len; s += 0.5) {
      const q = before.at(s);
      pts.push({ x: q.x + first.x - last.x, z: q.z + first.z - last.z });
    }
    for (let s = 0; s < c.poly.len; s += 0.5) pts.push(c.poly.at(s));
    for (let s = 0; s <= Math.min(after.len, near); s += 0.5) pts.push(after.at(s));
    const lane = new Poly(pts.map((q) => ({ x: q.x, z: q.z })));
    const start = Math.min(before.len, near);
    const outside = -Math.sign(c.poly.turn(0, c.poly.len));
    c.turnLines = [
      [0.5, 0],
      [0.5, 0.5],
      [2, 0],
      [3, 0],
      [4, 0],
      [5, 0],
      [7, 0],
      [2, 0.5],
    ].map(([blur, out]) => this.blurred(lane, blur, out * outside, start, start + c.poly.len));
    return c.turnLines;
  },
  blurred(lane, blur, off, start, end) {
    const line = [];
    for (let s = 0; s <= lane.len; s += 0.5) {
      const reach = Math.min(blur, s, lane.len - s);
      const here = lane.at(s);
      let dx = 0;
      let dz = 0;
      for (let k = -4; k <= 4; k++) {
        const q = lane.at(s + (k / 4) * reach);
        dx += (q.x - here.x) / 9;
        dz += (q.z - here.z) / 9;
      }
      const most = 0.45 + 0.8 * Math.max(0, Math.min(s - start, end - s));
      const keep = Math.min(1, most / (hyp(dx, dz) || 1));
      const aside = off * clamp(Math.min(s - start + 5, end + 5 - s) / 5, 0, 1);
      line.push({ x: here.x + dx * keep - here.dz * aside, z: here.z + dz * keep + here.dx * aside });
    }
    return new Poly(line);
  },
  wheelAlong(line, x, z, h) {
    const s = line.project(x, z).s;
    const here = line.at(s);
    const next = line.at(s + 1);
    const bend = line.turn(s + 0.55, s + 2.05) / 1.5;
    const side = (z - here.z) * here.dx - (x - here.x) * here.dz;
    const curve = bend + wrapPi(Math.atan2(next.dz, next.dx) - h) - 0.3 * side;
    return clamp(Math.atan(CAR.L * curve) * CAR.ratio, -WHEEL_MAX, WHEEL_MAX);
  },
  overKerb(w, own) {
    return w.s != null && w.overlap <= 0 && !own.includes(w.e) ? -Infinity : w.overlap;
  },
  kerbRoom(c, line, x, z, enough) {
    const own = [c.in, c.out];
    const loc = { e: c.in, s: c.in.na === c.node ? 0 : c.in.len };
    const step = 0.25;
    const wheelStep = (11 * step) / Math.max(P.v, ms(6));
    let h = P.h;
    let wheel = P.wheel;
    let room = 1;
    const over = this.carsComeFrom(c) ? 0.1 : Infinity;
    for (let gone = 0; gone < 24 && room >= enough; gone += step) {
      wheel += clamp(this.wheelAlong(line, x, z, h) - wheel, -wheelStep, wheelStep);
      h += (step * Math.tan(wheel / CAR.ratio)) / CAR.L;
      x += Math.cos(h) * step;
      z += Math.sin(h) * step;
      if (line.project(x, z).s > line.len - 4) break;
      const car = { x: x + Math.cos(h) * CAR.cRear, z: z + Math.sin(h) * CAR.cRear, h, e: c.out, loc };
      for (const w of kerbContact(car, null).wheels) room = Math.min(room, -this.overKerb(w, own));
      room = Math.min(
        room,
        this.keepsRight(c, x, z, over),
        this.keepsRight(c, x + Math.cos(h) * CAR.L, z + Math.sin(h) * CAR.L, over),
      );
    }
    return room;
  },
  carsComeFrom(c) {
    const heads = [
      [c.in, 1 - c.inIdx],
      [c.out, 1 - c.outIdx],
    ];
    return TR.veh.some(
      (w) =>
        w.type !== 'bike' &&
        hyp(w.x - P.x, w.z - P.z) < 30 &&
        heads.some(([e, idx]) => (w.conn ? w.conn.out === e : w.e === e && w.idx === idx)),
    );
  },
  keepsRight(c, x, z, over) {
    let room = 1;
    for (const [e, idx] of [
      [c.in, c.inIdx],
      [c.out, c.outIdx],
    ]) {
      if (e.oneway) continue;
      const g = e.poly.project(x, z);
      if (g.s > e.trimA && g.s < e.len - e.trimB) room = Math.min(room, (idx === 0 ? g.d : -g.d) - 0.8 + over);
    }
    return room;
  },
  stillTurning(c, x, z) {
    if (this.plan?.c !== c) return false;
    const { s, dist } = this.plan.line.project(x, z);
    return dist < 4 && s < this.plan.line.len - 5;
  },
  turnWheel(c, x, z) {
    const was = this.plan;
    if (was?.c !== c || EX.t < was.t || EX.t > was.t + 0.3) {
      const plan = { c, t: EX.t, line: null, room: -Infinity };
      for (const line of was?.c === c ? [was.line, ...this.turnLines(c)] : this.turnLines(c)) {
        const room = this.kerbRoom(c, line, x, z, plan.room);
        if (!plan.line || room > plan.room + 0.02) Object.assign(plan, { line, room });
        if (room >= 0.35) break;
      }
      this.plan = plan;
    }
    return this.wheelAlong(this.plan.line, x, z, P.h);
  },
  kerbAway() {
    if (!P.e || (!P.e.town && !P.jx)) return 0;
    const { wheels } = kerbContact(P, EX.task && EX.task.corner ? EX.task.I.n : null);
    const turnsRight = (P.conn || P.apConn)?.turn === 'right';
    const slow = turnsRight ? 0 : clamp((6 - P.v) / 2, 0, 1);
    const room = 0.4 + 0.1 * slow;
    const own = P.jx ? [P.jx.inEdge, P.conn?.out] : [P.e, P.apConn?.out];
    const near = (w) => clamp((this.overKerb(w, own) + room) / 0.3, 0, 1.5);
    return (near(wheels[1]) + near(wheels[3]) - near(wheels[0]) - near(wheels[2])) * (1.5 + 2.5 * slow);
  },
  bendCap(pl, nx, s0) {
    let cap = 99;
    const range = Math.max(30, P.v * 5);
    const at = (s) =>
      s > pl.len && nx ? nx.at(Math.min(s - pl.len, nx.len)) : pl.at(Math.max(0, Math.min(s, pl.len)));
    for (let d = 0; d <= range; d += 2) {
      const a = at(s0 + d - 4);
      const b = at(s0 + d + 4);
      const turn = Math.abs(wrapPi(Math.atan2(b.dz, b.dx) - Math.atan2(a.dz, a.dx)));
      if (turn < 0.06) continue;
      const vc = MAP.info.city
        ? Math.max(ms(8), Math.sqrt((1.6 * 8) / turn))
        : Math.max(ms(12), Math.sqrt((2.6 * 8) / turn));
      cap = Math.min(cap, Math.sqrt(vc * vc + 2 * 1.6 * Math.max(0, d - 4)));
    }
    return cap;
  },
  paceBesideCyclist(reach) {
    const across = ({ x, z }) => P.e.core.project(x, z).d;
    const [ch, sh] = [Math.cos(P.h), Math.sin(P.h)];
    let pace = Infinity;
    for (const w of TR.veh) {
      if (w.e !== P.e || !ridesAgainstOneWay(w)) continue;
      const [dx, dz] = [w.x - P.x, w.z - P.z];
      const metres = dx * ch + dz * sh - (P.len + w.len) / 2;
      if (metres < -P.len - w.len) continue;
      const aside = Math.min(Math.abs(across(w) - across(P)), Math.abs(dz * ch - dx * sh));
      const room = aside - (P.wid + w.wid) / 2;
      pace = Math.min(pace, reach(Math.max(0.5, (room - 0.04) / 0.07), metres));
    }
    return P.v > pace ? 0 : pace;
  },
  roomForBike(w) {
    if (ridesAgainstOneWay(w)) return 1;
    return w.rollUp && !w.rollUp.on && w.rollUp.lo < RIDER.lane ? 2.7 : 1.35;
  },
  lead(pts, offR) {
    let best = { gap: 1e9, v: 0, w: null };
    const ch = Math.cos(P.h);
    const sh = Math.sin(P.h);
    const chk = (W, rad) => {
      if (W === P || hyp(W.x - P.x, W.z - P.z) > 90) return;
      const dx = (W.x - P.x) * ch + (W.z - P.z) * sh;
      if (dx < 1) return;
      const hl = Math.max(0, (W.len || 1) / 2 - (W.wid || 1) / 2);
      const cx = Math.cos(W.h);
      const cz = Math.sin(W.h);
      for (const [x, z, d] of pts) {
        if (d > best.gap) return;
        for (let o = -1; o <= 1; o++)
          if (hyp(W.x + cx * hl * o - x, W.z + cz * hl * o - z) < rad) {
            const g = d - P.len / 2 - (W.wid || 1) / 2;
            if (g < best.gap) best = { gap: g, v: (W.v || 0) * Math.max(0, Math.cos(W.h - P.h)), w: W };
            return;
          }
      }
    };
    const X = this.wrong;
    for (const W of TR.veh)
      if (!(X.pullout && W.pull) && !(X.bikefollow && W.carLane))
        chk(W, W.type === 'bike' ? this.roomForBike(W) : P.jx && W.v < 0.3 ? 2.15 : 1.95 - offR);
    for (const W of TR.trams) chk(W, 2.35);
    for (const W of TR.parked) if (!W.bay) chk(W, 1.6);
    for (const W of TR.peds) if (W.onRoad && !(X.ball && (W.ball || W.child))) chk(W, 1.6);
    if (EX.doorEv && EX.doorEv.c.door > 0.02 && !X.door) {
      const q = doorTip(EX.doorEv.c);
      chk({ x: q.x, z: q.z, h: P.h, len: 0.3, wid: 0.3, v: 0, type: 'door' }, 1.85);
    }
    return best;
  },
  turnsRightBefore(w, room) {
    const st = this.step0();
    const c = !P.jx && !w.conn && st?.node === P.apNode?.id ? connFor(P.apNode, P.e, st.out) : null;
    if (c?.turn !== 'right' || c.in !== w.e) return false;
    return comesWhileTurning(w, room, P.apDist, ms(EX.limitNow) * (this.speedK || 0.9));
  },
  behindBikes(pl, nx, s) {
    let pace = Infinity;
    for (const w of TR.veh) {
      if (w.type !== 'bike' || this.wrong.bikefollow || Math.cos(w.h - P.h) < 0.6) continue;
      if (hyp(w.x - P.x, w.z - P.z) > 30) continue;
      const here = pl.project(w.x, w.z);
      const beyond = here.s >= pl.len && nx ? nx.project(w.x, w.z) : null;
      const room = (beyond ? pl.len + beyond.s : here.s) - s - (P.len + w.len) / 2;
      const aside = beyond || P.jx ? 0 : learnerAside(P, [w]);
      const gap = Math.abs((beyond || here).d + aside) - (P.wid + w.wid) / 2;
      if (room < -1 || (gap >= bikeGapNeed(P.e, w) && !this.turnsRightBefore(w, room))) continue;
      pace = Math.min(pace, Math.max(0, w.v + (room - 3 - w.v * 0.5) * 0.4));
    }
    return pace;
  },
  run(cond, maxS) {
    const H = INPUT.held;
    const key = (k, on) => (on ? H.add(k) : H.delete(k));
    let n = 0;
    const B = this;
    while (SIM.state === 'drive' && n < maxS * 60 && !cond()) {
      n++;
      this.i++;
      const pp = this.path();
      const T = EX.task;
      const every = this.i % 20 === 0;
      let brakeFull = false;
      if (T && T.type === 'park' && P.e && P.e.id === MAP.role.park && !P.jx) {
        this.park(key);
        step(DT);
        continue;
      }
      if (this.bx || this.boxAhead(T)) {
        this.box(key);
        step(DT);
        continue;
      }
      if (!T || !T.corner) this.ck = null;
      else if (this.ck && this.ck.ph !== 'out') {
        this.corner(key);
        step(DT);
        continue;
      }
      if (EX.ab.zone != null) {
        const A = EX.ab;
        const F = CW.local(P.x, P.z);
        const accStart = CW.accel ? CW.accel[0] : -Infinity;
        const accEnd = CW.accel ? CW.accel[1] : -Infinity;
        const Fh = CW.localHeading(F.s, P.h);
        let blk = null;
        let bh = null;
        const gapOK = (() => {
          let ok = true;
          for (const c of TR.ab)
            if (c.dir > 0 && Math.abs(c.d - CW.laneE[0]) < 2.6) {
              const dx = c.s - F.s;
              if (
                dx >
                  -Math.max(
                    6 + c.len / 2,
                    c.v * 0.75 + 6 + c.len / 2 + Math.max(0, c.v - P.v) * 3 - Math.max(0, P.v - c.v) * 2.5,
                  ) &&
                dx <
                  Math.max(5, kmh(P.v) * 0.36 + 6 - Math.max(0, c.v - P.v) * 3) + c.len / 2 + Math.max(0, P.v - c.v) * 3
              ) {
                ok = false;
                if (dx > -12 && dx < 15 && (!blk || dx < blk.dx)) blk = { dx, v: c.v };
                if (dx <= -12 && (!bh || dx > bh.dx)) bh = { dx, v: c.v };
              }
            }
          return ok;
        })();
        if (A.zone === 'aux' && F.s < accEnd && !B.merge)
          B.merge = (P.v > ms(84) || F.s > accEnd - 110) && F.s > accStart + 40 && gapOK;
        if (A.zone !== 'aux' || (B.merge && !gapOK && Math.abs(F.d - CW.dAux) < 1.2)) B.merge = false;
        const tz =
          A.zone === 'aux' && F.s < accEnd
            ? B.merge
              ? CW.laneE[0]
              : CW.dAux
            : F.s > CW.decel[0] + 10
              ? CW.dAux
              : CW.laneE[0];
        const want = clamp(((tz - F.d) * 0.06 - Math.sin(Fh)) * 6, -0.6, 0.6);
        const err = want - P.wheel;
        key('KeyD', err > 0.03);
        key('KeyA', err < -0.03);
        if (every) {
          exLook('mirror');
          const side =
            tz < F.d - 0.4
              ? -1
              : tz > F.d + 0.4
                ? 1
                : F.s > CW.decel[0] - 120
                  ? 1
                  : A.zone === 'aux' && F.s < accEnd
                    ? -1
                    : 0;
          if (side && P.ind !== side) playerAction(side < 0 ? 'indL' : 'indR');
          if (!side && P.ind && !B.wrong.indon && EX.t - A.lcT > 1.5) playerAction(P.ind < 0 ? 'indL' : 'indR');
          if (side) exLook(side < 0 ? 'shL' : 'shR');
        }
        let lg = 1e9;
        let lv = 0;
        for (const c of TR.ab)
          if (c.dir > 0 && (Math.abs(c.d - F.d) < 2.4 || Math.abs(c.d - tz) < 2.4)) {
            const g = c.s - F.s - (c.len + P.len) / 2;
            if (g > -1 && g < lg) {
              lg = g;
              lv = c.v;
            }
          }
        const onExit = A.zone === 'aux' && F.s > CW.decel[0];
        if (onExit) B.returningFromAutobahn = true;
        const rampSpeed = MAP.edges.r2.vcap;
        let vt = onExit ? Math.sqrt(rampSpeed ** 2 + 4 * Math.max(0, CW.decel[1] - F.s - 10)) : ms(112);
        if (lg < P.v * 2.6)
          vt = Math.min(
            vt,
            Math.max(
              (A.zone === 'aux' && B.merge) || EX.t - A.lcT < 4 ? Math.max(lv - 1.5, ms(72)) : 0,
              lv + (lg - (kmh(P.v) * 0.6 + 12)) * 0.25,
            ),
          );
        if (A.zone === 'aux' && F.s < accEnd && !B.merge) {
          vt = Math.min(vt, ms(110));
          if (bh && bh.v >= ms(85) && bh.v > P.v - 2.5 && bh.dx > -35 && F.s > accStart + 70)
            vt = Math.min(vt, Math.max(ms(78), bh.v - 5));
          if (bh && bh.v > P.v + 3 && bh.dx > -40 && F.s < accEnd - 110) vt = Math.min(vt, ms(80));
          if (blk && !(blk.v < ms(97) && blk.dx < 18 && (F.s < accEnd - 130 || (P.v > blk.v + 3 && F.s < accEnd - 45))))
            vt = Math.min(vt, Math.max(ms(76), blk.v - (blk.dx > -8 && F.s > accEnd - 130 ? 9 : 4)));
          vt = Math.min(vt, Math.sqrt(Math.max(0, 2 * 5 * (accEnd + 4 - F.s))));
          let ah = null;
          for (const c of TR.ab)
            if (
              c.dir > 0 &&
              Math.abs(c.d - CW.laneE[0]) < 2.6 &&
              c.s - F.s > 8 &&
              c.s - F.s < 90 &&
              (!ah || c.s < ah.s)
            )
              ah = c;
          if (ah) {
            const g = ah.s - F.s - (ah.len + P.len) / 2;
            const need = kmh(P.v) * 0.36 + 9;
            if (g < need + 10 || ah.v < P.v + 1)
              vt = Math.min(vt, Math.max(ah.v < P.v + 1 ? ms(74) : ms(80), ah.v + (g - need) * 0.3));
          }
        }
        key('KeyW', P.v < vt - 0.5);
        key('KeyS', P.v > vt + 1.5 && (!onExit || lg < P.v || P.brakeIn < 0.4));
        key('ShiftLeft', A.zone === 'aux' && F.s < accEnd && P.v < vt - 3 && P.v < ms(105));
      } else if (pp) {
        if (!P.jx && P.e?.town) B.returningFromAutobahn = false;
        const [pl, nx] = pp;
        const pr = pl.project(P.x, P.z);
        const lcOff = this.laneHold(pl, pr);
        const lcQ = this.laneAhead(pl, pr, lcOff);
        const sir = TR.siren && !TR.siren.dead && EX.sir && !EX.sir.done && !B.wrong.siren;
        const aside = learnerAside(P, TR.veh);
        const offR =
          B.wrong.keepright &&
          P.e &&
          P.e.zone &&
          !P.e.narrow &&
          !P.jx &&
          P.apDist > 15 &&
          !TR.veh.some((w) => w.type === 'car' && hyp(w.x - P.x, w.z - P.z) < 45 && Math.cos(w.h - P.h) < -0.5)
            ? -1.15
            : sir && P.e && !P.e.zone
              ? Math.min(0.45, P.e.lw / 2 - 1.1)
              : -aside;
        const inJ =
          P.jx ||
          (P.apDist < 6 && !(MAP.info.city && P.apNode && P.apNode.type === 'pass')) ||
          (EX.lastExit && EX.t - EX.lastExit.t < 1.5);
        const bendy = !inJ && this.turnWithin(pl, nx, pr.s, 12) > 0.2;
        let la = pr.s + (inJ ? 2.5 + P.v * 0.45 : bendy ? 1.5 + P.v * 0.3 : 4 + P.v * 0.7);
        let q;
        if (la > pl.len && nx) q = nx.at(Math.min(la - pl.len, nx.len));
        else q = pl.at(Math.min(la, pl.len));
        const rx = P.x - Math.cos(P.h) * CAR.cRear;
        const rz = P.z - Math.sin(P.h) * CAR.cRear;
        const qOff = offR + this.laneHoldAt(la);
        const qx = q.x - q.dz * qOff;
        const qz = q.z + q.dx * qOff;
        const dx = qx - rx;
        const dz = qz - rz;
        const ang = wrapPi(Math.atan2(dz, dx) - P.h);
        const sideErr = pr.d - offR - lcOff;
        const drift = EX.started && !inJ && P.e && P.e.town && Math.abs(sideErr) < 0.9 ? sideErr * 2 : 0;
        const left = EX.lastExit;
        const leaving = !P.jx && left && P.e === left.conn?.out && this.stillTurning(left.conn, rx, rz) && left.conn;
        const bend = P.conn || (nx && P.apDist < 7 && P.apConn) || leaving;
        const turns = !!bend && bend.turn !== 'straight' && bend.node.type !== 'roundabout';
        const want = clamp(
          turns
            ? this.turnWheel(bend, rx, rz)
            : Math.atan((2 * CAR.L * Math.sin(ang)) / hyp(dx, dz)) * CAR.ratio - drift + this.kerbAway(),
          -WHEEL_MAX,
          WHEEL_MAX,
        );
        const err = want - P.wheel;
        const db = clamp(0.12 - P.v * 0.004, 0.025, 0.12);
        const hold = Math.abs(want) > 0.6 && Math.sign(want) === Math.sign(err) ? 0.01 : db;
        key('KeyD', err > hold);
        key('KeyA', err < -hold);
        if (EX.started && !P.jx && P.e && !EX.inBay && !P.e.narrow && !P.e.oneway && !offR)
          this.maxErr = Math.max(this.maxErr, Math.abs(P.lat - P.e.lw / 2));
        const dec = 1.8;
        const need = (vc, d) => Math.sqrt(vc * vc + 2 * dec * Math.max(0, d));
        let vt = Math.min(
          ms(Math.min(EX.limitNow, 100)) * (B.speedK || 0.9),
          P.e && P.e.vcap && !P.jx ? (P.e.id === 'r1' && P.es > 135 ? ms(72) : P.e.vcap) : 99,
        );
        if (!P.jx || MAP.info.city) vt = Math.min(vt, this.bendCap(pl, nx, pr.s));
        if (lcQ) vt = Math.min(vt, ms(30));
        if (leaving && this.tight(leaving) && Math.abs(P.wheel) > 2) vt = Math.min(vt, ms(7));
        if (aside < 0) vt = Math.min(vt, ms(20), this.paceBesideCyclist(need));
        const st = this.step0();
        const n = P.apNode;
        const d = P.apDist + (B.wrong.stopline && P.apNode && P.apNode.stop.includes(P.e.id) ? 1.7 : 0);
        if (P.jx) {
          vt = Math.min(
            vt,
            P.conn && isFinite(P.conn.vmax) ? P.conn.vmax * (P.jx.node.type === 'roundabout' ? 1 : 0.85) : ms(25),
          );
          if (P.conn && P.conn.turn !== 'straight') vt = Math.min(vt, ms(this.tight(P.conn) ? 6 : 16));
          const after = P.conn && this.nextJunction(P.conn);
          if (after) vt = Math.min(vt, need(after.speed, after.metres - P.s - 3));
        } else if (n && (d < 160 || (B.returningFromAutobahn && st?.calledAt != null))) {
          const c = st && st.node === n.id ? connFor(n, P.e, st.out) : guessConn(n, P.e, 0);
          let vc = ms(Math.min(c ? limitNow(c.out, SIM.env) : 50, 100)) * 0.85;
          if (c && isFinite(c.vmax)) vc = Math.min(vc, c.vmax * 0.8);
          if (c && c.turn !== 'straight' && n.type !== 'pass') vc = Math.min(vc, ms(this.tight(c) ? 6 : 15));
          vc = Math.min(vc, this.entrySpeed(n, P.e));
          const after = c && this.nextJunction(c);
          if (after) vt = Math.min(vt, need(after.speed, d + after.metres - 3));
          if (c && n.type !== 'pass') {
            const me = B.me;
            me.v = P.v;
            me.waitT = d < 3 && P.v < 0.3 && B.meNode === n ? me.waitT + DT : 0;
            if (B.meNode !== n) {
              B.meNode = n;
              me.stopped = false;
              me.stopT = 0;
              me.commit = false;
            }
            if (!me.commit && d < 60 && n.type === 'roundabout') {
              const ep = P.e.lane[P.dir].at(P.e.lane[P.dir].len);
              if (
                TR.veh.some(
                  (W) =>
                    W.jn === n &&
                    W.v > 1.5 &&
                    hyp(W.x - ep.x, W.z - ep.z) < 32 &&
                    (ep.x - W.x) * Math.cos(W.h) + (ep.z - W.z) * Math.sin(W.h) > -3,
                )
              )
                vc = 0;
            }
            const halt = me.commit && P.v < 1.6 && !B.wrong.row ? mustWait(me, n, c, d, DT, false) : 0;
            if (halt === 1 || (halt === 2 && d > -1)) me.commit = false;
            if (!me.commit && d < 60 && vc > 0) {
              const w =
                (n.stop.includes(P.e.id) && B.wrong.stop) ||
                (B.wrong.redarrow && n.arrows && c.appr) ||
                (B.wrong.gp && n.gp === P.e.id && c.turn === 'right') ||
                B.wrong.row
                  ? 0
                  : mustWait(me, n, c, d, DT, !B.wrong.jam);
              if (w || this.comesOutOf(c)) vc = 0;
              else if (d < 1.2) me.commit = true;
            }
            if (
              !me.commit &&
              d < 50 &&
              c.out.zebra != null &&
              zebraBusy(c.out) &&
              (c.outIdx === 0 ? c.out.zebra - c.out.trimA : c.out.len - c.out.trimB - c.out.zebra) < 25 &&
              !B.wrong.zebraTurn
            )
              vc = 0;
            if (vc === 0) vt = Math.min(vt, d > 0.6 ? Math.min(need(0, d - 0.8), Math.max(0.6, (d - 0.3) * 0.9)) : 0);
          }
          if (vc > 0) vt = Math.min(vt, need(vc, d - 3));
        }
        vt = Math.min(vt, this.behindBikes(pl, nx, pr.s));
        const pts = this.ahead(pl, nx, pr.s, Math.max(24, P.v * 4.5));
        const L = this.lead(pts, offR);
        if (L.w) {
          const bike = L.w.type === 'bike';
          const ped = L.w.type === 'ped' || L.w.type === 'ball';
          const safe = ped ? 6 : bike ? 7 + P.v * 0.6 : 4.5 + kmh(P.v) * 0.55;
          vt = Math.min(vt, Math.max(0, L.v + (L.gap - safe) * 0.45), L.gap < safe * 0.5 ? 0 : 99);
        }
        if (!B.wrong.row) vt = Math.min(vt, need(0, this.turnsOffAhead() - 4));
        for (const p of TR.peds)
          if (
            p.onRoad &&
            hyp(p.x - P.x, p.z - P.z) < 30 &&
            (p.x - P.x) * Math.cos(P.h) + (p.z - P.z) * Math.sin(P.h) > -1 &&
            !B.wrong.ball
          )
            vt = Math.min(vt, p.ball || p.child ? 0 : vt);
        for (const p of TR.peds)
          if (p.hurry && p.state !== 'missed') {
            const room = (p.cx - P.x) * Math.cos(P.h) + (p.cz - P.z) * Math.sin(P.h) - P.len / 2;
            if (room > 0 && room < 70) vt = Math.min(vt, need(0, room - 4) * 0.85);
          }
        for (const w of TR.veh)
          if (w.pull && hyp(w.x - P.x, w.z - P.z) < 45 && !B.wrong.pullout) vt = Math.min(vt, ms(15));
        {
          const cT = P.jx ? P.conn : n && d < 25 && st && st.node === n.id ? connFor(n, P.e, st.out) : null;
          if (
            cT &&
            cT.turn !== 'straight' &&
            !B.wrong.pedturn &&
            TR.peds.some((p) => p.turnCross && p.e === cT.out && (p.state === 'kerb' || p.state === 'cross'))
          ) {
            const dc = (P.jx ? cT.poly.len - P.s : d + cT.poly.len) + 4 - P.len / 2 - 1.8;
            vt = Math.min(vt, dc < 9 ? 0 : need(0, dc - 6) * 0.7);
          }
        }
        if (TR.trams.length && P.e) {
          const stop = tramStopRule(P);
          if (stop) vt = Math.min(vt, stop.v0, need(0, stop.gap - 1) * 0.85);
          if (!P.jx) {
            const s = laneS(P.e, P.dir, P.es);
            const gap = tramGap({
              e: P.e,
              idx: P.dir,
              s,
              v: P.v,
              len: P.len,
              isPlayer: true,
              lead: L.w,
              leadGap: L.gap,
            });
            if (gap < 60) vt = Math.min(vt, gap > 1 ? need(0, gap - 1) * 0.85 : 0);
          }
        }
        if (P.e && P.e.zebra != null && !P.jx) {
          const zd = (P.dir === 0 ? P.e.zebra - P.es : P.es - P.e.zebra) - 2.5 - P.len / 2;
          if (
            zd > -0.5 &&
            zd < 45 &&
            TR.peds.some((p) => p.zebra && p.e === P.e && (p.state === 'wait' || p.state === 'cross'))
          )
            vt = Math.min(vt, zd > 1.5 ? need(0, zd - 1.5) * 0.85 : 0);
          else if (zd > 0 && zd < 30) vt = Math.min(vt, ms(30));
        }
        if (P.e && P.e.rail != null && !P.jx) {
          const rd = (P.dir === 0 ? P.e.rail - P.es : P.es - P.e.rail) - 9;
          const ph = (TR.time + 30) % 95;
          const closedFor = ph > 73 ? ph - 73 : ph - 73;
          const make = closedFor < 0 && rd / Math.max(P.v, 0.5) < -closedFor - 1.0;
          if (closedFor > -10 && !make && rd > -3.5 && rd < 90 && !B.wrong.rail)
            vt = Math.min(vt, rd > 1 ? need(0, rd - 1) * 0.9 : 0);
        }
        if (P.e && TR.bus?.e === P.e) {
          const { boardT, hazardStop, shift = 0 } = TR.bus;
          const soon = (TR.time + 12 + shift) % 64 > 58;
          const bd = Math.abs(P.es - P.e.bus.s);
          if (bd < 60 && (boardT > 0 || soon)) vt = Math.min(vt, need(ms(hazardStop ? 7 : 30), bd - 14));
        }
        if (
          P.e &&
          TR.bus?.e === P.e &&
          (TR.bus.st === 'out' || (TR.bus.st === 'go' && TR.bus.lo - TR.bus.lane > 0.6)) &&
          P.dir === TR.bus.idx &&
          !P.jx &&
          !B.wrong.busout
        ) {
          const bd = TR.bus.s - laneS(P.e, P.dir, P.es) - 10;
          if (bd > -6 && bd < 50) vt = Math.min(vt, bd > 1 ? need(0, bd - 1) * 0.85 : 0);
        }
        if (P.e && P.e.narrow && !P.jx) {
          const nw = P.e.narrow;
          const bi = nw.side < 0 ? 1 : 0;
          if (P.dir === bi) {
            const a = nw.s0 - 8;
            const b = nw.s1 + 8;
            const toE = P.dir === 0 ? a - P.es : P.es - b;
            if (toE > -2 && toE < 70) {
              let busy = false;
              for (const W of TR.veh)
                if (W.e === P.e && !W.conn && W.type === 'car' && W.idx !== bi && !(nw.letThrough && W.v < 0.5)) {
                  const wes = edgeS(W);
                  const wd = W.idx === 0 ? a - wes : wes - b;
                  if ((wes > a - 2 && wes < b + 2) || (wd >= -2 && wd < Math.max(26, W.v * 6))) busy = true;
                }
              if (TR.veh.some((W) => this.turnsInAgainst(W, P.e, bi))) busy = true;
              if (busy && toE > 0.5 && !B.wrong.narrow) vt = Math.min(vt, toE > 3 ? need(0, toE - 3) * 0.8 : 0);
              if (every && toE < 35 && !B.wrong.narrowInd) {
                exLook('mirror');
                if (toE < 14) exLook('shL');
                if (P.ind !== -1) playerAction('indL');
              }
            } else if (every && P.ind === -1 && toE < -2 && !(st && P.apDist < 45)) playerAction('indL');
          }
        }
        if (sir) vt = Math.min(vt, Math.max(ms(25), EX.sir.v0 * 0.6));
        if (T && T.type === 'gb') {
          if (T.st === 1) vt = Math.min(vt, ms(32));
          if (T.st === 2) {
            vt = 0;
            brakeFull = true;
            if (B.wrong.gb && EX.t - T.t0 < 1.6) {
              vt = P.v + 0.5;
              brakeFull = false;
            }
          }
        }
        if (T && T.corner && !this.ck && P.e === T.I.B && !P.jx && P.dir === T.I.iB) {
          const ds = T.I.stopS - T.I.B.lane[T.I.iB].project(P.x, P.z).s;
          vt = Math.min(vt, ds > 0.3 ? Math.min(ms(12), Math.sqrt(2 * 0.9 * ds)) : 0);
          if (every) {
            exLook('mirror');
            if (P.ind !== 1) playerAction('indR');
          }
          if (ds < 0.8 && P.v < 0.05) this.ck = { ph: 'gearR', t: 0 };
        }
        const halt = T && T.type === 'halt' && !P.jx;
        this.haltV = halt ? Math.max(0, Math.min(this.haltV ?? P.v, P.v) - 1.5 * DT) : null;
        if (halt) {
          vt = Math.min(vt, this.haltV);
          if (every) {
            exLook('mirror');
            if (P.ind !== 1) playerAction('indR');
          }
        }
        if (B.wrong.speed && P.e && P.e.zone) vt = ms(48);
        if (B.wrong.vb && P.e && P.e.vb && !P.jx) vt = ms(24);
        if (B.wrong.rvl && n && n.type === 'rvl' && d < 40) vt = Math.max(vt, ms(36));
        this.outT = EX.pullOut ? (this.outT || 0) + DT : 0;
        const pullsOut = !EX.started || !!EX.pullOut;
        const looking = EX.started ? this.outT : EX.t;
        if (pullsOut && looking < 2.2 && !B.wrong.pull) vt = 0;
        key('KeyW', P.v < vt - 0.4);
        const urgent = L.gap < 3 + Math.max(0, P.v - L.v) * 1.5;
        key(
          'KeyS',
          brakeFull || ((P.v > vt + 1.0 || vt < 0.3) && (!B.returningFromAutobahn || urgent || P.brakeIn < 0.4)),
        );
        key('ShiftLeft', brakeFull);
        if (P.hand && (EX.started || EX.t > 1.6 || B.wrong.pull)) playerAction('hand');
        if (every && typeof SIM !== 'undefined' && SIM.env && !B.wrong.lights) {
          if ((SIM.env.dark || SIM.env.rain || SIM.env.fog) && !P.lights) playerAction('lights');
          if (SIM.env.rain && !P.wiper) playerAction('wiper');
        }
        if (every) {
          const cA = n && st && st.node === n.id ? connFor(n, P.e, st.out) : null;
          const far = cA && (cA.appr || cA.lead) ? 80 : 42;
          const turnAhead =
            n &&
            d < far &&
            st &&
            st.node === n.id &&
            (st.said || d < 26) &&
            (() => {
              const c = connFor(n, P.e, st.out);
              return signalSide(c) ? c : null;
            })();
          if (pullsOut) {
            const side = EX.pullOut?.side ?? -1;
            if (!B.wrong.pullMir) exLook('mirror');
            if (!B.wrong.pullInd && P.ind !== side) playerAction(side < 0 ? 'indL' : 'indR');
            if (looking > 1.2 && !B.wrong.pullSh) exLook(side < 0 ? 'shL' : 'shR');
          } else if (turnAhead) {
            const w = signalSide(turnAhead);
            const sk = (B.wrong.shSide ? -w : w) < 0 ? 'shL' : 'shR';
            const W2 = B.wrong;
            if (!W2.mir) exLook('mirror');
            if (W2.shPreInd && P.ind !== w && !B.shPre) {
              exLook(w < 0 ? 'shL' : 'shR');
              B.shPre = true;
            } else if (
              P.ind !== w &&
              !W2.ind &&
              !(lcQ && lcQ.side !== w) &&
              !signalWait(P.e, P.dir, P.loc.s, d, turnAhead.turn)
            ) {
              playerAction(w < 0 ? 'indL' : 'indR');
              B.shPre = false;
            }
            if (W2.shEarly) {
              if (d < 40 && d > 32) exLook(sk);
            } else if ((d < 14 || (cA && (cA.appr || cA.lead) && d < 68 && d > 40)) && !W2.sh && !W2.shPreInd)
              exLook(sk);
          } else if (
            P.jx &&
            P.conn &&
            P.jx.node.type !== 'roundabout' &&
            P.conn.turn !== 'straight' &&
            P.jx.turnT == null &&
            !B.wrong.sh &&
            !B.wrong.shEarly &&
            !B.wrong.shPreInd
          )
            exLook((B.wrong.shSide ? P.conn.turn !== 'left' : P.conn.turn === 'left') ? 'shL' : 'shR');
          if (P.jx && P.jx.node.type === 'roundabout' && P.conn && P.conn.poly.len - P.s < 16 && P.ind !== 1)
            playerAction('indR');
          if (n && n.type === 'roundabout' && d < 60 && P.ind !== 0 && !P.jx && !B.wrong.rbind)
            playerAction(P.ind < 0 ? 'indL' : 'indR');
          if (T && T.type === 'park') {
            exLook('mirror');
            if (P.ind !== 1) playerAction('indR');
          }
          if (lcQ && EX.started && !B.wrong.lc) {
            exLook('mirror');
            if (P.ind !== lcQ.side) playerAction(lcQ.side < 0 ? 'indL' : 'indR');
            if (lcQ.d < P.v * 1.6 + 4) exLook(lcQ.side < 0 ? 'shL' : 'shR');
          }
          const cornerInd = T && T.corner && P.e === T.I.B && P.dir === T.I.iB && !this.ck;
          const narrowInd = P.e && P.e.narrow && P.dir === (P.e.narrow.side < 0 ? 1 : 0) && P.ind === -1;
          if (
            !pullsOut &&
            P.ind &&
            !B.wrong.indon &&
            !turnAhead &&
            !lcQ &&
            !P.jx &&
            !narrowInd &&
            !(T && (T.type === 'park' || T.type === 'halt')) &&
            !cornerInd &&
            !(n && n.type === 'roundabout')
          )
            playerAction(P.ind < 0 ? 'indL' : 'indR');
        }
      }
      step(DT);
    }
    for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) H.delete(k);
    hudUpdate();
    return [
      EX.t.toFixed(0) + 's',
      'edge ' + (P.e && P.e.id),
      'x ' + P.x.toFixed(0),
      'v ' + kmh(P.v).toFixed(0),
      'laneErr ' + this.maxErr.toFixed(2),
      'faults ' +
        EX.faults
          .filter((f) => f.sev > 0)
          .map((f) => f.code + f.sev + '@' + (f.road || 'AB') + '/' + f.t.toFixed(0))
          .join(','),
      SIM.state,
      EX.crash ? EX.crash.de : '',
    ].join(' | ');
  },
  park(key) {
    const G = parkPose();
    const K = this.pk || (this.pk = { ph: 'appr', t: 0 });
    const W = this.wrong;
    K.t += DT;
    const R = CAR.L / Math.tan(CAR.maxSteer);
    const latT = G.kerb - 1.22;
    const uStop = reversesFrom(G);
    let wheelT = 0;
    let vt = 0;
    let rev = false;
    const set = (ph) => {
      K.ph = ph;
      K.t = 0;
    };
    if (K.ph === 'appr') {
      const ln = P.e.lane[P.dir];
      const pr = ln.project(P.x, P.z);
      const q = ln.at(pr.s + 2.5 + P.v * 0.6);
      const rx = P.x - Math.cos(P.h) * CAR.cRear;
      const rz = P.z - Math.sin(P.h) * CAR.cRear;
      const ang = wrapPi(Math.atan2(q.z - rz, q.x - rx) - P.h);
      wheelT = clamp(
        Math.atan((2 * CAR.L * Math.sin(ang)) / hyp(q.x - rx, q.z - rz)) * CAR.ratio,
        -WHEEL_MAX,
        WHEEL_MAX,
      );
      const dist = uStop - G.u;
      vt = dist > 0.3 ? Math.min(ms(11), Math.sqrt(2 * 0.9 * dist)) : 0;
      if (this.i % 20 === 0) {
        exLook('mirror');
        if (P.ind !== 1 && !W.parkInd) playerAction('indR');
      }
      if (dist < 0.4 && P.v < 0.05) set('gearR');
    } else if (K.ph === 'gearR') {
      if (K.t > 0.3 && P.gear !== 'R' && this.i % 10 === 0) playerAction('gear');
      if (!W.parkLook && K.t > 0.6) {
        exLook('shR');
        exLook('mirror');
      }
      if (!W.parkLook && K.t > 1.0) exLook('shL');
      wheelT = WHEEL_MAX;
      if (P.gear === 'R' && K.t > 1.3 && Math.abs(P.wheel - WHEEL_MAX) < 0.4) set('r1');
    } else if (K.ph === 'r1' || K.ph === 'r2' || K.ph === 'r3') {
      rev = true;
      vt = W.parkFast ? 2.6 : 0.75;
      const dh = G.dh;
      const predLat = G.lat - CAR.cRear * Math.sin(dh) + R * (1 - Math.cos(dh)) + 0.12;
      if (K.ph === 'r1') {
        wheelT = WHEEL_MAX;
        if (dh < -0.72 || predLat >= latT) set('r2');
      }
      if (K.ph === 'r2') {
        wheelT = 0;
        if (predLat >= latT) set('r3');
      }
      if (K.ph === 'r3') {
        wheelT = -WHEEL_MAX;
        if (dh > -0.012) set('stop');
      }
      if (Math.abs(P.wheel - wheelT) > 1.2) vt = 0;
      if (this.someoneBehind()) vt = 0;
      if (G.rear < 0.4) set('stop');
    } else if (K.ph === 'stop') {
      vt = 0;
      wheelT = 0;
      rev = P.gear === 'R';
      if (P.v < 0.03 && K.t > 0.4) {
        const off = (G.front - G.rear) / 2;
        if (off > 0.5 && !K.fixed) {
          K.fixed = true;
          set('fwd');
        } else set('done');
      }
    } else if (K.ph === 'fwd') {
      if (P.gear !== 'D' && this.i % 10 === 0) playerAction('gear');
      const off = (G.front - G.rear) / 2;
      wheelT = clamp(-G.dh * 25, -3, 3);
      vt = P.gear === 'D' && off > 0.15 && G.front > 0.4 ? 0.6 : 0;
      if (P.gear === 'D' && (off <= 0.15 || G.front <= 0.4) && P.v < 0.03 && K.t > 0.8) set('done');
    } else if (K.ph === 'done') {
      vt = 0;
      if (!P.hand && !W.parkHand && P.v < 0.02) playerAction('hand');
      if (P.ind && this.i % 20 === 0) playerAction(P.ind < 0 ? 'indL' : 'indR');
    }
    const err = wheelT - P.wheel;
    key('KeyD', err > 0.15);
    key('KeyA', err < -0.15);
    key('KeyW', !!(W.parkFast && rev && P.gear === 'R' && P.v < 3.2));
    key('ShiftLeft', false);
    const sp = P.v;
    key('KeyS', !(W.parkFast && rev && P.gear === 'R') && (sp > vt + 0.15 || vt === 0 || (rev && P.gear !== 'R')));
    if (P.hand && K.ph !== 'done') playerAction('hand');
  },
  boxAhead(T) {
    if (!T || T.type !== 'box' || T.phase !== 'in' || P.jx || P.e !== MAP.edges[T.edge]) return false;
    const way = boxWay(P.e);
    const start = way.at(0);
    const dist = (start.x - P.x) * Math.cos(start.h) + (start.z - P.z) * Math.sin(start.h);
    if (dist < 0 || dist > 14) return false;
    this.bx = { way, ph: 'appr', t: 0, u: 0 };
    return true;
  },
  box(key) {
    const K = this.bx;
    const W = this.wrong;
    const { way } = K;
    const into = K.ph === 'appr' || K.ph === 'look' || K.ph === 'in';
    const back = K.ph !== 'appr' && into === way.backwards;
    const gear = back ? 'R' : 'D';
    const q = way.at(K.u);
    const c = Math.cos(q.h);
    const s = Math.sin(q.h);
    const dx = P.x - Math.cos(P.h) * CAR.cRear - (q.x - c * CAR.cRear);
    const dz = P.z - Math.sin(P.h) * CAR.cRear - (q.z - s * CAR.cRear);
    const right = dz * c - dx * s;
    const askew = wrapPi(P.h - q.h);
    const set = (ph) => Object.assign(K, { ph, t: 0 });
    let wheelT = 0;
    let vt = 0;
    K.t += DT;
    if (K.ph === 'appr') {
      const dist = -(dx * c + dz * s);
      const far = 3 + P.v * 0.6;
      wheelT = Math.atan((2 * CAR.L * Math.sin(Math.atan2(-right, far) - askew)) / far) * CAR.ratio;
      const free = !this.lead([[P.x + c * 6, P.z + s * 6, 6]], 0).w;
      vt = dist > 0.1 && free ? Math.min(ms(20), Math.sqrt(1.8 * dist)) : 0;
      if (this.i % 20 === 0) {
        exLook('mirror');
        if (P.ind !== 1 && !W.parkInd) playerAction('indR');
      }
      if (dist <= 0.1 && P.v < 0.05) set('look');
    } else if (K.ph === 'look' || K.ph === 'lookOut') {
      if (P.gear !== gear && K.t > 0.3 && this.i % 10 === 0) playerAction('gear');
      if (!W.parkLook && K.t > 0.6) exLook('shR');
      if (!W.parkLook && K.t > 1) exLook('shL');
      wheelT = K.u < way.arc ? way.steer * CAR.ratio : 0;
      if (K.ph === 'lookOut' && P.ind && this.i % 20 === 0) playerAction(P.ind < 0 ? 'indL' : 'indR');
      if (P.gear === gear && K.t > 2 && !carComing(P, 7) && !this.someoneBehind()) set(into ? 'in' : 'out');
    } else if (K.ph === 'in' || K.ph === 'out') {
      K.u = Math.max(0, K.u + (dx * c + dz * s) * way.sign);
      const turning = K.u < way.arc ? way.steer : 0;
      wheelT = (turning + (back ? 3.2 : -3.2) * askew - 0.95 * right) * CAR.ratio;
      vt = 0.75;
      if (back && this.someoneBehind()) vt = 0;
      if (!W.parkLook && this.i % 40 === 0) exLook(this.i % 80 ? 'shR' : 'shL');
      if (into ? K.u >= way.len - 0.05 : K.u <= 0.05) set(into ? 'stand' : 'gearD');
    } else if (K.ph === 'stand') {
      if (EX.task?.phase !== 'in' && K.t > 1) set('lookOut');
    } else if (P.v < 0.05) {
      if (P.gear === 'D') this.bx = null;
      else if (this.i % 10 === 0) playerAction('gear');
    }
    wheelT = clamp(wheelT, -WHEEL_MAX, WHEEL_MAX);
    const err = wheelT - P.wheel;
    if (K.ph !== 'appr' && Math.abs(err) > 1.2) vt = 0;
    key('KeyD', err > 0.15);
    key('KeyA', err < -0.15);
    key('KeyW', K.ph === 'appr' && P.v < vt - 0.4);
    key('ShiftLeft', false);
    key('KeyS', P.v > vt + 0.15 || vt === 0);
    if (P.hand) playerAction('hand');
  },
  corner(key) {
    const T = EX.task;
    const I = T.I;
    const K = this.ck;
    const W = this.wrong;
    K.t += DT;
    let wheelT = 0;
    let vt = 0;
    let rev = false;
    const set = (ph) => {
      K.ph = ph;
      K.t = 0;
    };
    if (K.ph === 'gearR') {
      if (K.t > 0.3 && P.gear !== 'R' && this.i % 10 === 0) playerAction('gear');
      if (!W.revLook && K.t > 0.6) {
        exLook('mirror');
        exLook('shR');
      }
      if (!W.revLook && K.t > 1.0) exLook('shL');
      if (P.gear === 'R' && K.t > 1.3 && siteClear(I)) set('rev');
    } else if (K.ph === 'rev') {
      rev = true;
      vt = W.revFast ? 2.8 : 0.75;
      const r = reverseSteer(I.rev, P.x, P.z, P.h, CAR.L, CAR.cRear);
      wheelT = clamp(r.d * CAR.ratio, -WHEEL_MAX, WHEEL_MAX);
      if (Math.abs(P.wheel - wheelT) > 1.5 || this.someoneBehind()) vt = 0;
      if (this.i % 40 === 0 && !W.revLook) exLook('shR');
      if (I.rev.project(P.x, P.z).s >= I.sEnd) set('stop');
    } else if (K.ph === 'stop') {
      rev = P.gear === 'R';
      if (P.v < 0.03 && K.t > 0.5) {
        if (T.type === 'rev') {
          if (!P.hand && !W.parkHand) playerAction('hand');
        } else if (P.gear !== 'D') {
          if (this.i % 10 === 0) playerAction('gear');
        } else set('out');
      }
    }
    const err = wheelT - P.wheel;
    key('KeyD', err > 0.15);
    key('KeyA', err < -0.15);
    key('KeyW', !!(W.revFast && rev && P.gear === 'R' && P.v < 3.2));
    key('ShiftLeft', false);
    key('KeyS', !(W.revFast && rev && P.gear === 'R') && (P.v > vt + 0.15 || vt === 0 || (rev && P.gear !== 'R')));
    if (P.ind && this.i % 20 === 0) playerAction(P.ind < 0 ? 'indL' : 'indR');
    if (P.hand && T.type !== 'rev') playerAction('hand');
  },
  freeze() {
    if (SIM.state === 'drive') SIM.state = 'pause';
    document.getElementById('pause').hidden = true;
    P.lookYaw = 0;
    P.lookPitch = 0;
  },
};
