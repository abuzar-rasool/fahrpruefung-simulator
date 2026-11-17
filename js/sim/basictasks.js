// Grundfahraufgaben at a junction (FeV Anlage 7, class B):
//   'turn'  Umkehren: turning round. The driver chooses how. Best: drive past the side street on the right, stop, reverse
//           right into it, then turn left out of it and drive back. Allowed but not as good: drive forwards into a side
//           street and reverse out on to the road, or turn on the road itself where it is free and wide enough.
//   'rev'   Rückwärtsfahren nach rechts unter Ausnutzung einer Einmündung: drive past the side street on the right, stop,
//           reverse round the corner into it, close to the kerb, at walking pace. Ends the drive.
// The site (core/map.js cornerSites) is a quiet junction n: approach on A, B straight on, side street S on the right.
import { Poly, hyp, ms, wrapPi } from '../core/util.js';
import { MAP } from '../core/map.js';
import { TR } from './traffic.js';
import { EX, exFault, exFinish, exPraise, exSay, reroute, tm, vulnerableNear } from './examiner.js';

const DEG = 180 / Math.PI;

// Everything about a site the examiner, the demonstration drive and the test bot need: the streets, their lane
// indices (towards or away from the junction), and the reversing path from the stop point on B round the corner into S.
export function siteInfo(q) {
  const n = MAP.nodes[q.node], A = MAP.edges[q.A], B = MAP.edges[q.B], S = MAP.edges[q.S];
  const iB = B.na === n ? 0 : 1, iS = S.nb === n ? 0 : 1;
  const conn = (from, to) => (n.connMap[from.id] || []).find((c) => !c.bike && c.out === to) || null;
  const inS = S.lane[iS], outB = B.lane[iB], back = conn(S, B);
  // forwards this is the path S -> B; the car drives it backwards. stopS: the car's centre on B's lane when it stops;
  // endS: the centre in S's lane when it is far enough in (front about 4.5 m beyond the junction mouth)
  const stopS = 7.5, endS = inS.len - 6.6, lead = Math.min(16, inS.len - 1);
  const pts = [];
  for (let s = inS.len - lead; s < inS.len; s += 1) pts.push(inS.at(s));
  for (let s = 0; s <= back.poly.len; s += 0.5) pts.push(back.poly.at(s));
  for (let s = 0; s <= stopS + 4; s += 1) pts.push(outB.at(s));
  const fwd = new Poly(pts), rev = new Poly(pts.slice().reverse());
  const sEnd = rev.project(inS.at(endS).x, inS.at(endS).z).s;
  const D = n.arms.map((a) => a.e).filter((e) => e !== A && e !== B && e !== S);
  return { n, A, B, S, D, ai: q.ai, iB, iS, rev, fwd, sEnd, stopS, endS, approach: conn(A, B), outA: conn(S, A) };
}

// Is edge e one of the streets at the site's junction?
const atSite = (I, e) => !!e && (e.na === I.n || e.nb === I.n);
// Lane index on e that leads towards (or away from) the junction
const toward = (I, e) => (e.nb === I.n ? 0 : 1);

// Roads closed to new AI traffic while the task runs (other traffic must not turn into the side street the car reverses
// into); restored at the end and whenever a new drive starts (exInit).
const held = [];
export function releaseRoads() { for (const e of held) e.noAI = false; held.length = 0; TR.hold = null; }

