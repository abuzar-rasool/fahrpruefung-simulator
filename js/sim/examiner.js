// The examiner: route instructions, fault detection modelled on the German Fahraufgabenkatalog,
// and the end-of-drive summary. Pure logic, no rendering.
// Severity: 1 = leichter Fehler, 2 = schwerer Fehler, 3 = schwerer Fehler mit sofortiger Beendigung, 0 = positive note.
// Categories: VB Verkehrsbeobachtung, FP Fahrzeugpositionierung, GA Geschwindigkeitsanpassung, KO Kommunikation, FB Fahrzeugbedienung.
import { RNG, hyp, kmh, ms, pick, rand, wrapPi } from '../core/util.js';
import { SIM } from '../core/state.js';
import { busEmit } from '../core/events.js';
import { AB, MAP, guessConn, limitNow, sigState, yieldsTo } from '../core/map.js';
import { maybeStage } from './situations.js';
import { cornerStep, releaseRoads, startCornerTask } from './basictasks.js';
import { TR, edgeS, endNode, laneClear, laneS, mkVeh, placeOnLane, railClosed, spawnBall, spawnChild, spawnPullOut, spawnRoadBike, spawnSiren, spawnZebraPed } from './traffic.js';

export const OBST = []; // building footprints, filled by the world builder: {x, z, hl, hw, c, s}
export const EX = { onSay: null, onFault: null, onFinish: null };

export function exInit(mode, P) {
  releaseRoads();
  Object.assign(EX, {
    mode, P, t: 0, dist: 0, phase: 'drive', faults: [], cool: {}, timers: {},
    plan: mode === 'exam' ? MAP.route.map((s) => Object.assign({}, s)) : [],
    look: { mirror: -99, shL: -99, shR: -99 }, indSince: 0, lastInd: 0, indLast: [-99, -99],
    ab: { zone: null, lcT: -99, moveT: -99, exitSaid: false }, task: null, lastExit: null, lead: null, leadGap: 1e9,
    childN: 0, childT: rand(45, 80), sbT: rand(40, 80), inBay: true, wasBay: true, pullOutT: -99, started: false,
    stopFlag: null, yellow: null, nwIn: false, missN: {}, calmT: -99, wrongTurns: 0, prevRs: null, seen: {}, crash: null, teleport: null, curLim: 30, limGrace: 0, limitNow: 30, prevFs: null, said: null,
    wx: (SIM.wx) || {}, sir: null, pullEv: null, ballEv: null, puT: rand(35, 70), sirDone: false, sirT: rand(150, 260), doorT: rand(60, 150), doorEv: null, lookHist: { shL: [], shR: [] }, sit: null, sitBook: { count: 0, lastT: null, t: 0 }, indOnAt: [null, null], steer: null, prevSide: 0, prevSince: 0, stallSeen: 0, bsEdge: null, wxT: 0,
  });
}
export function exSay(de, en, icon) { EX.said = { de, en, icon: icon || '', t: EX.t }; if (EX.onSay) EX.onSay(de, en, icon || ''); }
export function exFault(code, sev, cat, de, en, cd) {
  if (EX.cool[code] > EX.t || EX.phase !== 'drive') return null;
  EX.cool[code] = EX.t + (cd == null ? 10 : cd);
  const f = { t: EX.t, code, sev, cat, de, en, road: EX.P.e ? EX.P.e.id : '' };
  EX.faults.push(f); if (EX.onFault) EX.onFault(f); busEmit('fault', f); return f;
}
export function exPraise(code, de, en, cd) { return exFault(code, 0, 'VB', de, en, cd == null ? 25 : cd); }
export function exCrash(code, de, en) { if (EX.crash) return; exFault(code, 3, 'VB', de, en, 3); EX.crash = { de, en }; }
export function exLook(kind) {
  const L = EX.look, t = EX.t;
  if (kind === 'shL') L.shL = t; else if (kind === 'shR') L.shR = t; else L.mirror = t;
  // History of shoulder checks (one entry per glance; a glance that goes on is extended), for the timing rule
  if (kind === 'shL' || kind === 'shR') { const H = EX.lookHist || (EX.lookHist = { shL: [], shR: [] }), h = H[kind]; const v = EX.P ? EX.P.v : 0, ap = !EX.P ? 1e9 : EX.P.jx ? 0 : EX.P.apDist != null ? EX.P.apDist : 1e9; if (h.length && t - h[h.length - 1][1] < 0.35) { const g = h[h.length - 1]; g[1] = t; g[2] = v; g[3] = ap; } else { h.push([t, t, v, ap]); if (h.length > 30) h.shift(); } }
  // First look of each kind inside a junction is kept, so a second glance after the turn cannot erase it
  const jx = EX.P && EX.P.jx; if (jx) { const k = kind === 'shL' || kind === 'shR' ? kind : 'mirror'; if (jx['f_' + k] == null) jx['f_' + k] = t; }
}
// Has the indicator to this side been on for at least dur seconds (allowing for it having just self-cancelled)?
export function indHeld(side, dur) {
  const k = side < 0 ? 0 : 1; if (EX.P.ind === side) return EX.t - EX.indSince >= dur;
  return EX.prevSide === side && EX.t - EX.indLast[k] < 0.6 && EX.indLast[k] - EX.prevSince >= dur;
}
// Schulterblick timing rule (docs/head-tracking-research.md): a check counts only on the correct side, after the
// indicator to that side was switched on, and not more than 'early' seconds before the manoeuvre starts at tAct.
// Returns null when it is fine, otherwise 'none' | 'wrong' (only the other side) | 'preInd' | 'early'.
export function shJudge(side, tAct, early) {
  const H = EX.lookHist || { shL: [], shR: [] }, own = H[side < 0 ? 'shL' : 'shR'], oth = H[side < 0 ? 'shR' : 'shL'], indT = (EX.indOnAt || [])[side < 0 ? 0 : 1];
  let last = null; for (const g of own) if (g[0] <= tAct + 0.6 && g[1] >= tAct - 15) last = g;   // the latest glance to this side up to the manoeuvre
  if (!last) { if (own.some((g) => g[0] > tAct + 0.6 && g[0] <= tAct + 3)) return 'late'; return oth.some((g) => g[0] <= tAct + 0.6 && g[1] >= tAct - early) ? 'wrong' : 'none'; }
  if (indT == null || last[1] < indT - 0.05) return 'preInd';
  // a check made while waiting AT the line (car standing, front within 2.5 m of the junction) still counts if the car
  // moves off and turns within 4.5 s; standing further back, a cyclist can still come up, so the 'early' limit applies
  if (last[1] < tAct - early && !(last[2] != null && last[2] < 0.5 && last[3] <= 2.5 && last[1] >= tAct - 4.5)) return 'early';
  return null;
}
export const shText = (r, de, en) => r === 'late' ? [' (Schulterblick zu spät – erst nach Beginn des Fahrmanövers)', ' (shoulder check too late – only after the manoeuvre began)'] : r === 'wrong' ? [' (Schulterblick zur falschen Seite)', ' (looked over the wrong shoulder)'] : r === 'preInd' ? [' (Schulterblick vor dem Blinken – Reihenfolge: Spiegel, Blinker, Schulterblick)', ' (shoulder check before indicating – order: mirror, indicator, shoulder check)'] : r === 'early' ? [' (Schulterblick zu früh, nicht unmittelbar vor dem Fahrmanöver)', ' (shoulder check too early, not just before the manoeuvre)'] : ['', ''];
export function tm(k, cond, dt) { const T = EX.timers; T[k] = cond ? (T[k] || 0) + dt : 0; return T[k]; }
export const sideDe = (s) => (s < 0 ? 'links' : 'rechts'), sideEn = (s) => (s < 0 ? 'left' : 'right');

export function vulnerableNear(r) {
  const P = EX.P;
  for (const w of TR.veh) if (w.type === 'bike' && hyp(w.x - P.x, w.z - P.z) < (r || 25)) return true;
  for (const p of TR.peds) if (hyp(p.x - P.x, p.z - P.z) < 20) return true;
  return false;
}

