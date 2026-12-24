import { TRAM, streetAlong } from '../core/tramways.js';
import { MAP } from '../core/map.js';
import { hyp, ms } from '../core/util.js';
import { EX, exFault } from './examiner.js';
import { brakesHardFor } from './right-of-way.js';
import { TR } from './traffic.js';
import { TRAMS, besideTram, canStop, partOf, servesInStreet, tramTaking, wayOf } from './trams.js';
import { passengersBusy } from './tram-passengers.js';

const ROW = { fair: 3, forgets: 4, hard: 2.2 };
const STOP = { fair: 3, fault: ms(10), serious: ms(20) };
const LEFT = { room: 2.6, ahead: 32, behind: 10, side: 6 };
const BLOCK = { near: 90, seconds: 3, mouth: 10 };

const ROW_TEXT = {
  turn: ['beim Abbiegen über die Gleise (§ 9 Abs. 3 StVO)', 'when turning across the tracks (§ 9 (3) StVO)'],
  prio: ['auf der Vorfahrtstraße (§ 8 Abs. 1 StVO)', 'on the priority road (§ 8 (1) StVO)'],
  cross: ['am Andreaskreuz (§ 19 Abs. 1 StVO)', "at the St Andrew's cross (§ 19 (1) StVO)"],
};
const bookOf = () => (EX.trams ??= { met: new Map(), passed: new Map(), blockT: 0 });

function meetings(P) {
  const found = [];
  for (const t of TRAMS.list) {
    if (hyp(t.mods[0].x - P.x, t.mods[0].z - P.z) > 160) continue;
    for (const z of t.zones)
      for (const m of z.zone.meets) {
        const room = wayOf(P, m);
        if (room != null && room < 80) found.push({ t, z, m, room, past: room + (m.p1 - m.p0) + P.len });
      }
  }
  return found;
}

function tookTheTrack(q, P, book) {
  const { t, z, m, room, past } = q;
  if (!m.rule || !z.claimed) return;
  if (!book.met.has(z)) book.met.set(z, { warned: canStop(P, room, ROW.fair), in: null, out: null, t, m });
  const seen = book.met.get(z);
  if (room <= 0 && past > 0 && seen.in == null) {
    const eta = tramTaking(t, z, m);
    if (eta > 0) Object.assign(seen, { in: EX.t, eta, m });
  }
}
function streetOfTram(t) {
  const { line, s } = partOf(t);
  const name = streetAlong(MAP, line, s)?.e.street;
  return name ? ` (${name})` : '';
}
function judgeTheTrack(book) {
  for (const [z, seen] of book.met) {
    const { t, m } = seen;
    if (!TRAMS.list.includes(t) || t.zones[0]?.u0 > z.u1) {
      book.met.delete(z);
      continue;
    }
    if (seen.in == null || !seen.warned || seen.judged || EX.t - seen.in > ROW.forgets) continue;
    if (!brakesHardFor(t, EX.P)) continue;
    const danger = t.acc < -ROW.hard;
    const [de, en] = ROW_TEXT[m.rule];
    const street = streetOfTram(t);
    exFault(
      'tramrow',
      danger ? 3 : 2,
      'VB',
      (danger
        ? `Vorrang der Straßenbahn${street} missachtet und sie gefährdet `
        : `Straßenbahn${street} zum Bremsen gezwungen `) + de,
      (danger
        ? `Ignored the right of way of a tram${street} and put it in danger `
        : `Forced a tram${street} to brake `) + en,
      8,
      { incident: `tram${t.id}` },
    );
    if (danger) seen.judged = true;
  }
}

function passingAStop(P) {
  for (const t of TRAMS.list) {
    if (!servesInStreet(t) || !passengersBusy(t)) continue;
    const q = besideTram(t, P);
    if (!q || q.toTail > 0 || q.toHead < 0) continue;
    if (t.openFor < STOP.fair || P.v <= STOP.fault) continue;
    const danger = P.v > STOP.serious;
    exFault(
      'tramstop',
      danger ? 3 : 2,
      'VB',
      'Zu schnell an der haltenden Straßenbahn vorbeigefahren, während Fahrgäste ein- oder ausstiegen (§ 20 Abs. 2 StVO)',
      'Passed a tram at its stop too fast while passengers were getting on or off (§ 20 (2) StVO)',
      15,
      { incident: `tram${t.id}` },
    );
  }
}