export function startCornerTask(type, q) {
  releaseRoads();
  const I = siteInfo(q);
  if (!I.S.noAI) { I.S.noAI = true; held.push(I.S); }
  // nobody comes out of the side street the car will reverse into (those far from the car simply are not there)
  TR.veh = TR.veh.filter((w) => w.isGhost || !(w.e === I.S && !w.conn && hyp(w.x - EX.P.x, w.z - EX.P.z) > 50));
  // the few still in it leave it to the left, away from where the car will stop; they never have to wait for it
  for (const w of TR.veh) if (w.e === I.S && !w.conn && w.idx === I.iS && w.type !== 'bike' && I.outA) w.next = I.outA;
  TR.hold = { node: I.n, on: false, free: I.S };
  EX.task = { type, corner: true, site: q, I, t: EX.t, moves: 0, lastDir: 0, revT: null, stillT: 0, passed: false, revIn: null, fwdIn: null, wide: false, lookOk: true };
  EX.seen[type] = true;
  if (type === 'turn') exSay('Nächste Aufgabe: Umkehren. Bitte drehen Sie an der nächsten Einmündung um und fahren Sie zurück. Wie Sie wenden, entscheiden Sie selbst.', 'Next task: turning round. Please turn round at the next side street and drive back. You choose how.', '↶');
  else exSay('Nächste Aufgabe: Rückwärtsfahren um die Ecke. Fahren Sie an der nächsten Einmündung rechts vorbei, halten Sie an und fahren Sie dann rückwärts rechts in die Seitenstraße.', 'Next task: reversing round a corner. Drive past the next side street on the right, stop, then reverse round the corner into it.', '↶');
}

// Called every frame from the examiner's taskStep while a junction task runs
export function cornerStep(dt, T) {
  const P = EX.P, I = T.I, dirNow = P.sv > 0.12 ? 1 : P.sv < -0.12 ? -1 : 0, e = P.jx ? null : P.e;
  const near = P.jx ? P.jx.node === I.n : atSite(I, P.e);
  if (P.jx && P.jx.node === I.n) T.passed = true;
  // Other traffic waits at the junction while the car reverses there (and while it is in the junction before that);
  // once it drives forwards again after reversing, the normal right-of-way rules apply to everyone
  if (dirNow === 1 && T.revT != null) T.revDone = true;
  TR.hold.on = T.passed && hyp(P.x - I.n.x, P.z - I.n.z) < 30 && (P.gear === 'R' || P.mg === -1 || dirNow === -1 || (!!P.jx && !T.revDone));
  if (!near || EX.t - T.t > 240) return giveUp(T, near ? 'time' : 'left');
  // Every start of a reverse move: look all round first (shoulder checks), at most walking pace
  if (dirNow === -1 && T.lastDir !== -1) {
    if (T.revT == null) T.revT = EX.t;
    if (EX.t - Math.max(EX.look.shL, EX.look.shR) > 6 && T.lookOk) { T.lookOk = false; exFault('revLook', vulnerableNear() ? 2 : 1, 'VB', 'Unzureichende Verkehrsbeobachtung vor dem Rückwärtsfahren (Rundumblick, Schulterblick)', 'No look round (shoulder check) before reversing', 30); }
  }
  if (dirNow && dirNow !== T.lastDir) { T.moves++; T.lastDir = dirNow; }
  if (tm('revFast', P.sv < -ms(8.5), dt) > 0.5) exFault('revFast', 1, 'GA', 'Zu schnelles Rückwärtsfahren (Schrittgeschwindigkeit)', 'Reversed too fast (walking pace only)', 10);
  // Which side street was used, and how: reversing in (car facing the junction) or driving in forwards
  if (e && e !== I.A && e !== I.B) {
    const facing = P.dir === toward(I, e);
    if (dirNow === -1 && facing && !T.revIn) T.revIn = e;
    if (dirNow === 1 && !facing && !T.fwdIn && !T.revIn) T.fwdIn = e;
    if (e === I.S && T.revIn === I.S && P.lat - P.wid / 2 < -0.3) T.wide = true;
  }
  T.stillT = P.v < 0.05 ? T.stillT + dt : 0;
  if (T.type === 'turn') turnCheck(T, e); else revCheck(T, e);
}