// ---------- route ----------
export const rbFirst = (n, c) => !!c && n.type === 'roundabout' && ((n.arms.indexOf(c.ai) - n.arms.indexOf(c.ao)) % n.arms.length + n.arms.length) % n.arms.length === 1;
export function connFor(n, inE, outId) { return (n.connMap[inE.id] || []).find((c) => c.out.id === outId) || null; }
export function describe(n, inE, outId) {
  const c = connFor(n, inE, outId); if (!c || n.type === 'pass') return null;
  if (outId === 'r1') return ['Bitte folgen Sie der Beschilderung zur Autobahn und fahren Sie auf.', 'Follow the signs to the Autobahn and join it.', '↰'];
  if (outId === 'n1' && n.type === 'roundabout') return ['Bitte folgen Sie im Kreisverkehr der Beschilderung Richtung Altdorf.', 'At the roundabout, follow the signs for Altdorf.', '↻'];
  if (n.bend && c.pturn === 'follow') return ['Bitte folgen Sie dem Verlauf der Vorfahrtstraße.', 'Follow the course of the priority road.', c.turn === 'left' ? '↰' : '↱'];
  if (n.type === 'roundabout') {
    const k = ((n.arms.indexOf(c.ai) - n.arms.indexOf(c.ao)) % n.arms.length + n.arms.length) % n.arms.length;
    return ['Bitte verlassen Sie den Kreisverkehr an der ' + ['', 'erste', 'zweite', 'dritte', 'vierte'][k] + 'n Ausfahrt.', 'At the roundabout, take the ' + ['', 'first', 'second', 'third', 'fourth'][k] + ' exit.', '↻' + k];
  }
  if (c.turn === 'straight') return null;
  const de = c.turn === 'left' ? 'links' : 'rechts', en = c.turn, ic = c.turn === 'left' ? '↰' : '↱';
  if (n.type === 'light') return ['Bitte biegen Sie an der Ampel nach ' + de + ' ab.', 'At the traffic lights, turn ' + en + '.', ic];
  // T-junction with nothing straight ahead: "am Ende der Straße"
  if (!n.arms.some((o) => o !== c.ai && -(c.ai.d.x * o.d.x + c.ai.d.z * o.d.z) > 0.8)) return ['Bitte biegen Sie am Ende der Straße nach ' + de + ' ab.', 'At the end of the road, turn ' + en + '.', ic];
  const typ = n.arms.length >= 4 ? 'Kreuzung' : 'Einmündung';
  return ['Bitte biegen Sie an der nächsten ' + typ + ' nach ' + de + ' ab.', 'At the next junction, turn ' + en + '.', ic];
}
export function findPath(e0, idx0, goal) {
  const q = [{ e: e0, idx: idx0, path: [] }], seen = new Set([e0.id + idx0]);
  while (q.length) {
    const s = q.shift(), n = endNode(s.e, s.idx);
    if (goal(s.e, n)) return s.path;
    if (s.path.length >= 16) continue;
    const push = (e, idx, step) => { const k = e.id + idx; if (!seen.has(k)) { seen.add(k); q.push({ e, idx, path: s.path.concat([step]) }); } };
    if (n.type === 'portal' || n.type === 'deadend') push(s.e, 1 - s.idx, { node: n.id, out: s.e.id, uturn: true });
    else if (n.id === 'RE1') push(MAP.edges.r2, 0, { node: 'RE1', out: 'r2', ab: true });
    else for (const c of n.connMap[s.e.id] || []) push(c.out, c.outIdx, { node: n.id, out: c.out.id });
  }
  return null;
}
// After a wrong turn the examiner does not send the car round the block to the same junction again (that can loop
// for ever): it takes the shortest way on to one of the next route steps. Steps with a task are never skipped.
export function reroute(e, idx, avoid) {
  if (EX.mode !== 'exam') { EX.plan = []; return; }
  let best = null;
  for (let k = 0; k < Math.min(EX.plan.length, 8); k++) {
    const st = EX.plan[k];
    if (!st.ab && !st.uturn) {
      const path = findPath(e, idx, (pe, n) => n.id === st.node && pe.id !== st.out && !!connFor(n, pe, st.out));
      // after the second miss at a junction, the new way does not lead through that junction again if there is another way
      if (path) { const back = avoid && (st.node === avoid || path.some((q) => q.node === avoid)), cost = path.length + k * 1.5 + (back ? (EX.missN && EX.missN[avoid] >= 2 ? 1000 : 6) : 0); if (!best || cost < best.cost) best = { cost, plan: path.concat(EX.plan.slice(k)) }; }
    }
    if (st.task) break;
  }
  EX.plan = best ? best.plan : [];
}
export function routeOnExit(n, inE, outE) {
  if (EX.task && EX.task.corner) return;   // turning round or reversing at a junction: the task judges the moves there
  const st = EX.plan[0]; if (!st) return;
  if (st.node === n.id && st.out === outE.id) {
    EX.plan.shift();
    if (st.task === 'gb') EX.task = { type: 'gb', st: 0, t: EX.t };
    if (st.task === 'turn' || st.task === 'rev') startCornerTask(st.task, st.site);
    if (st.second) st.second = false;
    if (st.task === 'last') { EX.task = { type: 'park', prev: inE, moves: 0, lastDir: 0, revT: null, stillT: 0, t: EX.t }; EX.seen.park = true; exSay('Bitte parken Sie rückwärts in die Parklücke zwischen den beiden Fahrzeugen auf der rechten Seite ein.', 'Please reverse into the parking space between the two cars on the right.', 'P'); }
    return;
  }
  // A wrong turn is not a fault in the exam as long as it is driven safely; it is noted and the route adapts
  const missed = st.node === n.id && EX.mode === 'exam' && !st.ab;
  if (missed) { EX.missN = EX.missN || {}; EX.missN[n.id] = (EX.missN[n.id] || 0) + 1; EX.wrongTurns = (EX.wrongTurns || 0) + 1; EX.calmT = EX.t; exFault('nav', 0, 'VB', 'Hinweis: anders gefahren als angesagt – kein Fehler, solange sicher gefahren wird', 'Note: not the announced direction – no fault as long as it is driven safely', 1); }
  reroute(outE, outE.na === n ? 0 : 1, st.node === n.id ? n.id : null);
  if (missed && EX.plan[0]) {
    if (EX.plan[0].uturn) exSay('Kein Problem. Bitte fahren Sie geradeaus weiter, am Ende der Strecke wenden wir.', 'No problem. Please drive straight on; we will turn round at the end of the road.', '›');
    else exSay('Kein Problem, wir fahren anders weiter. Ich sage Ihnen den Weg an.', 'No problem, we will take another way. I will tell you where to go.', '›');
  }
}
export function routeStep(dt) {
  const P = EX.P;
  if (EX.mode === 'free' && !EX.plan.length && P.apNode && !P.jx) {
    let list = (P.apNode.connMap[P.e.id] || []).filter((c) => !/portal|deadend/.test(endNode(c.out, c.outIdx).type) && !c.out.vb);
    if (!list.length) list = P.apNode.connMap[P.e.id] || [];
    if (list.length) { const turns = list.filter((c) => c.turn !== 'straight'); const c = turns.length && RNG() < 0.6 ? pick(turns) : pick(list); EX.plan = [{ node: P.apNode.id, out: c.out.id }]; if (c.out.id === 'r1') EX.plan.push({ node: 'RE1', out: 'r2', ab: true }); }
  }
  if (EX.task && EX.task.corner) { tm('mis', false, dt); return; }
  const st = EX.plan[0];
  if (st && st.ab && P.e && P.e.id === 'r2' && !EX.ab.zone) { EX.plan.shift(); EX.ab.exitSaid = false; return; }
  if (!st || st.ab || P.jx || !P.apNode) { tm('mis', false, dt); return; }
  if (P.apNode.id !== st.node && !st.uturn) { if (tm('mis', P.v > 1, dt) > 2.5) { tm('mis', false, dt); reroute(P.e, P.dir); } return; }
  tm('mis', false, dt);
  if (st.out === 'r1' && st.said && !st.said2 && P.apDist < Math.max(55, P.v * 3.2)) {
    st.said2 = true; const c = connFor(P.apNode, P.e, 'r1'), l = c && c.turn === 'left';
    exSay('Hier bitte ' + (l ? 'links' : 'rechts') + ' auf die Autobahn.', 'Here, ' + (l ? 'left' : 'right') + ' onto the Autobahn.', SIM.mode === 'exam' ? '' : (l ? '↰' : '↱'));
  }
  if (!st.said && EX.dist > 3 && P.apDist < Math.max(st.out === 'r1' ? 260 : 75, P.v * 5.5)) {
    st.said = true; let d = describe(P.apNode, P.e, st.out);
    // "Die zweite Straße rechts": announced before the first side street when the turn follows shortly after it
    const s2 = EX.plan[1], n2 = s2 && !s2.ab && MAP.nodes[s2.node], e1 = MAP.edges[st.out];
    if (!d && n2 && e1 && e1.len < 150 && P.apNode.type !== 'pass' && n2.type !== 'roundabout' && n2.type !== 'pass' && n2.type !== 'light') {
      const c1 = connFor(P.apNode, P.e, st.out), c2 = connFor(n2, e1, s2.out), sd = c2 && c2.turn === 'left' ? -1 : 1, f = c1 ? { x: -c1.ai.d.x, z: -c1.ai.d.z } : null;
      if (c1 && c2 && c1.turn === 'straight' && c2.turn !== 'straight' && !(n2.bend && c2.pturn === 'follow') && P.apNode.arms.some((o) => o.canOut && (f.x * o.d.z - f.z * o.d.x) * sd > 0.5)) {
        s2.said = true; d = ['Bitte biegen Sie die zweite Straße ' + (sd < 0 ? 'links' : 'rechts') + ' ab.', 'Take the second road on the ' + (sd < 0 ? 'left' : 'right') + '.', sd < 0 ? '↰' : '↱'];
      }
    }
    if (!d && EX.missN && EX.missN[P.apNode.id] && P.apNode.type !== 'pass') { const c0 = connFor(P.apNode, P.e, st.out); if (c0 && c0.turn === 'straight') { const kr = P.apNode.arms.length >= 4 ? 'Kreuzung' : 'Einmündung'; d = ['Bitte fahren Sie an der nächsten ' + kr + ' geradeaus.', 'At the next junction, go straight on.', '↑']; } }
    if (d) exSay(d[0], d[1], SIM.mode === 'exam' ? '' : d[2]);
  }
}

// ---------- junction entry and exit ----------
export function hasRightArm(n, arm) {
  for (const o of n.arms) if (o !== arm && o.canIn && o.d.x * arm.d.z - o.d.z * arm.d.x > 0.5) return true; // o lies to the right of the approach direction
  return false;
}
export function onEnter(ev) {
  const P = EX.P, n = ev.node, e = ev.inEdge, jx = ev.jx, arm = n.armOf[e.id];
  jx.aggr = TR.veh.some((w) => w.tookPrio && w.aggr && (w.jn === n || (w.apNode === n && w.apDist < 6)));
  jx.ring = new Set(TR.veh.filter((w) => w.jn === n).map((w) => w.id));
  jx.nF = EX.faults.filter((f) => f.sev > 0).length;
  jx.tE = EX.t; EX.lastEnterT = EX.t; jx.ind = P.ind; jx.indDur = P.ind ? EX.t - EX.indSince : 0; jx.h0 = Math.atan2(-arm.d.z, -arm.d.x); jx.turnT = null; jx.pre = { mirror: EX.look.mirror, shL: EX.look.shL, shR: EX.look.shR };
  if (n.type === 'pass' || !arm.canIn) return;
  const v = kmh(P.v);
  if (n.type === 'light') {
    const tl = EX.tlAt && EX.tlAt.node === n && EX.tlAt.v; jx.lane = e.tl[n === e.nb ? 0 : 1] ? (tl ? 'L' : 'T') : null;
    const st = sigState(n, e.id, TR.time, tl ? 'left' : 'straight'), other = jx.lane ? sigState(n, e.id, TR.time, tl ? 'straight' : 'left') : null;
    // with separate lane signals the light that counts is the one for the way actually taken (judged on leaving)
    if (jx.lane) jx.sigOther = { turn: tl ? 'straight' : 'left', st: other };
    // Grünpfeilschild: turning right on red is allowed after a full stop; judged when the car leaves the junction
    const stR = n.rarr && n.rarr.includes(e.id) ? sigState(n, e.id, TR.time, 'right') : null;
    if ((st === 'r' || st === 'ry') && (stR === 'g' || stR === 'y')) jx.rarr = true;   // green right arrow: allowed only for turning right, judged on leaving
    else if ((st === 'r' || st === 'ry') && n.gp === e.id) jx.gp = { stopped: EX.gpStop === n };
    else if (st === 'r' || st === 'ry') exFault('red', 3, 'VB', other === 'g' ? 'Nichtbeachten des Rotlichts: bei rotem Pfeil gefahren (Grün galt nur für den Nachbarfahrstreifen)' : 'Nichtbeachten des Rotlichts der Lichtzeichenanlage', other === 'g' ? 'Drove on a red arrow (the green was for the other lane)' : 'Ran a red light', 5);
    else if (st === 'y' && EX.yellow && EX.yellow.node === n && EX.yellow.could) exFault('yellow', 2, 'VB', 'Nichtbeachten des Gelblichts: Einfahren, obwohl gefahrloses Anhalten möglich war', 'Entered on amber although stopping was possible', 5);
  }
  if (n.stop.includes(e.id) && EX.stopFlag !== n) exFault('stop', 3, 'VB', 'Nichtbeachten des Vorschriftzeichens „Halt. Vorfahrt gewähren“: nicht an der Haltlinie angehalten', 'Stop sign: no full stop at the line', 5);
  if (n.stop.includes(e.id) && EX.stopFlag === n) exPraise('stopok', 'Am Stoppschild vollständig angehalten', 'Came to a full stop at the stop sign', 5);
  EX.stopFlag = null;
  if (n.type === 'rvl' && hasRightArm(n, arm)) {
    if (v > 33) exFault('rvlfast', 2, 'GA', 'Nicht angepasste Geschwindigkeit: viel zu schnell in eine Kreuzung mit „rechts vor links“ eingefahren', 'Far too fast into a priority-to-the-right junction', 4);
    else if (v > 23) exFault('rvlfast', 1, 'GA', 'Nicht angepasste Geschwindigkeit beim Heranfahren an „rechts vor links“', 'Too fast approaching a priority-to-the-right junction', 4);
  } else if (n.type === 'prio' && !n.prio.includes(e.id) && !n.stop.includes(e.id) && v > 28) exFault('yieldfast', 1, 'GA', 'Nicht angepasste Geschwindigkeit beim Heranfahren an die Vorfahrtstraße', 'Too fast approaching the priority road', 4);
  else if (n.type === 'roundabout') {
    if (v > 32) exFault('rbfast', 1, 'GA', 'Nicht angepasste Geschwindigkeit beim Einfahren in den Kreisverkehr', 'Entered the roundabout too fast', 4);
    const st0 = EX.plan[0], cPl = st0 && st0.node === n.id ? connFor(n, e, st0.out) : P.apConn;
    jx.rbFirst = rbFirst(n, cPl);
    if (P.ind !== 0 && !(P.ind === 1 && jx.rbFirst)) exFault('rbind', 1, 'KO', 'Unzulässige Fahrtrichtungsanzeige beim Einfahren in den Kreisverkehr', 'Indicated when entering the roundabout (not allowed in Germany)', 4);
  }
}
export function onExit(ev) {
  const n = ev.node, jx = ev.jx, c = connFor(n, ev.inEdge, ev.outEdge.id);
  EX.lastExit = { t: EX.t, node: n, conn: c, ring: jx.ring };
  if (jx.skip) { routeOnExit(n, ev.inEdge, ev.outEdge); return; }   // entered during a junction task (see exStep)
  // practice and demonstration: the examiner explains who had priority in the situation just passed
  if (EX.sit && EX.sit.node === n) { if (SIM.help) exSay(EX.sit.de, EX.sit.en, 'i'); EX.sit = null; }
  if (jx.rarr && (!c || c.turn !== 'right')) exFault('red', 3, 'VB', 'Nichtbeachten des Rotlichts: bei Rot gefahren (der grüne Pfeil galt nur für Rechtsabbieger)', 'Ran a red light (the green arrow was for turning right only)', 5);
  if (jx.rarr && c && c.turn === 'right') EX.seen.rarr = true;
  if (jx.gp) {
    if (!c || c.turn !== 'right') exFault('red', 3, 'VB', 'Nichtbeachten des Rotlichts der Lichtzeichenanlage', 'Ran a red light', 5);
    else if (!jx.gp.stopped) exFault('gpstop', 2, 'VB', 'Grünpfeilschild: bei Rot ohne vorheriges Anhalten an der Haltlinie rechts abgebogen', 'Green-arrow plate: turned right on red without stopping at the line first', 5);
    else exPraise('gpok', 'Grünpfeilschild richtig genutzt: angehalten, dann bei freier Bahn rechts abgebogen', 'Green-arrow plate used correctly: stopped, then turned right when clear', 30);
  }
  if (c && jx.sigOther && (c.turn === 'left') === (jx.sigOther.turn === 'left') && /^r/.test(jx.sigOther.st) && !jx.rarr && !jx.gp && !(c.turn === 'right' && n.rarr && n.rarr.includes(ev.inEdge.id)))
    exFault('red', 3, 'VB', 'Nichtbeachten des Rotlichts: aus der falschen Spur ' + (c.turn === 'left' ? 'links abgebogen, der Pfeil nach links zeigte Rot' : 'geradeaus oder rechts gefahren, das Signal dafür zeigte Rot'), c.turn === 'left' ? 'Ran a red light: turned left from the wrong lane while the left arrow was red' : 'Ran a red light: went straight or right from the left-turn lane while that light was red', 5);
  if (c && jx.lane && n.type === 'light') {
    // Einordnen: the left-turn lane is for turning left only, the other lane for straight on and right
    if (c.turn === 'left' && jx.lane !== 'L') exFault('einordnen', 2, 'FP', 'Falsch eingeordnet: nicht aus dem Linksabbiegestreifen nach links abgebogen', 'Wrong lane: turned left from outside the left-turn lane', 5);
    else if (c.turn !== 'left' && jx.lane === 'L') exFault('einordnen', 2, 'FP', 'Falsch eingeordnet: Richtungspfeile missachtet (aus dem Linksabbiegestreifen geradeaus oder nach rechts gefahren)', 'Wrong lane: ignored the lane arrows (went straight or right from the left-turn lane)', 5);
  }
  if (jx.aggr && !EX.crash) exFault('react', 0, 'VB', 'Sichere Reaktion auf verkehrswidriges Verhalten eines anderen Verkehrsteilnehmers (Vorfahrt wurde Ihnen genommen)', 'Safe reaction when another driver took your right of way', 5);
  if (c && n.type === 'roundabout') {
    const firstOk = rbFirst(n, c) && (jx.ind === 1 || EX.indLast[1] > jx.tE - 0.5);
    if (EX.t - EX.indLast[1] > 1 && !firstOk) exFault('rbexit', 1, 'KO', 'Unterlassene Fahrtrichtungsanzeige beim Verlassen des Kreisverkehrs', 'No right indicator when leaving the roundabout', 3);
  } else if (c && n.type !== 'pass' && c.turn !== 'straight') {
    const side = c.turn === 'left' ? -1 : 1, de = sideDe(side), en = sideEn(side), tEnd = (jx.turnT || EX.t) + 0.4;
    if (jx.ind !== side) {
      const late = EX.indLast[side < 0 ? 0 : 1] > jx.tE - 0.1;
      if (!late && n.bend && c.pturn === 'follow') exFault('ind', 2, 'KO', 'Unterlassene Fahrtrichtungsanzeige beim Folgen der abknickenden Vorfahrtstraße', 'No indicator when following the bending priority road', 2); else
      if (late) exFault('ind', 1, 'KO', 'Zu späte Fahrtrichtungsanzeige nach ' + de, 'Indicated ' + en + ' too late', 2);
      else exFault('ind', 2, 'KO', 'Unterlassene Fahrtrichtungsanzeige beim Abbiegen nach ' + de, 'Turned ' + en + ' without indicating', 2);
    } else if (jx.indDur < 1.2) exFault('ind', 1, 'KO', 'Zu späte Fahrtrichtungsanzeige nach ' + de, 'Indicated ' + en + ' too late', 2);
    const pre = jx.pre || EX.look, seenM = pre.mirror > jx.tE - 14 || (jx.f_mirror != null && jx.f_mirror < tEnd);
    if (!seenM) exFault('mir', 1, 'VB', 'Unzureichende Verkehrsbeobachtung: Spiegel vor dem Abbiegen nicht benutzt', 'No mirror check before turning', 2);
    // the manoeuvre starts with the steering input towards the turn (or, failing that, when the car is clearly turning)
    const st0 = EX.steer && EX.steer.node === n ? EX.steer[side < 0 ? 'L' : 'R'] : null, tAct = st0 != null ? st0 : jx.turnT != null ? jx.turnT : EX.t;
    const shr = shJudge(side, tAct, 2.5);
    if (shr) {
      const vul = vulnerableNear(), tx = shText(shr);
      exFault('sh', vul ? 2 : 1, 'VB', 'Fehlende Verkehrsbeobachtung: kein gültiger Schulterblick nach ' + de + ' vor dem Abbiegen' + tx[0] + (vul ? ' (Radfahrer/Fußgänger in der Nähe)' : ''), 'No valid shoulder check to the ' + en + ' before turning' + tx[1] + (vul ? ' (cyclist/pedestrian nearby)' : ''), 2);
    }
  } else if (c && n.type !== 'pass' && jx.ind !== 0 && EX.t - EX.indSince > 2) exFault('indwrong', 1, 'KO', 'Irreführende Fahrtrichtungsanzeige (geblinkt, aber geradeaus gefahren)', 'Indicator on while going straight', 3);
  if (c && n.type !== 'pass' && EX.faults.filter((f) => f.sev > 0).length === jx.nF) {
    if (n.type === 'roundabout') exPraise('rbok', 'Kreisverkehr richtig befahren: Vorfahrt beachtet und beim Verlassen geblinkt', 'Roundabout done correctly: gave way and indicated when leaving', 75);
    else if (c.turn !== 'straight') exPraise('turnok', 'Abbiegen mit Spiegel, Blinker und Schulterblick richtig ausgeführt', 'Turn done correctly with mirrors, indicator and shoulder check', 75);
  }
  routeOnExit(n, ev.inEdge, ev.outEdge);
}