function roomRightOfTram(t, P) {
  const m = t.mods[0];
  const part = partOf(t);
  const street = streetAlong(MAP, part.line, part.s);
  return street && street.e === P.e && m.lv === (P.lv || 0) ? street.room : null;
}
function leftOf(t, P) {
  const tail = t.mods.at(-1);
  const head = t.mods[0];
  if (Math.cos(P.h - tail.h) < 0.8) return null;
  const c = Math.cos(tail.h);
  const s = Math.sin(tail.h);
  const left = (P.x - tail.x) * s - (P.z - tail.z) * c;
  return {
    left,
    toTail: (tail.x - P.x) * c + (tail.z - P.z) * s - (TRAM.module + P.len) / 2,
    toHead: (head.x - P.x) * c + (head.z - P.z) * s + (TRAM.module + P.len) / 2,
  };
}
const standsRightOf = (t) =>
  TR.veh.some((W) => {
    const q = W.v < 0.5 && besideTram(t, W);
    return q && q.toHead > 0 && q.toTail < 5;
  });
export function mayPassTramLeft(P) {
  return TRAMS.list.some((t) => {
    if (hyp(t.mods[0].x - P.x, t.mods[0].z - P.z) > 90) return false;
    const q = leftOf(t, P);
    if (!q || q.toTail > LEFT.ahead || q.toHead < -LEFT.behind) return false;
    const room = roomRightOfTram(t, P);
    return room != null && (room < LEFT.room || standsRightOf(t));
  });
}
function passingLeft(P, book) {
  if (!P.e || P.jx || P.e.oneway) return;
  for (const t of TRAMS.list) {
    const q = leftOf(t, P);
    if (!q) continue;
    const beside = q.left > TRAM.wid / 2 + P.wid / 2 && q.left < LEFT.side;
    if (q.toTail > 0) book.passed.set(t, { from: true });
    const state = book.passed.get(t);
    if (!state?.from || !beside || q.toTail > -TRAM.module * 2 || q.toHead < 0) continue;
    const room = roomRightOfTram(t, P);
    if (P.v < t.v + 0.5 || room == null || room < LEFT.room || standsRightOf(t)) continue;
    state.from = false;
    exFault(
      'tramleft',
      2,
      'VB',
      'Straßenbahn links überholt, obwohl rechts genug Platz war (§ 5 Abs. 7 StVO)',
      'Overtook a tram on the left although there was room on the right (§ 5 (7) StVO)',
      15,
      { incident: `tram${t.id}` },
    );
  }
}

const endsAtLine = (m) => !m.conn && m.p1 > m.path.len - BLOCK.mouth;
function standingOnTracks(P, found, book, dt) {
  const q = found.find(
    ({ t, z, m, room, past }) =>
      room < -0.3 &&
      past > 0.3 &&
      !endsAtLine(m) &&
      t.v < 0.5 &&
      (z.claimed ? t.lead : t.heldBy) === P &&
      z.u0 > t.u - 1,
  );
  const inside = found.some(({ room, past }) => room < 0 && past > 0);
  if (!inside) book.entered = null;
  else if (book.entered == null)
    book.entered = found.some(({ t, z, room, past }) => room < 0 && past > 0 && z.u0 - t.u < BLOCK.near && !t.at)
      ? 'late'
      : 'early';
  const queue = !!EX.lead && EX.leadGap < 8 && EX.lead.v < 1;
  const held = TR.peds.some((p) => p.onRoad && hyp(p.x - P.x, p.z - P.z) < 25);
  const blocks = !!q && P.v < 0.3 && book.entered === 'late' && queue && !held;
  book.blockT = blocks ? book.blockT + dt : 0;
  if (book.blockT > BLOCK.seconds)
    exFault(
      'tramblock',
      2,
      'VB',
      'Bei Stau auf die Gleise gefahren und die Straßenbahn aufgehalten (§ 11 Abs. 1 StVO)',
      'Drove onto the tracks in a queue and held up the tram (§ 11 (1) StVO)',
      30,
      { incident: `tram${q.t.id}` },
    );
}

export const tramNear = (x, z, r) => TR.trams.some((m) => hyp(m.x - x, m.z - z) < r);
export const tramBoarding = (P) =>
  TRAMS.list.some((t) => {
    const q = servesInStreet(t) && besideTram(t, P);
    return !!q && q.toHead > 0 && q.toTail < 60;
  });

export function tramCheck(dt) {
  if (!TRAMS.list.length) return;
  const { P } = EX;
  const book = bookOf();
  const found = meetings(P);
  for (const q of found) tookTheTrack(q, P, book);
  judgeTheTrack(book);
  passingAStop(P);
  passingLeft(P, book);
  standingOnTracks(P, found, book, dt);
}