// Umkehren is done once the car drives back along A, away from the junction
function turnCheck(T, e) {
  const P = EX.P, I = T.I;
  if (e !== I.A || P.dir === I.ai || P.sv < 1.5) return;
  const corr = Math.max(0, T.moves - 1);
  if (T.revIn === I.S) exPraise('umkehrok', 'Umkehren vorbildlich: rückwärts rechts in die Einmündung, dann links heraus', 'Turned round the best way: reversed right into the side street, then turned left out of it', 1);
  else if (T.revIn) exFault('turnHint', 0, 'FB', 'Hinweis Umkehren: rückwärts in die linke Straße ist erlaubt, kreuzt aber rückwärts die Gegenfahrbahn – besser rechts rückwärts in eine Einmündung', 'Note on turning round: reversing into a street on the left is allowed, but you cross the oncoming lane backwards – better reverse into a side street on the right', 1);
  else if (T.fwdIn) exFault('turnHint', 0, 'FB', 'Hinweis Umkehren: vorwärts in die Seitenstraße und rückwärts heraus ist erlaubt, aber nicht ideal – Sie fahren rückwärts in den fließenden Verkehr. Besser: rückwärts rechts hinein, vorwärts heraus', 'Note on turning round: forwards into the side street and reversing out is allowed but not ideal – you reverse into moving traffic. Better: reverse in on the right, drive out forwards', 1);
  else exFault('turnHint', 0, 'FB', 'Hinweis Umkehren: auf der Fahrbahn gewendet – nur erlaubt, wo die Straße frei und breit genug ist. Besser: eine Einmündung rechts nutzen', 'Note on turning round: turned on the road itself – only allowed where the road is clear and wide enough. Better: use a side street on the right', 1);
  if (corr > 4) exFault('turnMoves', 1, 'FB', 'Umkehren mit zu vielen Rangierzügen (' + (corr + 1) + ')', 'Turned round in too many moves (' + (corr + 1) + ')', 1);
  const st = EX.plan[0]; if (st && st.back && st.node === I.n.id) EX.plan.shift();
  EX.task = null; releaseRoads(); EX.calmT = EX.t;
  exSay('Danke. Bitte fahren Sie weiter.', 'Thank you. Please drive on.', '');
}