// ---------- continuous checks ----------
export function speedCheck(dt, abz) {
  const P = EX.P; let lim = EX.curLim;
  if (abz != null) lim = Infinity; else if (P.e && !P.jx && P.loc.dist < P.e.hw + 3) lim = limitNow(P.e, SIM.env);
  if (lim !== EX.curLim) { if (lim < EX.curLim) EX.limGrace = EX.t + 3; EX.curLim = lim; }
  EX.limitNow = lim;
  const vbE = P.e && P.e.vb && !P.jx && abz == null;
  if (vbE && tm('vb', kmh(P.v) > 13, dt) > 1.2) exFault('vbspeed', kmh(P.v) > 20 ? 2 : 1, 'GA', 'Schrittgeschwindigkeit im verkehrsberuhigten Bereich (Zeichen 325.1) überschritten (gefahren ' + Math.round(kmh(P.v)) + ' km/h)', 'Faster than walking pace in the traffic-calmed area (driven ' + Math.round(kmh(P.v)) + ' km/h)', 12);
  const k = kmh(P.v), over = EX.t < EX.limGrace || vbE ? 0 : k - lim, bs = P.e && P.e.bikeStreet && !P.jx, txt = (bs ? ' in der Fahrradstraße' : '') + ' (erlaubt ' + lim + ', gefahren ' + Math.round(k) + ' km/h)', txe = (bs ? ' in the cycle street' : '') + ' (limit ' + lim + ', driven ' + Math.round(k) + ' km/h)';
  // a limit that applies only now (Zusatzzeichen "bei Nässe", "22-6 h"): say so, it is easy to miss
  const cnd = abz == null && P.e && !P.jx && P.e.cond && lim === P.e.cond.v ? (P.e.cond.when === 'wet' ? [' – Zusatzzeichen „bei Nässe“: die Fahrbahn ist nass', ' – plate "when wet": the road is wet'] : [' – Zusatzzeichen „22-6 h“: es ist Nacht', ' – plate "22-6 h": it is night']) : ['', ''];
  if (tm('ov3', (over > 21 && lim <= 50) || over > 30, dt) > 0.8) exFault('speed3', 3, 'GA', 'Erhebliches Überschreiten der zulässigen Höchstgeschwindigkeit' + txt + cnd[0], 'More than 20 km/h over the limit' + txe + cnd[1], 15);
  else if (tm('ov2', over > 10, dt) > 1) exFault('speed2', 2, 'GA', 'Deutliches Überschreiten der zulässigen Höchstgeschwindigkeit' + txt + cnd[0], 'Well over the speed limit' + txe + cnd[1], 12);
  else if (tm('ov1', over > 4, dt) > 2) exFault('speed1', 1, 'GA', 'Überschreiten der zulässigen Höchstgeschwindigkeit' + txt + cnd[0], 'Over the speed limit' + txe + cnd[1], 12);
  if (tm('lat', Math.abs(P.v * (P.yawRate || 0)) > 4.2, dt) > 0.7) exFault('lat', 1, 'GA', 'Nicht angepasste Geschwindigkeit in der Kurve oder beim Abbiegen', 'Took a bend or turn too fast', 8);
  // Holding up traffic for no reason
  const free = !EX.lead || EX.leadGap > 55;
  const slowRoad = abz == null && P.e && !P.jx && isFinite(lim) && lim >= 50 && k < Math.min(lim, P.e.vcap ? kmh(P.e.vcap) * 1.2 : 999) * 0.55 && P.apDist > 70 && free && EX.started && !EX.task && (!EX.lastExit || EX.t - EX.lastExit.t > 9) && EX.t - (EX.calmT || -99) > 15 && !vulnerableNear(30) && !P.e.narrow && !(P.e.rail != null && railClosed() >= 0) && !(P.e.bus && TR.bus && (TR.bus.haz || TR.bus.st !== 'stop')) && !(EX.sir && !EX.sir.done) && !TR.veh.some((w) => (w.carLane || w.pull) && hyp(w.x - P.x, w.z - P.z) < 60);
  if (tm('slow', slowRoad, dt) > 10) exFault('slow', 1, 'GA', 'Zu langsames Fahren ohne triftigen Grund (Behinderung des Verkehrsflusses)', 'Driving much too slowly for no reason', 25);
}
export function roadChecks(dt) {
  const P = EX.P, e = P.e, loc = P.loc; if (!e || !loc) return;
  const far = loc.dist - e.hw;
  const bay = e.bay && loc.s > e.bay.s0 - 1 && loc.s < e.bay.s1 + 1 && loc.d * e.bay.side > 0;
  EX.wasBay = EX.inBay; EX.inBay = !!bay && far > -0.9;
  if (P.jx) return;
  if (far > (bay ? 2.8 : e.sw ? e.sw + 0.8 : 2.6)) { exCrash('offroad', 'Abkommen von der Fahrbahn', 'Left the road'); return; }
  if (!bay && far + 0.9 > 0.15 && P.v > 0.5) exFault('kerb', 2, 'FP', e.sw ? 'Überfahren des Bordsteins' : 'Überfahren der Fahrbahnbegrenzung', e.sw ? 'Drove over the kerb' : 'Drove over the edge of the road', 8);
  if (e.oneway) { if (P.fwd < -0.3 && P.v > 2) exFault('wrongway', 3, 'VB', e.kind === 'ramp' ? 'Befahren entgegen der vorgeschriebenen Fahrtrichtung' : 'Verbot der Einfahrt (Zeichen 267) missachtet: Einbahnstraße entgegen der Fahrtrichtung befahren', e.kind === 'ramp' ? 'Drove against the direction of traffic' : 'Ignored the no-entry sign: drove the wrong way down a one-way street', 20); return; }
  let bikeAhead = false; const ch = Math.cos(P.h), sh = Math.sin(P.h);
  for (const w of TR.veh) if (w.type === 'bike') { const dx = (w.x - P.x) * ch + (w.z - P.z) * sh, dy = -(w.x - P.x) * sh + (w.z - P.z) * ch; if (dx > -4 && dx < 22 && Math.abs(dy) < 4.5) bikeAhead = true; }
  const nw = e.narrow, inNw = nw && loc.s > nw.s0 - 16 && loc.s < nw.s1 + 16, c2 = e.cs / 2;
  if (e.cs) {
    // Centre strip: Sperrfläche except where it opens into the left-turn lane; lane change into the turn lane
    const tl = e.tl[P.dir], T = tl ? tl.len + tl.taper : 0, zone = !!tl && P.apDist < T + 4;
    if (tm('sperr', P.lat < c2 - 0.55 && P.lat > -c2 - 0.3 && !zone && P.v > 1, dt) > 0.7) exFault('sperr', 2, 'FP', 'Überfahren einer Sperrfläche (schraffierte Fläche in der Fahrbahnmitte)', 'Drove over the hatched area in the middle of the road', 10);
    if (Math.abs(P.lat) < c2 + 0.5 && e.isl.some((q) => loc.s > q[0] - 1.5 && loc.s < q[1] + 1.5)) exCrash('island', 'Auf die Verkehrsinsel gefahren', 'Drove onto the traffic island');
    const st = zone ? { e, dir: P.dir, v: P.inTL } : null, pv = EX.tlPrev;
    if (st && pv && pv.e === e && pv.dir === P.dir && pv.v !== st.v && P.v > 0.5) {
      const side = st.v ? -1 : 1, de = sideDe(side), en = sideEn(side);
      if (P.apDist < Math.min(20, tl.len) - 1.5) exFault('solid', 2, 'FP', 'Fahrstreifenbegrenzung (durchgezogene Linie) vor der Haltlinie überfahren – zu spät eingeordnet', 'Crossed the solid lane line before the stop line – chose the lane too late', 8);
      if (!indHeld(side, 1)) exFault('lcInd', 1, 'KO', 'Fahrstreifenwechsel: unterlassene oder zu späte Fahrtrichtungsanzeige nach ' + de, 'Lane change: no timely ' + en + ' indicator', 3);
      if (EX.t - EX.look.mirror > 7) exFault('lcMir', 1, 'VB', 'Fahrstreifenwechsel: unzureichende Verkehrsbeobachtung (Spiegel)', 'Lane change: no mirror check', 3);
      { const r = shJudge(side, EX.t, 5); if (r) { const tx = shText(r); exFault('lcSh', 1, 'VB', 'Fahrstreifenwechsel: fehlende Verkehrsbeobachtung (Schulterblick nach ' + de + ')' + tx[0], 'Lane change: no shoulder check to the ' + en + tx[1], 3); } }
      EX.seen.turnlane = true;
    }
    EX.tlPrev = st;
  } else EX.tlPrev = null;
  if (tm('wrong', P.lat + c2 < (e.zone ? -1 : -0.45) && P.v > 1 && !bikeAhead && !bay && !inNw && !(EX.task && EX.task.corner), dt) > 2) exFault('wrong', 2, 'FP', 'Nichteinhalten des Rechtsfahrgebots (Fahrstreifen des Gegenverkehrs benutzt)', 'Used the oncoming lane for no reason', 10);
  // Streets without a centre line: still keep well to the right (Rechtsfahrgebot)
  if (!e.center && !e.oneway) {
    const fs = P.dir === 0 ? loc.s - e.trimA : e.len - e.trimB - loc.s, busy = TR.veh.some((w) => (w.pull || w.carLane) && hyp(w.x - P.x, w.z - P.z) < 40) || TR.peds.some((p) => hyp(p.x - P.x, p.z - P.z) < 25)
      // parked cars on the right just ahead or beside: staying out is right, nobody weaves in and out between them
      || TR.parked.some((w) => { const dx = (w.x - P.x) * ch + (w.z - P.z) * sh, dy = -(w.x - P.x) * sh + (w.z - P.z) * ch; return dx > -20 && dx < 50 && dy > 0 && dy < 6; });
    if (tm('keepright', P.lat < 0.45 && P.lat >= (e.zone ? -1 : -0.45) && P.v > 3 && !bikeAhead && !bay && !inNw && !busy && !EX.task && P.apDist > 12 && fs > 14, dt) > 3.5) exFault('keepright', 1, 'FP', 'Nichteinhalten des Rechtsfahrgebots: ohne Grund in der Fahrbahnmitte gefahren', 'Not keeping right: drove in the middle of the road for no reason', 20);
  }
  if (e.bike) {
    const fromStart = P.dir === 0 ? loc.s - e.trimA : e.len - e.trimB - loc.s;
    if (tm('bikelane', P.lat + 0.9 > c2 + e.lw + 0.2 && P.apDist > 14 && fromStart > 10, dt) > 1.5) exFault('bikelane', vulnerableNear(15) ? 2 : 1, 'FP', 'Unzulässiges Befahren des Radfahrstreifens', 'Drove on the cycle lane', 10);
  }
}
// Narrow section with parked cars, bus with hazard lights, level crossing
export function specialChecks(dt) {
  const P = EX.P, e = P.e; if (!e || P.jx) { EX.nwIn = false; EX.prevRs = null; return; }
  if (e.narrow) {
    const nw = e.narrow, bi = nw.side < 0 ? 1 : 0, a = nw.s0 - 8, b = nw.s1 + 8, inside = P.es > a && P.es < b;
    // judged when the car really pulls out round the obstacle (leaves its lane, or reaches the obstacle), not when it
    // enters the zone: slowly coming up in its own lane while the oncoming car passes is the correct way to give way
    const pulled = inside && P.dir === bi && (P.lat < e.lw / 2 - 0.8 || (P.dir === 0 ? P.es > nw.s0 - 3 : P.es < nw.s1 + 3));
    if (pulled && !EX.nwIn && P.v > 0.5) {
      EX.seen.narrow = true;
      for (const W of TR.veh) if (W.e === e && !W.conn && W.type === 'car' && W.idx !== bi && W.v > 1) {
        const wes = edgeS(W), wd = W.idx === 0 ? a - wes : wes - b;
        if (wes > a && wes < b) exFault('narrow', 3, 'VB', 'Nichtbeachten des Vorrangs des Gegenverkehrs an der Engstelle (Gefährdung)', 'Did not give way to oncoming traffic at the narrow section (danger)', 6);
        else if (wd >= 0 && wd < Math.max(18, W.v * 4.5)) exFault('narrow', 2, 'VB', 'Nichtbeachten des Vorrangs des Gegenverkehrs an der Engstelle (Behinderung)', 'Did not give way to oncoming traffic at the narrow section', 6);
      }
      if (EX.t - EX.indLast[0] > 4) exFault('narrowInd', 1, 'KO', 'Unterlassene Fahrtrichtungsanzeige beim Ausscheren vor dem Hindernis', 'No left indicator before pulling out around the obstacle', 6);
      if (EX.t - EX.look.mirror > 8) exFault('narrowMir', 1, 'VB', 'Unzureichende Verkehrsbeobachtung vor dem Ausscheren (Spiegel)', 'No mirror check before pulling out around the obstacle', 6);
    }
    if (pulled && !EX.nwIn && P.v > 0.5 && !(EX.cool.narrow > EX.t) && !(EX.cool.narrowInd > EX.t) && !(EX.cool.narrowMir > EX.t)) exPraise('narrowok', 'Engstelle richtig durchfahren: Gegenverkehr beachtet und Ausscheren angezeigt', 'Narrow section handled correctly', 30);
    EX.nwIn = inside && (EX.nwIn || (pulled && P.v > 0.5));
  }
  { // Bus indicating to leave its stop: traffic behind has to let it out
    const b = TR.bus;
    if (e.bus && b && P.dir === b.idx && (b.st === 'out' || (b.st === 'go' && b.lo > 0.6))) {
      const rel = (P.dir === 0 ? P.es - e.trimA : e.len - e.trimB - P.es) - b.s; EX.seen.busout = true;
      // only a car still behind the bus (front clear of its rear) can let it out; one already beside it drives on
      if (rel < -(b.len + EX.P.len) / 2 - 2 && rel > -32) { EX.busBehind = EX.t; if (b.st === 'go' && P.v < 2.5) exPraise('busoutok', 'Dem Linienbus das Abfahren von der Haltestelle ermöglicht', 'Let the bus pull out of its stop', 40); }
      else if (EX.busBehind && EX.t - EX.busBehind < 5 && rel > 1 && P.v > 2) { EX.busBehind = 0; exFault('busout', 2, 'VB', 'Linienbus mit Blinker das Abfahren von der Haltestelle nicht ermöglicht (§ 20 Abs. 5 StVO)', 'Did not let the indicating bus pull out of its stop', 20); }
    } else if (!b || b.st !== 'out') EX.busBehind = 0;
  }
  if (e.bus && TR.bus && Math.abs(P.es - e.bus.s) < 9) {
    EX.seen.bus = true;
    if (TR.bus.haz && TR.bus.hazT > 4 && Math.abs(P.es - e.bus.s) < 2 && kmh(P.v) <= 12 && P.v > 0.3) exPraise('busok', 'Mit Schrittgeschwindigkeit am Bus mit Warnblinklicht vorbeigefahren', 'Passed the bus with hazard lights at walking pace', 40);
    if (TR.bus.haz && TR.bus.hazT > 4 && tm('bus', kmh(P.v) > 12, dt) > 0.4) exFault('bus', 2, 'GA', 'Am haltenden Bus mit Warnblinklicht nicht mit Schrittgeschwindigkeit vorbeigefahren', 'Passed a bus with hazard lights faster than walking pace', 10);
  }
  if (e.rail != null) {
    const rs = (P.dir === 0 ? e.rail - P.es : P.es - e.rail) - P.len / 2 - 3;
    if (EX.prevRs != null && EX.prevRs > 0 && rs <= 0) { EX.seen.rail = true; if (railClosed() > 2.5) exFault('rail', 3, 'VB', 'Bahnübergang trotz rotem Blinklicht und sich senkender Schranke überquert', 'Crossed the level crossing against the red light', 8); }
    EX.prevRs = rs;
    if (railClosed() > 3 && rs > 0 && rs < 14 && P.v < 0.2) exPraise('railok', 'Am geschlossenen Bahnübergang richtig gewartet', 'Waited correctly at the closed level crossing', 60);
    const T = TR.train; if (T.on && Math.abs(P.z - T.z) < 3 && Math.abs(P.x - T.x) < T.len / 2 + 2.5) exCrash('train', 'Zusammenstoß mit einem Zug', 'Hit by a train');
  } else EX.prevRs = null;
}
export function followCheck(dt) {
  const P = EX.P, ch = Math.cos(P.h), sh = Math.sin(P.h); let best = null, bg = 1e9;
  const see = (w) => {
    const dx = (w.x - P.x) * ch + (w.z - P.z) * sh; if (dx <= 0 || dx > 90) return;
    const dy = -(w.x - P.x) * sh + (w.z - P.z) * ch;
    if (w.type === 'bike') {
      // Passing a cyclist: sideways clearance (1.5 m in the same lane; a cyclist in a marked bike lane is passed in
      // the car's own lane, which is a fault only when the car comes close to the bike lane)
      if (dx < 4 && P.v > w.v + 1.5 && Math.abs(dy) - 1.2 < (w.carLane ? 1.15 : 0.7) && Math.cos(w.h - P.h) > 0.6) exFault('bikegap', 2, 'FP', 'Unterschreitung des Sicherheitsabstands zur Seite beim Überholen eines Radfahrers (innerorts mindestens 1,5 m)', 'Passed a cyclist too closely (at least 1.5 m needed)', 8);
      return;
    }
    if (Math.abs(dy) > 1.3 || Math.cos(w.h - P.h) < 0.6) return;
    const g = dx - (w.len + P.len) / 2; if (g < bg) { bg = g; best = w; }
  };
  for (const w of TR.veh) see(w); for (const w of TR.ab) see(w);
  EX.lead = best; EX.leadGap = bg;
  const k = kmh(P.v), on = k > 25 && !!best;
  if (tm('fq', on && bg < k / 4, dt) > 1.2) exFault('followQ', 2, 'FP', 'Erhebliche Unterschreitung des Sicherheitsabstands nach vorne (weniger als ¼ Tacho)', 'Following far too closely (less than ¼ of speed in metres)', 10);
  else if (tm('fh', on && bg < k / 2 && EX.t - EX.ab.lcT > 5, dt) > 2.5) exFault('followH', 1, 'FP', 'Unterschreitung des Sicherheitsabstands nach vorne (weniger als ½ Tacho)', 'Following too closely (less than half of speed in metres)', 12);
}
// Right of way: is the player about to cut across a vehicle it must give way to?
export function rowCheck() {
  const P = EX.P, n = P.jx ? P.jx.node : P.apNode && P.apDist < 2 ? P.apNode : null;
  if (!n || P.v < 0.8) return;
  const pc = P.jx ? P.conn : P.apConn; if (!pc || (P.jx && P.jx.row)) return;
  for (const W of TR.veh) {
    let wc = null;
    if (W.jn === n && W.conn) wc = W.conn; else if (W.apNode === n && W.apConn && W.apDist < 35) wc = W.apConn;
    if (!wc || W.v < 1.5 || W.tookPrio || TR.time - (W.waitedAt || -9) < 2.5) continue;
    if (n.type === 'roundabout' && P.jx && P.jx.ring && !P.jx.ring.has(W.id)) continue;
    let must = yieldsTo(pc, wc);
    if (n.type === 'roundabout' && W.jn === n && n.cr[pc.id + '|' + wc.id] && (!P.jx || P.s < 9)) must = true;
    if (!must) continue;
    const lim = W.type === 'bike' ? 1.7 : 2.3;
    const ring = n.type === 'roundabout';
    for (let t = 0.3; t < (ring ? 1.7 : 2.2); t += 0.3) {
      let poly = W.poly, s = W.s + W.v * t;
      if (s > poly.len && !W.conn && W.next) { s -= poly.len; poly = W.next.poly; }
      const q = poly.at(s), hh = P.h + (P.yawRate || 0) * t * 0.5;
      if (hyp(P.x + Math.cos(hh) * P.v * t - q.x, P.z + Math.sin(hh) * P.v * t - q.z) < lim) {
        if (P.jx) P.jx.row = true;
        const bike = W.type === 'bike';
        exFault('row', 3, 'VB', bike ? 'Nichtbeachten des Vorrangs eines Radfahrers beim Abbiegen (Gefährdung)' : n.bend ? 'Nichtbeachten der abknickenden Vorfahrt (Zusatzzeichen 1002): Gefährdung eines Vorfahrtberechtigten' : n.quiet ? 'Beim Ausfahren aus dem verkehrsberuhigten Bereich die Vorfahrt nicht beachtet (§ 10 StVO)' : 'Nichtbeachten der Vorfahrt (Gefährdung eines anderen Verkehrsteilnehmers)', bike ? 'Endangered a cyclist while turning (ignored their priority)' : 'Ignored right of way – endangered another vehicle', 4);
        return;
      }
    }
  }
}
export function forcedBrakes() {
  const P = EX.P;
  for (const ev of TR.events) {
    if (ev.type !== 'forcedBrake' || ev.veh.tookPrio) continue; const W = ev.veh;
    if (ev.ab) { if (EX.t - EX.ab.moveT < 3 || EX.t - EX.ab.lcT < 4) exFault('abcut', 2, 'VB', 'Vermeidbare Behinderung des nachfolgenden Verkehrs beim Einfädeln oder Fahrstreifenwechsel', 'Cut in front of traffic when merging or changing lanes', 8); continue; }
    if (EX.t - EX.pullOutT < 5) { exFault('pullcut', 2, 'VB', 'Vermeidbare Behinderung des fließenden Verkehrs beim Anfahren', 'Pulled out into the path of moving traffic', 8); continue; }
    // braking behind the player because the player stops for a hazard (ball, child, pedestrian, opening door) is not a right-of-way fault
    const hazard = (EX.ballEv && !EX.ballEv.done) || (EX.doorEv && !EX.doorEv.done) || TR.peds.some((p) => p.onRoad && hyp(p.x - P.x, p.z - P.z) < 30);
    const recent = EX.lastExit && EX.t - EX.lastExit.t < 4, n = hazard ? null : P.jx ? P.jx.node : recent ? EX.lastExit.node : null; if (!n) continue;
    const pc = P.jx ? P.conn : EX.lastExit.conn, ringSet = P.jx ? P.jx.ring : EX.lastExit.ring;
    if (n.type === 'roundabout' && ringSet && !ringSet.has(W.id)) continue;
    const wc = W.conn && W.conn.node === n ? W.conn : W.apNode === n ? W.apConn : W.lastConn && W.lastConn.node === n ? W.lastConn : null;
    if (pc && wc && (yieldsTo(pc, wc) || (n.type === 'roundabout' && n.cr[pc.id + '|' + wc.id]))) exFault('rowH', 2, 'VB', 'Vermeidbare Behinderung eines Vorfahrtberechtigten', 'Forced a vehicle with right of way to brake hard', 6);
  }
}
export function pedChecks() {
  const P = EX.P, ch = Math.cos(P.h), sh = Math.sin(P.h), e = P.e;
  // Zebra crossing: what is happening at the moment the front bumper reaches the stripes
  if (e && e.zebra != null && !P.jx) {
    const fs = P.es + (P.dir === 0 ? 2.15 : -2.15), zl = e.zebra + (P.dir === 0 ? -2.5 : 2.5);
    if (EX.prevFs != null && (EX.prevFs - zl) * (fs - zl) <= 0 && P.v > 0.5) {
      for (const p of TR.peds) if (p.zebra && p.e === e) {
        if (p.state === 'cross' && p.onRoad) exFault('zebra', 3, 'VB', 'Nichtbeachten des Vorrangs am Fußgängerüberweg (Gefährdung eines Fußgängers)', 'Endangered a pedestrian on the zebra crossing', 5);
        else if (p.state === 'wait' && p.waitT > 2) exFault('zebra', 2, 'VB', 'Nichtbeachten des Vorrangs am Fußgängerüberweg (wartender Fußgänger)', 'Did not let a waiting pedestrian cross at the zebra crossing', 5);
      }
    }
    EX.prevFs = fs;
    const zd = P.dir === 0 ? zl - fs : fs - zl;
    if (zd > 0 && zd < 12 && P.v < 0.2 && TR.peds.some((p) => p.zebra && p.e === e && p.state === 'cross')) exPraise('zebraok', 'Fußgänger am Überweg vorgelassen', 'Let the pedestrian cross at the zebra crossing', 40);
  } else EX.prevFs = null;
  // Turning: pedestrians crossing the street the player turns into have priority (§ 9 Abs. 3 StVO). Judged when the
  // front bumper reaches their crossing line, a few metres into the new street (sim/situations.js crossingPeds)
  if (e && !P.jx) {
    const fs = P.es + (P.dir === 0 ? 2.15 : -2.15);
    for (const p of TR.peds) if (p.turnCross && p.e === e && !p.judged) {
      if (p.prevFs != null && (p.prevFs - p.cs) * (fs - p.cs) <= 0 && P.v > 0.5) {
        p.judged = true;
        const dy = -(p.x - P.x) * sh + (p.z - P.z) * ch;
        if (p.onRoad && Math.abs(dy) < 2.6) exFault('pedturn', 3, 'VB', 'Nichtbeachten des Vorrangs von Fußgängern beim Abbiegen (Gefährdung, § 9 Abs. 3 StVO)', 'Did not let a pedestrian cross when turning – endangered them', 6);
        // waiting at the kerb counts only when they were there before the driver entered the junction (then the driver
        // could have waited at the line) and long enough to be seen (2.5 s); one who arrives later waits for the car
        else if (p.onRoad || (p.state === 'kerb' && p.t - p.kerbT > 2.5 && EX.t - (p.t - p.kerbT) < (EX.lastEnterT ?? Infinity) - 0.3)) exFault('pedturn', 2, 'VB', 'Nichtbeachten des Vorrangs von Fußgängern beim Abbiegen (§ 9 Abs. 3 StVO)', 'Did not let pedestrians cross the street you turned into', 6);
        else if (p.state === 'leave') exPraise('pedturnok', 'Beim Abbiegen die Fußgänger über die Straße gelassen', 'Let the pedestrians cross when turning', 40);
      }
      p.prevFs = fs;
    }
  }
  for (const p of TR.peds) if (p.onRoad && !p.ball) {
    const dx = (p.x - P.x) * ch + (p.z - P.z) * sh, dy = -(p.x - P.x) * sh + (p.z - P.z) * ch;
    if (Math.abs(dx) < P.len / 2 + 0.3 && Math.abs(dy) < P.wid / 2 + 0.3) exCrash('pedhit', p.child ? 'Kind angefahren' : 'Fußgänger angefahren', p.child ? 'Hit a child' : 'Hit a pedestrian');
    else if (P.v > 3 && dx > -1 && dx < 3.5 && Math.abs(dy) < 1.9) exFault('pednear', 2, 'VB', p.child ? 'Kind auf der Fahrbahn gefährdet (zu schnell/zu dicht vorbeigefahren)' : 'Fußgänger gefährdet', p.child ? 'Endangered a child on the road' : 'Endangered a pedestrian', 6);
  }
}
export function collisionCheck() {
  const P = EX.P, ch = Math.cos(P.h), sh = Math.sin(P.h), hl = P.len / 2 - 0.9;
  const hit = (w) => {
    if (Math.abs(w.x - P.x) > 12 || Math.abs(w.z - P.z) > 12) return false;
    const wl = Math.max(0, w.len / 2 - w.wid / 2), wc = Math.cos(w.h), ws = Math.sin(w.h), r = 0.9 + w.wid / 2 - 0.2, m = Math.max(1, Math.ceil(wl / 1.2));
    for (let i = -1; i <= 1; i++) for (let j = -m; j <= m; j++) {
      const dx = P.x + ch * hl * i - (w.x + wc * wl * j / m), dz = P.z + sh * hl * i - (w.z + ws * wl * j / m);
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  };
  for (const w of TR.veh) if (hit(w)) { exCrash('crash', w.type === 'bike' ? 'Zusammenstoß mit einem Radfahrer' : 'Zusammenstoß mit einem anderen Fahrzeug', w.type === 'bike' ? 'Collision with a cyclist' : 'Collision with another vehicle'); return; }
  for (const w of TR.ab) if (hit(w)) { exCrash('crash', 'Zusammenstoß auf der Autobahn', 'Collision on the Autobahn'); return; }
  for (const w of TR.parked) if (hit(w)) { exCrash('crash', 'Haltendes Fahrzeug angefahren', 'Hit a parked vehicle'); return; }
  for (const o of OBST) {
    for (let i = -1; i <= 1; i++) {
      const dx = P.x + ch * 1.6 * i - o.x, dz = P.z + sh * 1.6 * i - o.z, lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
      if (Math.abs(lx) < o.hl + 0.7 && Math.abs(lz) < o.hw + 0.7) { exCrash('wall', 'Gegen ein Hindernis gefahren', 'Hit an obstacle'); return; }
    }
  }
}

// ---------- Autobahn ----------
export function abCheck(dt) {
  const P = EX.P, A = EX.ab;
  const onRamp = P.loc && P.loc.e.oneway && P.loc.dist < P.loc.e.hw + 0.5 && (P.x < AB.accel[0] || P.x > AB.decel[1]);
  if (onRamp || P.x < AB.x0 || P.x > AB.x1 || P.z > AB.zOuterE + 2.2 || P.z < AB.zMedE - 2.5) { A.zone = null; return null; }
  const inAcc = P.x >= AB.accel[0] - 5 && P.x <= AB.accel[1] + AB.taper, inDec = P.x >= AB.decel[0] - AB.taper && P.x <= AB.decel[1] + 5;
  const zone = P.z > AB.zEdgeE ? (inAcc || inDec ? 'aux' : 'shoulder') : P.z > AB.zLaneSep ? 0 : 1;
  const prev = A.zone; A.zone = zone;
  if (Math.abs(P.v * Math.sin(P.h)) > 0.3) A.moveT = EX.t;
  const st = EX.plan[0];
  if (!st || !st.ab) EX.plan.unshift({ node: 'RE1', out: 'r2', ab: true });
  const rank = { aux: -1, shoulder: -1, 0: 0, 1: 1 };
  if (prev != null && prev !== zone && prev !== 'shoulder' && zone !== 'shoulder') {
    const side = rank[zone] > rank[prev] ? -1 : 1, de = sideDe(side), en = sideEn(side);
    const what = prev === 'aux' ? 'Einfädeln' : zone === 'aux' ? 'Ausfädeln' : 'Fahrstreifenwechsel', whatE = prev === 'aux' ? 'Merging' : zone === 'aux' ? 'Exiting' : 'Lane change';
    if (!indHeld(side, 1.2)) exFault('lcInd', 1, 'KO', what + ': unterlassene oder zu späte Fahrtrichtungsanzeige nach ' + de, whatE + ': no timely ' + en + ' indicator', 3);
    if (EX.t - EX.look.mirror > 7) exFault('lcMir', 1, 'VB', what + ': unzureichende Verkehrsbeobachtung (Spiegel)', whatE + ': no mirror check', 3);
    const shr = shJudge(side, EX.t, 5);
    if (shr) {
      let near = false; const lz = zone === 'aux' ? AB.zAux : AB.laneE[zone];
      for (const c of TR.ab) if (c.dir > 0 && Math.abs(c.z - lz) < 2.6 && c.x - P.x > -45 && c.x - P.x < 12) near = true;
      exFault('lcSh', near ? 2 : 1, 'VB', what + ': fehlende Verkehrsbeobachtung (Schulterblick nach ' + de + ')' + (near ? ' (Fahrzeug im toten Winkel möglich)' : ''), whatE + ': no shoulder check to the ' + en + (near ? ' (vehicle nearby)' : ''), 3);
    }
    if (prev === 'aux' && kmh(P.v) < 70) exFault('mergeslow', 1, 'GA', 'Einfädelungsstreifen nicht zum Beschleunigen genutzt (unter 70 km/h eingefädelt)', 'Did not use the acceleration lane to get up to speed (merged below 70 km/h)', 5);
    if (zone === 'aux' && inDec && kmh(P.v) < 70 && EX.leadGap > 60) exFault('exitslow', 1, 'GA', 'Vermeidbares Verzögern auf dem durchgehenden Fahrstreifen vor dem Ausfädelungsstreifen', 'Braked hard on the main carriageway before the exit lane', 5);
    if (prev === 'aux' && zone === 0 && !(EX.cool.lcInd > EX.t) && !(EX.cool.lcMir > EX.t) && !(EX.cool.lcSh > EX.t) && !(EX.cool.mergeslow > EX.t)) exPraise('mergeok', 'Zügig und sicher auf die Autobahn eingefädelt', 'Merged onto the Autobahn briskly and safely', 30);
    A.lcT = EX.t;
  }
  if (zone === 'shoulder' && P.v > 1) exFault('shoulder', 2, 'FP', 'Unzulässiges Befahren des Seitenstreifens', 'Drove on the hard shoulder', 10);
  const k = kmh(P.v), main = zone === 0 || zone === 1;
  let rightFree = true, passing = false;
  for (const c of TR.ab) if (c.dir > 0) {
    const dx = c.x - P.x;
    if (Math.abs(c.z - AB.laneE[0]) < 2.6 && dx > -25 && dx < 160) rightFree = false;
    if (zone === 0 && Math.abs(c.z - AB.laneE[1]) < 1 && Math.abs(dx) < 6 && P.v - c.v > 3) passing = true;
  }
  if (tm('keepR', zone === 1 && rightFree && P.x < AB.decel[0] - 100, dt) > 12) exFault('keepR', 1, 'FP', 'Nichteinhalten des Rechtsfahrgebots (links geblieben, obwohl rechts frei)', 'Stayed in the left lane although the right lane was free', 30);
  if (passing && k > 60) exFault('passR', 2, 'VB', 'Unzulässiges Überholen auf der rechten Seite', 'Overtook on the right', 20);
  if (tm('abslow', main && k < 80 && EX.leadGap > 80 && P.x > AB.accel[1] + 150 && P.x < AB.decel[0] - 80, dt) > 8) exFault('abslow', 1, 'GA', 'Zu langsames Fahren ohne triftigen Grund auf der Autobahn', 'Too slow on the Autobahn for no reason (below 80 km/h)', 25);
  if (tm('abfast', k > 140, dt) > 4) exFault('abfast', 1, 'GA', 'Richtgeschwindigkeit 130 km/h deutlich überschritten', 'Well above the recommended 130 km/h', 30);
  const join = (P.x > 590 && P.x < 645) || (P.x > 2390 && P.x < 2450);
  if (P.z - 0.9 < AB.zMedE - 0.4) exCrash('rail', 'Mittelleitplanke berührt', 'Hit the central barrier');
  else if (!join && P.z + 0.9 > (zone === 'aux' ? -686.3 : AB.zOuterE) + 1.1) exCrash('rail', 'Leitplanke berührt', 'Hit the crash barrier');
  if (!A.exitSaid && P.x > 1650 && P.x < AB.decel[0]) { A.exitSaid = true; exSay('Bitte verlassen Sie die Autobahn an der nächsten Ausfahrt.', 'Please take the next exit.', '↱'); }
  if (main && P.x > AB.decel[1] + 45) {
    A.exitSaid = false; A.zone = null;
    EX.teleport = { x: 1700, z: AB.laneE[0], h: 0, v: ms(100), clear: 90 };
    exSay('Ausfahrt verpasst. Ich setze Sie vor die Ausfahrt zurück.', 'You missed the exit. I am putting you back before it.', '↱');
  }
  return zone;
}

// ---------- special tasks and random events ----------
export function taskStep(dt) {
  const P = EX.P, T = EX.task;
  if (EX.inBay !== EX.wasBay && !EX.inBay && !EX.started) {
    // Pulling out of the parking bay at the start
    EX.started = true; EX.pullOutT = EX.t;
    // the left signal may have cancelled itself when the wheel came back straight while moving off
    const pullIndOk = (P.ind === -1 && EX.t - EX.indSince >= 1) || (EX.prevSide === -1 && EX.t - EX.indLast[0] < 4 && EX.indLast[0] - EX.prevSince >= 1);
    if (!pullIndOk) exFault('pullInd', 1, 'KO', 'Unterlassene oder zu späte Fahrtrichtungsanzeige beim Anfahren', 'Pulled out without a timely left indicator', 3);
    if (shJudge(-1, EX.t, 5)) exFault('pullSh', vulnerableNear() ? 2 : 1, 'VB', 'Fehlende Verkehrsbeobachtung beim Anfahren (Schulterblick nach links)', 'No shoulder check to the left when pulling out', 3);
    if (EX.t - EX.look.mirror > 8) exFault('pullMir', 1, 'VB', 'Unzureichende Verkehrsbeobachtung beim Anfahren (Spiegel)', 'No mirror check when pulling out', 3);
  }
  if (!EX.started && EX.dist > 25) EX.started = true;
  if (!T) return;
  if (T.type === 'gb') {
    const on = P.e && P.e.id === MAP.role.gb && !P.jx;
    if (T.st === 0 && EX.t - T.t > 1.2) { T.st = 1; exSay('Wir führen jetzt eine Gefahrbremsung durch. Beschleunigen Sie bitte auf 30 km/h. Auf mein Kommando „Jetzt“ bremsen Sie mit höchstmöglicher Verzögerung bis zum Stillstand.', 'Emergency stop: speed up to 30 km/h. When I say "Jetzt", brake as hard as you can until the car stops.', '!'); T.t = EX.t; }
    else if (T.st === 1) {
      if (on && kmh(P.v) >= 20 && P.apDist > 26 && EX.t - T.t > 4) { T.st = 2; T.t0 = EX.t; T.v0 = P.v; T.d0 = EX.dist; T.react = null; exSay('Jetzt!', 'Now!', '!'); }
      else if (!on || P.apDist < 24) { EX.task = null; exSay('Die Gefahrbremsung lassen wir aus. Bitte fahren Sie weiter.', 'We will skip the emergency stop. Please continue.', ''); }
    } else if (T.st === 2) {
      // judged on the driver, not on the input device: react in time, reach full brake force at once, hold it to the stop
      const bIn = P.brakeIn || 0;
      if (T.react == null && bIn > 0.6) T.react = EX.t - T.t0;
      if (T.react != null) { if (T.full == null && bIn >= 0.95) T.full = EX.t - T.t0 - T.react; if (bIn < 0.5 && P.v > 0.3) T.rel = true; }
      if (P.v < 0.3 || EX.t - T.t0 > 6) {
        const d = EX.dist - T.d0, ok = P.v < 0.3 && T.react != null && T.react < 1.3 && T.full != null && T.full < 0.8 && !T.rel;
        if (ok) exFault('gbok', 0, 'FB', 'Abbremsen mit höchstmöglicher Verzögerung gut ausgeführt (Bremsweg ' + d.toFixed(1) + ' m)', 'Emergency stop done well (stopped in ' + d.toFixed(1) + ' m)', 1);
        else exFault('gb', 1, 'FB', 'Abbremsen mit höchstmöglicher Verzögerung: zu spät oder nicht mit voller Kraft gebremst', 'Emergency stop: braked too late or not hard enough', 1);
        EX.task = null; exSay('Danke. Bitte fahren Sie weiter und folgen Sie dem Straßenverlauf.', 'Thank you. Please continue.', '');
      }
    }
  } else if (T.type === 'park') parkStep(dt, T);
  else if (T.corner) cornerStep(dt, T);
}
// ---------- Grundfahraufgabe: rückwärts in eine Parklücke (Längsaufstellung) ----------
// Pose of the car relative to the parking gap: u along the direction of travel, lat to the right
// (towards the kerb of the bay), dh heading relative to the road. Corners give kerb and gap clearance.
export function parkPose() {
  const P = EX.P, e = MAP.edges[MAP.role.park], g = e.bay.gap, pr = e.poly.project(P.x, P.z), q = e.poly.at(pr.s);
  const back = e.bay.side > 0 ? 1 : -1; // travel direction along the edge for which the bay is on the right
  const tH = Math.atan2(q.dz * back, q.dx * back), dh = wrapPi(P.h - tH), lat = pr.d * back, u = pr.s * back;
  const kerb = e.hw + 2.5; let maxLat = -1e9, u0 = 1e9, u1 = -1e9;
  for (const fx of [P.len / 2, -P.len / 2]) for (const fy of [P.wid / 2, -P.wid / 2]) {
    const cl = lat + fx * Math.sin(dh) + fy * Math.cos(dh), cu = u + fx * Math.cos(dh) - fy * Math.sin(dh);
    maxLat = Math.max(maxLat, cl); u0 = Math.min(u0, cu); u1 = Math.max(u1, cu);
  }
  const gu0 = Math.min(g.s0 * back, g.s1 * back), gu1 = Math.max(g.s0 * back, g.s1 * back);
  return { e, dh, lat, u, kerb, kerbGap: kerb - maxLat, front: gu1 - u1, rear: u0 - gu0, inGap: u0 > gu0 - 0.05 && u1 < gu1 + 0.05 && lat > kerb - 2.2, back, gu0, gu1 };
}
export function parkStep(dt, T) {
  const P = EX.P, e = MAP.edges[MAP.role.park];
  if (P.e && P.e !== e && P.e !== T.prev && !P.jx) {
    exFault('parkBad', 2, 'FB', 'Grundfahraufgabe „Rückwärtsfahren in eine Parklücke“ nicht durchgeführt (an der Lücke vorbeigefahren)', 'Reverse parking not done (drove past the space)', 1);
    exSay('Sie sind an der Parklücke vorbeigefahren. Die Fahrt ist damit beendet.', 'You drove past the parking space. The drive ends here.', ''); exFinish(); return;
  }
  if (P.e !== e || P.jx) return;
  const G = parkPose(), dirNow = P.sv > 0.12 ? 1 : P.sv < -0.12 ? -1 : 0;
  if (dirNow === -1 && T.revT == null) {
    T.revT = EX.t; T.moves = 1; T.lastDir = -1;
    // Before reversing: look all round (over the shoulder) and signal the intention to park
    if (EX.t - Math.max(EX.look.shL, EX.look.shR) > 6) exFault('parkLook', 1, 'VB', 'Unzureichende Verkehrsbeobachtung vor dem Rückwärtsfahren (Rundumblick, Schulterblick)', 'No look round (shoulder check) before reversing', 30);
    if (EX.t - EX.indLast[1] > 10) exFault('parkInd', 1, 'KO', 'Unterlassene Fahrtrichtungsanzeige (rechts) vor dem Einparken', 'No right indicator before parking', 30);
  } else if (dirNow && T.revT != null && dirNow !== T.lastDir) { T.moves++; T.lastDir = dirNow; }
  if (T.revT != null) {
    if (tm('parkFast', P.sv < -ms(8.5), dt) > 0.5) exFault('parkFast', 1, 'GA', 'Zu schnelles Rückwärtsfahren beim Einparken (Schrittgeschwindigkeit)', 'Reversed too fast while parking (walking pace only)', 10);
    if (G.kerbGap < -0.35 && P.v > 0.05) exFault('parkKerb', 2, 'FP', 'Bordstein beim Einparken überfahren', 'Drove up onto the kerb while parking', 10);
    else if (G.kerbGap < -0.03 && P.v > 0.05) exFault('parkKerb', 1, 'FP', 'Bordstein beim Einparken berührt', 'Touched the kerb while parking', 10);
  }
  T.stillT = P.v < 0.05 ? T.stillT + dt : 0;
  const dhDeg = Math.abs(G.dh) * 180 / Math.PI, good = G.inGap && dhDeg < 6 && G.kerbGap < 0.5;
  // Parked forwards and stopped in the bay instead of reversing
  if (T.revT == null && EX.inBay && T.stillT > 3) T.revT = EX.t - 0.01, T.fwd = true;
  if (T.revT == null) return;
  if (!((T.stillT > 1.5 && (P.hand || P.gear === 'N' || good)) || T.stillT > 7 || EX.t - T.revT > 150)) return;
  const corr = Math.max(0, T.moves - 1), bad = [], badE = [], minor = [], minorE = [];
  if (T.fwd) { bad.push('vorwärts statt rückwärts eingeparkt'); badE.push('parked forwards instead of reversing'); }
  if (!G.inGap) { bad.push('Fahrzeug steht nicht vollständig in der Parklücke'); badE.push('car not fully inside the space'); }
  if (corr > 2) { bad.push(corr + ' Korrekturzüge (höchstens 2)'); badE.push(corr + ' corrections (2 at most)'); }
  if (dhDeg >= 12) { bad.push('deutlich schräg (' + dhDeg.toFixed(0) + '°)'); badE.push('clearly at an angle (' + dhDeg.toFixed(0) + '°)'); }
  else if (dhDeg >= 6) { minor.push('nicht parallel zum Bordstein (' + dhDeg.toFixed(0) + '°)'); minorE.push('not parallel to the kerb (' + dhDeg.toFixed(0) + '°)'); }
  const cm = Math.round(Math.max(0, G.kerbGap) * 100);
  if (G.kerbGap >= 0.8) { bad.push('zu weit vom Bordstein (' + cm + ' cm)'); badE.push('too far from the kerb (' + cm + ' cm)'); }
  else if (G.kerbGap >= 0.5) { minor.push('Abstand zum Bordstein zu groß (' + cm + ' cm)'); minorE.push('too far from the kerb (' + cm + ' cm)'); }
  if (bad.length) exFault('parkBad', 2, 'FB', 'Grundfahraufgabe „Rückwärtsfahren in eine Parklücke“ nicht erfüllt: ' + bad.concat(minor).join(', '), 'Reverse parking not passed: ' + badE.concat(minorE).join(', '), 1);
  else if (minor.length) exFault('parkMinor', 1, 'FB', 'Einparken mit Mängeln: ' + minor.join(', '), 'Parking with flaws: ' + minorE.join(', '), 1);
  else exPraise('parkok', 'Rückwärts eingeparkt: parallel, ' + cm + ' cm vom Bordstein, ' + corr + ' Korrekturzug' + (corr === 1 ? '' : 'e'), 'Reverse-parked: parallel, ' + cm + ' cm from the kerb, ' + corr + ' correction' + (corr === 1 ? '' : 's'), 1);
  if (!P.hand) exFault('parkHand', 1, 'FB', 'Fahrzeug nach dem Abstellen nicht gegen Wegrollen gesichert (Handbremse)', 'Did not secure the car with the handbrake after parking', 1);
  EX.task = null; exSay('Danke. Damit ist die Prüfungsfahrt beendet.', 'Thank you. That is the end of the test.', ''); exFinish();
}

// ---------- scenarios: emergency vehicle, car pulling out, ball, cyclist on a cycle street, weather, manual box ----------
// Outer edge of the driver's door of a car parked on the right (door on its left side, towards the road)
export function doorTip(c) {
  const fx = Math.cos(c.h), fz = Math.sin(c.h), lx = fz, lz = -fx, a = Math.min(1, c.door || 0) * 1.15;
  const hx = c.x + fx * (c.len / 2 - 1.05) + lx * c.wid / 2, hz = c.z + fz * (c.len / 2 - 1.05) + lz * c.wid / 2;
  return { x: hx + (-fx * Math.cos(a) + lx * Math.sin(a)) * 1.0, z: hz + (-fz * Math.cos(a) + lz * Math.sin(a)) * 1.0 };
}
export function relPos(w) { const P = EX.P, ch = Math.cos(P.h), sh = Math.sin(P.h); return { dx: (w.x - P.x) * ch + (w.z - P.z) * sh, dy: -(w.x - P.x) * sh + (w.z - P.z) * ch }; }
export function scenarioStep(dt) {
  const P = EX.P, e = P.e;
  // Einsatzfahrzeug mit Blaulicht und Martinshorn von hinten: sofort freie Bahn schaffen (§ 38 StVO)
  const S = TR.siren;
  if (S && !S.dead) {
    const r = relPos(S);
    if (!EX.sir && r.dx < -6 && r.dx > -80 && Math.cos(S.h - P.h) > 0.8) { EX.sir = { t0: EX.t, v0: P.v, lat0: P.lat || 0, react: false, acc: false }; EX.seen.siren = true; }
    const R = EX.sir;
    if (R && !R.done) {
      if (P.v < R.v0 * 0.8 || P.v < ms(25) || (P.lat || 0) - R.lat0 > 0.35) R.react = true;
      if (P.v > R.v0 + 2.5 && !R.react) R.acc = true;
      if (r.dx > 4 || EX.t - R.t0 > 22) {
        R.done = true;
        if (!R.react || R.acc) exFault('siren', 2, 'VB', 'Einsatzfahrzeug mit blauem Blinklicht und Einsatzhorn nicht sofort freie Bahn geschaffen (§ 38 StVO)', 'Did not make way at once for an emergency vehicle with blue lights and siren', 20);
        else exPraise('sirenok', 'Dem Einsatzfahrzeug richtig Platz gemacht (langsamer, nach rechts)', 'Made way correctly for the emergency vehicle (slowed, moved right)', 20);
      }
    }
  } else if (S && S.dead) { TR.siren = null; EX.sir = null; }
  // Fahrzeug parkt vor Ihnen aus: Bremsbereitschaft
  const Q = EX.pullEv;
  if (Q && !Q.done) {
    const W = Q.v, r = relPos(W), gap = r.dx - (W.len + P.len) / 2, closing = P.v - W.v * Math.cos(W.h - P.h);
    if (!W.dead && gap > -1 && gap < 4 && closing > 1.5 && Math.abs(r.dy) < 2.6) { Q.bad = true; exFault('pullout', 2, 'VB', 'Fehlende Bremsbereitschaft: zu dicht auf ein ausparkendes Fahrzeug aufgefahren', 'Not ready to brake: got far too close to a car pulling out', 10); }
    // the pull-out is over once the car has left its parking place and driven on for 4 s; after that it is ordinary
    // traffic (a too short gap then counts as following too closely, not as 'not ready to brake for a car pulling out')
    if (!W.pull && Q.outT == null) Q.outT = EX.t;
    if (W.dead || r.dx < -2 || EX.t - Q.t0 > 25 || (!W.pull && W.v > 5 && gap > 12) || (Q.outT != null && EX.t - Q.outT > 4)) {
      Q.done = true; if (!Q.bad && !EX.crash) exPraise('pullok', 'Auf das ausparkende Fahrzeug vorausschauend reagiert', 'Reacted in good time to the car pulling out', 30);
    }
  }
  // Ball auf der Fahrbahn: ein Kind kann folgen
  const B = EX.ballEv;
  if (B && !B.done) {
    if (P.v < B.v0 * 0.7 || P.v < ms(12)) B.react = true;
    const r = relPos(B.p);
    if (r.dx < 0.5 || EX.t - B.t0 > 8) {
      B.done = true;
      if (!B.react) exFault('ball', 2, 'GA', 'Fehlende Bremsbereitschaft: auf den Ball auf der Fahrbahn nicht reagiert (es kann ein Kind folgen)', 'Did not slow down for the ball on the road (a child may follow it)', 20);
      else exPraise('ballok', 'Beim Ball auf der Fahrbahn sofort gebremst – ein Kind lief hinterher', 'Braked at once for the ball – a child ran after it', 20);
    }
  }
  // Tür eines geparkten Autos geht auf: Seitenabstand halten oder anhalten
  const D = EX.doorEv;
  if (D) {
    const c = D.c, open = EX.t - D.t0 < D.hold;
    c.door = open ? Math.min(1, (c.door || 0) + dt / 0.9) : Math.max(0, (c.door || 0) - dt / 0.7);
    const q = doorTip(c), r = relPos(q);
    if (!D.done && c.door > 0.3) {
      if (D.prevDx != null && D.prevDx > 0 && r.dx <= 0 && Math.abs(r.dy) < 4) {
        D.done = true; const gap = Math.abs(r.dy) - P.wid / 2;
        if (gap < 0.05) exCrash('door', 'Gegen eine geöffnete Fahrzeugtür gefahren', 'Hit an opening car door');
        else if (gap < 0.8) exFault('door', 2, 'VB', 'Zu geringer Seitenabstand an einer sich öffnenden Fahrzeugtür (Gefährdung)', 'Passed an opening car door far too closely', 10);
        else exPraise('doorok', 'Auf die sich öffnende Fahrzeugtür richtig reagiert (Abstand gehalten bzw. gewartet)', 'Reacted correctly to the opening car door', 30);
      }
      D.prevDx = r.dx;
    }
    if (!open && c.door <= 0) { if (!D.done) exPraise('doorok', 'Auf die sich öffnende Fahrzeugtür richtig reagiert (gewartet)', 'Waited correctly for the opening car door', 30); EX.doorEv = null; }
  }
  // Radfahrer vor Ihnen in der Fahrradstraße: Abstand halten, nur mit 1,5 m überholen
  for (const w of TR.veh) if (w.type === 'bike' && w.carLane && Math.cos(w.h - P.h) > 0.7) {
    const r = relPos(w), gap = r.dx - (w.len + P.len) / 2;
    if (tm('bikeF', gap > -0.5 && gap < Math.max(3, P.v * 0.9) && Math.abs(r.dy) < 1.4 && P.v > 2.5 && P.v > w.v - 0.5, dt) > 1.5) exFault('bikefollow', 1, 'FP', 'Zu dichtes Auffahren auf einen Radfahrer', 'Following a cyclist too closely', 12);
  }
  if (e && e.bikeStreet && !P.jx) EX.seen.bikeStreet = true;   // speeding there is judged once, by speedCheck (limit 30)
  // Witterung und Dämmerung: Licht und Scheibenwischer
  const env = SIM.env ? SIM.env : null, wx = env ? { dark: !!env.dark || !!env.fog, rain: env.rain != null ? !!env.rain : !!env.wet } : EX.wx || {};
  if (EX.started && (wx.dark || wx.rain) && !P.lights) { if (tm('lightsOff', true, dt) > 12) exFault('lights', 1, 'KO', 'Abblendlicht bei ' + (wx.dark ? 'Dämmerung' : 'Regen') + ' nicht eingeschaltet', 'Dipped headlights not switched on in ' + (wx.dark ? 'twilight' : 'the rain'), 90); } else tm('lightsOff', false, dt);
  if (EX.started && wx.rain && !P.wiper) { if (tm('wiperOff', true, dt) > 15) exFault('wiper', 1, 'FB', 'Scheibenwischer bei Regen nicht eingeschaltet', 'Wipers not switched on in the rain', 90); } else tm('wiperOff', false, dt);
  // Schaltgetriebe: Abwürgen, Drehzahl
  if (P.manual) {
    if (P.stallN > EX.stallSeen) { EX.stallSeen = P.stallN; exFault('stall', 1, 'FB', 'Motor abgewürgt', 'Stalled the engine', 15); }
    if (tm('hirev', P.rpm > 4300 && P.clEng > 0.9, dt) > 5) exFault('hirev', 1, 'FB', 'Nicht rechtzeitig hochgeschaltet (hohe Drehzahl, nicht umweltbewusst)', 'Did not change up in time (high revs)', 30);
    if (tm('lorev', P.rpm < 1050 && P.mg >= 2 && P.clEng > 0.95 && P.v > 1 && P.throttle > 0.25, dt) > 2.5) exFault('lorev', 1, 'FB', 'Untertouriges Fahren: Gang zu hoch gewählt', 'Lugging the engine: gear too high', 30);
    if (tm('coast', P.clutch > 0.7 && P.v > 7, dt) > 7) exFault('coast', 1, 'FB', 'Längeres Rollen mit getretener Kupplung', 'Coasting for a long time with the clutch down', 30);
  }
}
export function scenarioEvents() {
  const P = EX.P, e = P.e; if (!e || P.jx || EX.task || EX.inBay || !EX.started) return;
  // Ambulance from behind on a country road (exam: on the way back from the Autobahn)
  if (!EX.sirDone && !TR.siren && e.kind === 'land' && P.v > 14 && P.apDist > 320 && !e.rail && (EX.mode === 'exam' ? e.id === MAP.role.siren && P.dir === MAP.role.sirenDir : EX.t > EX.sirT)) {
    if (spawnSiren(P)) EX.sirDone = true;
  }
  // A parked car pulls out ahead in a residential street
  if (!EX.pullEv && EX.t > EX.puT && e.sw && !e.bike && !e.narrow && !e.bikeStreet && P.v > 4.5 && P.apDist > 65 && (!EX.lastExit || EX.t - EX.lastExit.t > 4)) {
    const v = spawnPullOut(P); if (v) { EX.pullEv = { v, t0: EX.t }; EX.seen.pullout = true; }
  }
  // A pedestrian walks up to the zebra crossing just round the corner the route turns into
  { const s0 = EX.plan[0], ze = s0 && !s0.ab && P.apNode && s0.node === P.apNode.id ? MAP.edges[s0.out] : null;
    if (ze && ze.zebraNear && EX.zebraTurnE !== ze && P.apDist < 45 && P.apDist > 15 && !TR.peds.some((p) => p.zebra)) { EX.zebraTurnE = ze; if (EX.mode === 'exam' || RNG() < 0.7) { spawnZebraPed(ze); EX.seen.zebraTurn = true; } } }
  // A driver opens the door of a car parked on the right just ahead
  if (!EX.doorEv && EX.t > (EX.doorT || 1e9) && e.sw && !e.narrow && !e.bikeStreet && !e.oneway && P.v > 4 && P.apDist > 45 && (!EX.pullEv || EX.pullEv.done) && (!EX.lastExit || EX.t - EX.lastExit.t > 4)) {
    const ch = Math.cos(P.h), sh = Math.sin(P.h); let best = null;
    for (const c of TR.parked) if (c.type === 'car' && !c.bay && !c.van && Math.cos(c.h - P.h) > 0.95) {
      const dx = (c.x - P.x) * ch + (c.z - P.z) * sh, dy = -(c.x - P.x) * sh + (c.z - P.z) * ch;
      if (dx > 24 && dx < 36 && dy > 1.8 && dy < 4.5 && (!best || dx < best.dx)) best = { c, dx };
    }
    if (best) { EX.doorEv = { c: best.c, t0: EX.t, hold: rand(5, 7) }; EX.seen.door = true; EX.doorT = EX.t + rand(150, 260); }
  }
  // Cyclist on the carriageway in the cycle street
  if (e.bikeStreet && EX.bsEdge !== e) { EX.bsEdge = e; if (!TR.veh.some((w) => w.carLane && hyp(w.x - P.x, w.z - P.z) < 80) && laneS(e, P.dir, P.es) < 40) spawnRoadBike(P, 32); }
  if (!e.bikeStreet) EX.bsEdge = null;
  // Triggered by the player's own approach, with a dice roll, so every drive differs:
  const n = P.apNode, st = EX.plan[0];
  if (n && EX.trigNode !== n && P.apDist > 34 && P.apDist < 48 && P.v > 4) {
    EX.trigNode = n; const arm = n.armOf[e.id];
    // a right-of-way situation with several road users (sim/situations.js); otherwise one of the single ones below
    const path = st && st.node === n.id ? connFor(n, e, st.out) : guessConn(n, e, P.ind), mode = SIM.mode === 'demo' ? 'train' : SIM.mode || EX.mode;
    EX.sitBook.t = EX.t;
    const sit = maybeStage(EX.sitBook, mode, n, arm, path, P.apDist / Math.max(P.v * 0.9, 3.5));
    if (sit) { EX.sit = sit; EX.seen['sit_' + sit.id] = true; return; }
    // a car from the right reaches a rechts-vor-links junction just as the player does
    if (n.type === 'rvl' && RNG() < 0.55) for (const o of n.arms) if (o !== arm && o.canIn && o.d.x * arm.d.z - o.d.z * arm.d.x > 0.5 && !o.e.noAI) {
      const ln = o.e.lane[o.inIdx], eta = P.apDist / Math.max(P.v * 0.7, 4), s = ln.len - (eta * 6.5 + rand(2, 9));
      if (s > 6 && laneClear(o.e, o.inIdx, s, 'car', 16) && !TR.veh.some((w) => w.apNode === n && w.apDist < 45)) { const v = mkVeh('car'); v.aggr = false; placeOnLane(v, o.e, o.inIdx, s); v.v = 6.5; TR.veh.push(v); EX.seen.rvlcar = true; }
      break;
    }
    // a cyclist comes up on the cycle lane on the inside just before a right turn (blind spot)
    const c = st && st.node === n.id ? connFor(n, e, st.out) : null;
    if (e.bike && c && c.turn === 'right' && n.type !== 'roundabout' && RNG() < 0.6) {
      const s = laneS(e, P.dir, P.es) - rand(6, 14);
      if (s > 4 && laneClear(e, P.dir, s, 'bike', 12)) { const v = mkVeh('bike'); v.vb = rand(5.2, 6.2); placeOnLane(v, e, P.dir, s); v.v = v.vb; TR.veh.push(v); EX.seen.bikeRight = true; }
    }
  }
  if (!n) EX.trigNode = null;
}
export function exFinish() { if (EX.phase !== 'drive') return; EX.phase = 'done'; busEmit('examEnd'); if (EX.onFinish) EX.onFinish(); }
export function randomEvents() {
  const P = EX.P, e = P.e; if (!e || P.jx || EX.task) return;
  if (e.zone && EX.childN < 2 && EX.t > EX.childT && P.v > 4.5 && P.apDist > 48 && !EX.inBay && (P.dir === 0 ? P.es - e.trimA : e.len - e.trimB - P.es) > 20 && !TR.peds.some((p) => p.child)) {
    if (EX.childN === 0 && (e.school || RNG() < 0.5)) { const b = spawnBall(P); EX.ballEv = { p: b, t0: EX.t, v0: P.v }; EX.seen.ball = true; } else spawnChild(P);
    EX.childN++; EX.childT = EX.t + rand(100, 170);
  }
  const L = EX.lead;
  if (EX.t > EX.sbT && L && !L.ab && !L.conn && L.type === 'car' && L.v > 6 && EX.leadGap > 8 && EX.leadGap < 45 && L.poly.len - L.s > 45) { L.sb = 1.8; EX.sbT = EX.t + rand(70, 130); }
}
// Practice drives: the examiner says once per junction when the car is in the wrong lane for the way ahead, while
// there is still room to change lanes (the solid line starts 20 m before the stop line)
export function laneAdvice() {
  const P = EX.P, n = P.apNode, e = P.e, st = EX.plan[0];
  if (!SIM.help || !n || !e || P.jx || !st || st.node !== n.id || EX.laneSaid === n.id + e.id) return;
  const tl = e.tl[P.dir], c = tl && connFor(n, e, st.out); if (!c || P.apDist > tl.len + tl.taper || P.apDist < Math.min(20, tl.len) + 3) return;
  const needL = c.turn === 'left'; if (needL === !!P.inTL) return;
  EX.laneSaid = n.id + e.id;
  if (needL) exSay('Bitte ordnen Sie sich links ein: Links abbiegen nur aus dem Linksabbiegestreifen.', 'Please move into the left-turn lane: you may turn left only from that lane.', '↰');
  else exSay('Sie sind im Linksabbiegestreifen. Für Ihren Weg bitte zurück in die rechte Spur.', 'You are in the left-turn lane. For your way, please move back to the right lane.', '›');
}
export function mapEdgeCheck() {
  const P = EX.P, e = P.e; if (!e || P.jx || e.oneway) return;
  const n = endNode(e, P.dir);
  if ((n.type === 'portal' && (P.dir === 0 ? e.len - P.es : P.es) < 32) || (n.type === 'deadend' && (P.dir === 0 ? e.len - P.es : P.es) < 9)) {
    const ln = e.lane[1 - P.dir], q = ln.at(ln.project(P.x, P.z).s + 6);
    EX.teleport = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, clear: 35 }; EX.calmT = EX.t;
    if (n.type === 'deadend') exSay('Das ist eine Sackgasse. Ich habe das Fahrzeug für Sie gewendet.', 'This is a dead end. I have turned the car around for you.', ''); else exSay('Hier endet die Karte. Ich habe das Fahrzeug für Sie gewendet.', 'The map ends here. I have turned the car around for you.', '');
    if (EX.plan[0] && EX.plan[0].uturn) EX.plan.shift(); else reroute(e, 1 - P.dir);
  }
}

export function exStep(dt) {
  const P = EX.P; EX.dtNow = dt; if (EX.phase !== 'drive') { P.navEv.length = 0; TR.events.length = 0; return; }
  EX.t += dt; EX.dist += P.v * dt;
  if (P.ind !== EX.lastInd) {
    // An indicator that self-cancels as the wheel straightens and is switched straight back on keeps its start time
    const blip = P.ind && P.ind === EX.prevSide && EX.t - EX.indLast[P.ind < 0 ? 0 : 1] < 0.7;
    if (EX.lastInd) { EX.prevSide = EX.lastInd; EX.prevSince = EX.indSince; }
    EX.lastInd = P.ind; EX.indSince = blip ? EX.prevSince : EX.t;
    if (P.ind) (EX.indOnAt || (EX.indOnAt = [null, null]))[P.ind < 0 ? 0 : 1] = EX.indSince;
  }
  if (P.ind) EX.indLast[P.ind < 0 ? 0 : 1] = EX.t;
  // while turning round or reversing at a junction the moves through it are judged by the task, not as turns
  for (const ev of P.navEv) { if (ev.type === 'enter') { if (EX.task && EX.task.corner) ev.jx.skip = true; else onEnter(ev); } else onExit(ev); }
  P.navEv.length = 0;
  { // first steering input towards each side near the junction ahead (start of the turn, for the shoulder-check timing)
    const nd = P.jx ? P.jx.node : P.apNode && P.apDist < 8 ? P.apNode : null;
    if (!nd) EX.steer = null; else { if (!EX.steer || EX.steer.node !== nd) EX.steer = { node: nd, L: null, R: null }; if (P.wheel < -1.5 && EX.steer.L == null) EX.steer.L = EX.t; if (P.wheel > 1.5 && EX.steer.R == null) EX.steer.R = EX.t; }
  }
  if (P.jx) { const jx = P.jx; if (jx.turnT == null && Math.abs(wrapPi(P.h - jx.h0)) > 0.35) jx.turnT = EX.t; }
  else if (P.apNode) {
    const n = P.apNode;
    // Stop sign: the car must stand still AT the stop line (front bumper not beyond it); creeping to the line of sight comes after
    if (n.stop.includes(P.e.id) && P.v < 0.25 && EX.stopFlag !== n) {
      if (P.apDist < 4 && P.apDist > -0.5) EX.stopFlag = n;
      else if (P.apDist <= -0.5 && P.apDist > -3) { EX.stopFlag = n; exFault('stopline', 2, 'FP', 'Haltlinie am Stoppschild überfahren: erst hinter der Haltlinie angehalten', 'Overran the stop line at the stop sign: stopped only beyond the line', 8); }
    }
    const myTurn = P.inTL ? 'left' : 'straight'; EX.tlAt = { node: n, v: P.inTL };
    if (n.gp === P.e.id && P.v < 0.25 && P.apDist < 4 && P.apDist > -1.2) EX.gpStop = n; else if (EX.gpStop && EX.gpStop !== n) EX.gpStop = null;
    const dt = EX.dtNow;
    // Green arrow for the left-turn lane: set off promptly
    // waiting for pedestrians crossing the street ahead is never dawdling
    const pedsCrossing = TR.peds.some((p) => p.turnCross && (p.state === 'kerb' || p.state === 'cross') && hyp(p.x - P.x, p.z - P.z) < 40);
    if (n.arrows && P.inTL && sigState(n, P.e.id, TR.time, 'left') === 'g' && EX.leadGap > 12 && !pedsCrossing) { if (tm('dawdle', P.apDist < 9 && P.v < 0.6, dt) > 3.5) exFault('dawdle', 1, 'GA', 'Bei grünem Pfeil nicht zügig angefahren (Zögern behindert den nachfolgenden Verkehr)', 'Green arrow: did not set off promptly', 20); } else tm('dawdle', false, dt);
    if (n.type === 'light' && P.v < 0.25 && P.apDist <= -1.3 && P.apDist > -3 && /^r/.test(sigState(n, P.e.id, TR.time, myTurn))) exFault('stopline', 1, 'FP', 'Haltlinie an der Ampel überfahren', 'Stopped beyond the stop line at the lights', 20);
    if (n.type === 'light' && sigState(n, P.e.id, TR.time, myTurn) === 'y') { if (!EX.yellow || EX.yellow.node !== n) EX.yellow = { node: n, could: P.apDist > P.v + P.v * P.v / 8 }; } else EX.yellow = null;
  }
  const abz = abCheck(dt);
  // Indicator left on after a turn or lane change (counted in metres driven with no junction close ahead)
  if (P.ind && P.ind === EX.indDistSide) EX.indDist += P.v * dt; else { EX.indDist = 0; EX.indDistSide = P.ind; }
  if (P.jx || (P.e && P.e.narrow && abz == null) || EX.task || !EX.started || EX.t - EX.ab.lcT < 1) EX.indDist = 0;
  if (P.ind && P.v > 3 && EX.indDist > (abz != null ? 450 : 170) && !(P.apNode && P.apDist < 70)) { EX.indDist = 0; exFault('indon', 1, 'KO', 'Fahrtrichtungsanzeiger nicht zurückgestellt (Blinker nach dem Abbiegen oder Fahrstreifenwechsel weiter an)', 'Indicator left on after the turn or lane change', 30); }
  if (abz == null) roadChecks(dt); else { EX.wasBay = EX.inBay = false; }
  if (abz == null) specialChecks(dt);
  followCheck(dt); speedCheck(dt, abz); rowCheck(); forcedBrakes(); pedChecks(); collisionCheck();
  scenarioStep(dt); routeStep(dt); laneAdvice(); taskStep(dt); randomEvents(); if (abz == null) { scenarioEvents(); mapEdgeCheck(); }
  TR.events.length = 0;
}

export function exSummary() {
  const c = [0, 0, 0, 0]; for (const f of EX.faults) c[f.sev]++;
  let verdict = 'fail';
  if (c[3] === 0 && c[2] === 0 && c[1] <= 6) verdict = 'pass'; else if (c[3] === 0 && c[2] === 1 && c[1] <= 3) verdict = 'border';
  const cats = {}; for (const f of EX.faults) if (f.sev > 0) cats[f.cat] = (cats[f.cat] || 0) + 1;
  return { good: c[0], light: c[1], severe: c[2], fatal: c[3], verdict, cats, time: EX.t, dist: EX.dist };
}