// Rückwärts um die Ecke: judged once the car has reversed into S and stands still
function revCheck(T, e) {
  const P = EX.P, I = T.I;
  const inS = T.revIn === I.S && e === I.S && P.dir === I.iS;
  if (!((inS && T.stillT > 1.5 && (P.hand || P.gear === 'N' || P.apDist > 2)) || (T.revIn || T.fwdIn ? T.stillT > 7 : false))) return;
  const bad = [], badE = [], minor = [], minorE = [], corr = Math.max(0, T.moves - 2);   // drive past and stop, reverse: 2 moves
  if (!T.revIn && T.fwdIn) { bad.push('vorwärts statt rückwärts in die Seitenstraße'); badE.push('drove into the side street forwards instead of reversing'); }
  else if (T.revIn !== I.S) { bad.push('nicht in die Seitenstraße rechts zurückgesetzt'); badE.push('did not reverse into the side street on the right'); }
  if (inS) {
    const gap = I.S.hw - P.lat - P.wid / 2, cm = Math.round(Math.max(0, gap) * 100), dh = Math.abs(wrapPi(P.h - Math.atan2(I.S.lane[I.iS].at(I.endS).dz, I.S.lane[I.iS].at(I.endS).dx))) * DEG;
    if (P.apDist < -1) { bad.push('steht noch im Einmündungsbereich'); badE.push('still standing in the junction'); }
    else if (P.apDist < 1) { minor.push('nicht weit genug in die Seitenstraße zurückgesetzt'); minorE.push('did not reverse far enough into the side street'); }
    if (gap > 1.5) { bad.push('zu weit vom rechten Fahrbahnrand (' + cm + ' cm)'); badE.push('too far from the right-hand kerb (' + cm + ' cm)'); }
    else if (gap > 0.8) { minor.push('Abstand zum rechten Fahrbahnrand zu groß (' + cm + ' cm)'); minorE.push('too far from the right-hand kerb (' + cm + ' cm)'); }
    if (dh > 20) { bad.push('deutlich schräg (' + dh.toFixed(0) + '°)'); badE.push('clearly at an angle (' + dh.toFixed(0) + '°)'); }
    else if (dh > 10) { minor.push('nicht parallel zum Fahrbahnrand (' + dh.toFixed(0) + '°)'); minorE.push('not parallel to the kerb (' + dh.toFixed(0) + '°)'); }
  }
  if (T.wide) { minor.push('beim Zurücksetzen zu weit ausgeholt (Gegenfahrbahn)'); minorE.push('swung out too wide (into the other lane)'); }
  if (corr > 2) { bad.push(corr + ' Korrekturzüge (höchstens 2)'); badE.push(corr + ' corrections (2 at most)'); }
  if (bad.length) exFault('revBad', 2, 'FB', 'Grundfahraufgabe „Rückwärtsfahren nach rechts um eine Ecke“ nicht erfüllt: ' + bad.concat(minor).join(', '), 'Reversing round a corner not passed: ' + badE.concat(minorE).join(', '), 1);
  else if (minor.length) exFault('revMinor', 1, 'FB', 'Rückwärtsfahren um die Ecke mit Mängeln: ' + minor.join(', '), 'Reversing round a corner with flaws: ' + minorE.join(', '), 1);
  else exPraise('revok', 'Rückwärts um die Ecke: dicht am Fahrbahnrand, parallel, ' + corr + ' Korrekturzug' + (corr === 1 ? '' : 'e'), 'Reversed round the corner: close to the kerb, parallel, ' + corr + ' correction' + (corr === 1 ? '' : 's'), 1);
  if (!P.hand) exFault('parkHand', 1, 'FB', 'Fahrzeug nach dem Abstellen nicht gegen Wegrollen gesichert (Handbremse)', 'Did not secure the car with the handbrake after stopping', 1);
  EX.task = null; releaseRoads(); exSay('Danke. Damit ist die Prüfungsfahrt beendet.', 'Thank you. That is the end of the test.', ''); exFinish();
}

// The car drove away from the junction (or took far too long): the task was not done
function giveUp(T, why) {
  const turn = T.type === 'turn', de = turn ? 'Umkehren' : 'Rückwärtsfahren nach rechts um eine Ecke', en = turn ? 'Turning round' : 'Reversing round a corner';
  exFault(turn ? 'turnBad' : 'revBad', 2, 'FB', 'Grundfahraufgabe „' + de + '“ nicht durchgeführt' + (why === 'time' ? ' (abgebrochen)' : ''), en + ' not done' + (why === 'time' ? ' (stopped)' : ''), 1);
  EX.task = null; releaseRoads();
  if (!turn) { exSay('Die Aufgabe wurde nicht ausgeführt. Damit ist die Prüfungsfahrt beendet.', 'The task was not done. That is the end of the test.', ''); exFinish(); return; }
  const P = EX.P; if (EX.plan[0] && EX.plan[0].back) EX.plan.shift();
  if (P.e) reroute(P.e, P.dir);
  exSay('Die Aufgabe lassen wir. Ich sage Ihnen den Weg an.', 'We will leave that task. I will tell you the way.', '›');
}

// Steering for reversing along a path (pure pursuit about the rear axle, which leads when reversing): the front-wheel
// angle that brings the rear axle on to `path` about `look` m further along it. Used by the demo drive and the test bot.
export function reverseSteer(path, x, z, h, L, cRear, look = 2.6) {
  const rx = x - Math.cos(h) * cRear, rz = z - Math.sin(h) * cRear, pr = path.project(rx, rz), q = path.at(pr.s + look);
  const a = wrapPi(Math.atan2(q.z - rz, q.x - rx) - (h + Math.PI));
  return { d: -Math.atan(2 * L * Math.sin(a) / Math.max(1, hyp(q.x - rx, q.z - rz))), s: pr.s, done: pr.s >= path.len - 0.05 };
}
