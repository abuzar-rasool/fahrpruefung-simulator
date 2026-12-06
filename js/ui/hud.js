import { TAU, clamp, escHtml, kmh } from '../core/util.js';
import { SIM } from '../core/state.js';
import { AB, MAP, RB, sigState } from '../core/map.js';
import { TR } from '../sim/traffic.js';
import { EX, connFor, describe, parkPose, trapHidesPlan } from '../sim/examiner.js';
import { AP } from '../sim/autopilot.js';
import { INPUT } from '../input/controls.js';
import { P, WHEEL_MAX } from '../sim/player.js';
import { tipFor } from './tips.js';
import { sfx, speak, speakStop } from '../audio/sound.js';
import { $, pick, tx } from './dom.js';
import { keyLabel } from './settings.js';
import { busEmit } from '../core/events.js';
import { coachShowing, coachUpdate } from './coach.js';

const TOUCH_LABEL = { hand: '(P)', clutch: 'K', gearUp: '▲', gearDn: '▼', lights: 'LICHT', wiper: 'WISCH' };

export function tipOpen(f) {
  busEmit('tipOpened', f.code);
  const tip = tipFor(f.code);
  const lab = [
    'Gut gemacht · Well done',
    'Leichter Fehler · Minor fault',
    'Schwerer Fehler · Serious fault',
    'Schwerer Fehler mit sofortiger Beendigung · Test would end here',
  ][f.sev];
  $('tipLab').textContent = pick(lab);
  $('tipLab').className = 'pill s' + f.sev;
  $('tipDe').textContent = f.de;
  $('tipEn').textContent = f.en;
  $('tipHowDe').textContent = tip ? tip[0] : '';
  $('tipHowEn').textContent = tip ? tip[1] : '';
  $('tipHow').hidden = !tip;
  SIM.state = 'tip';
  $('tip').hidden = false;
  $('chip').hidden = true;
  INPUT.held.clear();
  speakStop();
}
export function toast(f) {
  const mode = SIM.opt.fb;
  if (f.sev > 0) SIM.lastFault = f;
  if (AP.on || EX.crash) return;
  if (!SIM.help) {
    if (!SIM.opt.exFb || f.sev === 0) return;
    const now = performance.now();
    const L = (SIM.exList = (SIM.exList || []).filter((q) => now - q.t < 5000));
    L.push({ f, t: now });
    if (L.length > 3) L.shift();
    const top = Math.max(...L.map((q) => q.f.sev));
    const esc = escHtml;
    const c = $('chip');
    c.className = 's' + top;
    c.hidden = false;
    $('chipIc').textContent = '!';
    $('chipKey').hidden = true;
    const li = (t) => (L.length > 1 ? '<div class="cl">' + esc(t) + '</div>' : esc(t));
    $('chipDe').innerHTML = L.map((q) => li(q.f.de)).join('');
    $('chipEn').innerHTML = L.map((q) => li(q.f.en)).join('');
    SIM.chipSev = top;
    SIM.chipT = now;
    sfx(f.sev >= 2 ? 'fault' : 'note');
    clearTimeout(SIM.chipTimer);
    SIM.chipTimer = setTimeout(
      () => {
        c.hidden = true;
        SIM.chipSev = -1;
        SIM.exList = [];
      },
      top >= 2 ? 6500 : 5000,
    );
    return;
  }
  $('chipKey').hidden = false;
  if (mode === 'pause' && f.sev > 0 && SIM.state === 'drive') {
    sfx('fault');
    tipOpen(f);
    return;
  }
  if (mode === 'off' && f.sev < 3) return;
  if (f.sev === 0) {
    if (performance.now() - (SIM.praiseT || -1e9) < 40000) return;
    SIM.praiseT = performance.now();
  }
  if (SIM.chipSev > f.sev && performance.now() - SIM.chipT < 3500) return;
  const c = $('chip');
  c.className = 's' + f.sev;
  c.hidden = false;
  $('chipIc').textContent = f.sev ? '!' : '✓';
  $('chipDe').textContent = f.de;
  $('chipEn').textContent = f.en;
  $('chipKey').textContent = keyLabel('KeyT');
  SIM.chipSev = f.sev;
  SIM.chipT = performance.now();
  sfx(f.sev >= 2 ? 'fault' : f.sev === 1 ? 'note' : 'good');
  clearTimeout(SIM.chipTimer);
  SIM.chipTimer = setTimeout(
    () => {
      c.hidden = true;
      SIM.chipSev = -1;
    },
    f.sev >= 2 ? 6500 : 4500,
  );
}
export function showInstr(de, en, icon) {
  const el = $('instr');
  $('instrDe').textContent = de;
  $('instrEn').textContent = en;
  $('instrIc').textContent = icon || '›';
  el.classList.remove('old', 'flash', 'gone');
  void el.offsetWidth;
  el.classList.add('flash');
  SIM.instrT = performance.now();
  speak(de, en);
}
export function repeatInstruction() {
  if (!EX.said) return;
  showInstr(EX.said.de, EX.said.en, EX.said.icon);
  SIM.instrRepeatT = performance.now();
  busEmit('instructionRepeated');
}
function instructionDone() {
  const said = EX.said;
  if (SIM.instrRepeatT && performance.now() - SIM.instrRepeatT < 6000) return false;
  if (said && said.until) return !EX.plan.includes(said.until);
  return !!SIM.instrT && performance.now() - SIM.instrT > 12000;
}
const planNow = () => (trapHidesPlan() ? null : EX.plan[0]);
function laneGuide() {
  const n = P.apNode;
  const e = P.e;
  const st = planNow();
  if (!n || !e || P.jx || !st || st.node !== n.id) return null;
  const tl = e.tl[P.dir];
  if (!tl || P.apDist > tl.len + tl.taper + 70) return null;
  const c = connFor(n, e, st.out);
  if (!c) return null;
  return {
    needL: c.turn === 'left',
    inTL: !!P.inTL,
    open: P.apDist <= tl.len + tl.taper,
    late: P.apDist < Math.min(20, tl.len),
    right: (n.connMap[e.id] || []).some((q) => q.turn === 'right' && !q.bike),
  };
}
function laneHint(g) {
  if (g.needL === g.inTL) return '';
  if (g.needL)
    return g.late
      ? 'Zu spät zum Einordnen: geradeaus weiter, der Prüfer sagt einen neuen Weg an · Too late to change lanes: go straight on, the examiner will find a new way'
      : g.open
        ? 'Links abbiegen nur aus dem Linksabbiegestreifen: jetzt links einordnen · Turn left only from the left-turn lane: move over now'
        : 'Gleich links abbiegen: in den Linksabbiegestreifen wechseln – Spiegel, links blinken, Schulterblick · Turning left soon: move into the left-turn lane – mirror, indicate left, shoulder check';
  return g.late
    ? 'Zu spät: aus dem Linksabbiegestreifen geht es nur nach links – links abbiegen, der Prüfer sagt einen neuen Weg an · Too late: this lane is for turning left only – turn left, the examiner will find a new way'
    : 'Falsche Spur: Ihr Weg führt geradeaus oder rechts – zurück in die rechte Spur · Wrong lane: your way goes straight on or right – move back to the right lane';
}
function navState() {
  const st = planNow();
  const T = EX.task;
  const straight = { k: 'straight', d: null, de: 'Dem Straßenverlauf folgen', en: 'Follow the road' };
  if (EX.phase !== 'drive') return { k: 'park', d: null, de: 'Fahrt beendet', en: 'Drive finished' };
  if (EX.ab.zone != null) {
    const d = AB.decel[0] - P.x;
    return { k: 'exit', d: d > 0 ? d : 0, de: 'Ausfahrt nehmen', en: 'Take the exit' };
  }
  if (T && T.type === 'gb')
    return {
      k: 'gb',
      d: null,
      de: 'Gefahrbremsung: auf 30 km/h, bei „Jetzt!“ voll bremsen',
      en: 'Emergency stop: reach 30 km/h, brake hard on "Jetzt!"',
    };
  if (T && T.corner)
    return T.type === 'turn'
      ? { k: 'turn', d: null, de: 'Umkehren an der Einmündung', en: 'Turn round at the side street' }
      : { k: 'turn', d: null, de: 'Rückwärts rechts um die Ecke', en: 'Reverse round the corner to the right' };
  if (T && T.type === 'park' && P.e && P.e.id === MAP.role.park && !P.jx) {
    const G = parkPose();
    return {
      k: 'park',
      d: Math.max(0, (G.gu0 + G.gu1) / 2 - G.u),
      de: 'Rückwärts in die Lücke rechts einparken',
      en: 'Reverse into the space on the right',
    };
  }
  const n = P.jx ? P.jx.node : P.apNode;
  const inE = P.jx ? P.jx.inEdge : P.e;
  if (!n || !st || st.node !== n.id || !inE) {
    if (!EX.started)
      return {
        k: 'pull',
        d: null,
        de: 'Spiegel, links blinken, Schulterblick, anfahren',
        en: 'Mirrors, indicate left, shoulder check, pull out',
      };
    straight.d = P.apNode && P.apDist < 900 ? Math.max(0, P.apDist) : null;
    return straight;
  }
  const d = P.jx ? 0 : Math.max(0, P.apDist);
  const ds = describe(n, inE, st.out);
  if (!ds) {
    straight.d = d;
    if (n.type !== 'pass') {
      straight.de = 'Geradeaus über die ' + (n.type === 'light' ? 'Ampel' : 'Kreuzung');
      straight.en = 'Straight on at the ' + (n.type === 'light' ? 'lights' : 'junction');
    }
    return straight;
  }
  const ic = ds[2];
  if (ic[0] === '↻')
    return { k: 'rb', n: +ic[1], d, de: 'Kreisverkehr: ' + ic[1] + '. Ausfahrt', en: 'Roundabout: exit ' + ic[1] };
  const left = ic === '↰';
  const c = connFor(n, inE, st.out);
  const sharp = c && c.turn !== 'straight';
  return {
    k: left ? 'left' : 'right',
    d,
    de:
      (st.out === 'r1' ? 'Links auf die Autobahn' : (left ? 'Links' : 'Rechts') + ' abbiegen') +
      (n.type === 'light' ? ' (Ampel)' : n.stop.includes(inE.id) ? ' (Stopp)' : ''),
    en:
      (st.out === 'r1' ? 'Left onto the Autobahn' : 'Turn ' + (left ? 'left' : 'right')) +
      (n.type === 'light' ? ' (lights)' : n.stop.includes(inE.id) ? ' (stop sign)' : ''),
    sharp,
  };
}
function navIcon(k, n) {
  const A = (d) =>
    '<path d="' + d + '" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>';
  const head = (x, y, r) =>
    '<path d="M0 -11 L9 4 L-9 4 Z" fill="#fff" transform="translate(' + x + ' ' + y + ') rotate(' + r + ')"/>';
  if (k === 'left') return A('M40 56 V30 Q40 22 32 22 H20') + head(14, 22, -90);
  if (k === 'right') return A('M24 56 V30 Q24 22 32 22 H44') + head(50, 22, 90);
  if (k === 'exit')
    return (
      A('M26 56 V34 Q26 26 34 20 L42 14') +
      head(46, 11, 50) +
      '<path d="M26 34 V10" stroke="rgba(255,255,255,.35)" stroke-width="5" stroke-linecap="round" stroke-dasharray="6 7"/>'
    );
  if (k === 'rb')
    return (
      '<circle cx="32" cy="30" r="13" fill="none" stroke="#fff" stroke-width="6"/><path d="M32 58 V44" stroke="#fff" stroke-width="7" stroke-linecap="round"/>' +
      head(32, 13, 45) +
      '<text x="32" y="36" text-anchor="middle" font-size="17" font-weight="700" fill="#fff" font-family="Arial">' +
      (n || '') +
      '</text>'
    );
  if (k === 'park')
    return '<rect x="12" y="10" width="40" height="44" rx="8" fill="#fff"/><text x="32" y="46" text-anchor="middle" font-size="38" font-weight="700" fill="#16407f" font-family="Arial">P</text>';
  if (k === 'gb')
    return '<path d="M32 8 L58 54 H6 Z" fill="#f7c600" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><text x="32" y="48" text-anchor="middle" font-size="30" font-weight="700" fill="#111" font-family="Arial">!</text>';
  if (k === 'turn') return A('M40 56 V28 Q40 14 30 14 Q20 14 20 28 V40') + head(20, 44, 180);
  if (k === 'pull') return A('M24 56 V40 Q24 30 34 26 L40 22') + head(44, 19, 50);
  return A('M32 56 V20') + head(32, 14, 0);
}
function miniMapDraw() {
  const cv = $('minimap');
  const g = cv.getContext('2d');
  const W = cv.width;
  const c = W / 2;
  const sc = clamp(1.25 - P.v * 0.028, 0.34, 1.25);
  const ch = Math.cos(P.h);
  const sh = Math.sin(P.h);
  const R = c / sc + 20;
  const X = (x, z) => c + (-(x - P.x) * sh + (z - P.z) * ch) * sc;
  const Y = (x, z) => c * 1.25 - ((x - P.x) * ch + (z - P.z) * sh) * sc;
  g.fillStyle = '#2b3a2e';
  g.fillRect(0, 0, W, W);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const line = (pts, w, col) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    let f = true;
    for (const q of pts) {
      const x = X(q.x, q.z);
      const y = Y(q.x, q.z);
      if (f) {
        g.moveTo(x, y);
        f = false;
      } else g.lineTo(x, y);
    }
    g.stroke();
  };
  const near = (e) => !(P.x < e.bb[0] - R || P.x > e.bb[1] + R || P.z < e.bb[2] - R || P.z > e.bb[3] + R);
  const edges = MAP.edgeList.filter(near);
  for (const e of edges) line(e.poly.p, Math.max(5, (e.hw * 2 + (e.sw || 0) * 2) * sc), '#59626b');
  for (const e of edges) line(e.poly.p, Math.max(3.5, e.hw * 2 * sc), e.zone ? '#8d949c' : '#a4abb3');
  if (Math.abs(P.z - AB.zMed) < R + 30)
    for (const z of [AB.laneE[0] - 1.9, AB.laneW[0] + 1.9])
      line(
        [
          { x: Math.max(AB.x0, P.x - R), z },
          { x: Math.min(AB.x1, P.x + R), z },
        ],
        Math.max(4, 9 * sc),
        '#b9bfc6',
      );
  for (const n of MAP.nodeList)
    if (n.type === 'roundabout' && Math.abs(n.x - P.x) < R && Math.abs(n.z - P.z) < R) {
      g.strokeStyle = '#a4abb3';
      g.lineWidth = Math.max(3.5, 7 * sc);
      g.beginPath();
      g.arc(X(n.x, n.z), Y(n.x, n.z), RB.rc * sc, 0, TAU);
      g.stroke();
      g.fillStyle = '#3f6b47';
      g.beginPath();
      g.arc(X(n.x, n.z), Y(n.x, n.z), RB.island * sc, 0, TAU);
      g.fill();
    }
  if (EX.phase === 'drive' && EX.ab.zone == null) {
    const pts = [];
    let cur = null;
    if (P.jx) {
      const st = planNow();
      const cc = connFor(P.jx.node, P.jx.inEdge, st && st.node === P.jx.node.id ? st.out : '') || P.conn;
      if (cc) {
        pts.push(...cc.poly.p, ...cc.out.lane[cc.outIdx].p);
        cur = cc.out;
      }
    } else if (P.e && P.e.lane[P.dir]) {
      const ln = P.e.lane[P.dir];
      const s0 = ln.project(P.x, P.z).s;
      pts.push({ x: P.x, z: P.z });
      for (let s = s0 + 2; s < ln.len; s += 4) pts.push(ln.at(s));
      pts.push(ln.at(ln.len));
      cur = P.e;
    }
    for (const st of trapHidesPlan() ? [] : EX.plan.slice(P.jx ? 1 : 0, P.jx ? 3 : 2)) {
      if (!cur || st.ab) break;
      const n = MAP.nodes[st.node];
      const cc = n && n.connMap ? connFor(n, cur, st.out) : null;
      if (!cc) break;
      const ol = cc.out.lane[cc.outIdx];
      pts.push(...cc.poly.p);
      for (let s = 0; s < Math.min(ol.len, 160); s += 4) pts.push(ol.at(s));
      cur = cc.out;
    }
    if (pts.length > 1) {
      line(pts, 9, 'rgba(10,40,90,.55)');
      line(pts, 5.5, '#4aa3ff');
    }
  } else if (EX.ab.zone != null)
    line(
      [
        { x: P.x, z: P.z },
        { x: Math.max(P.x, AB.decel[0]), z: AB.laneE[0] },
        { x: AB.decel[1], z: AB.zAux },
      ],
      5.5,
      '#4aa3ff',
    );
  const T = EX.task;
  if (T && T.type === 'park') {
    const e = MAP.edges[MAP.role.park];
    const q = e.poly.at((e.bay.gap.s0 + e.bay.gap.s1) / 2);
    const d = e.bay.side * (e.hw + 1.2);
    g.fillStyle = '#1b5fb8';
    g.beginPath();
    g.arc(X(q.x - q.dz * d, q.z + q.dx * d), Y(q.x - q.dz * d, q.z + q.dx * d), 9, 0, TAU);
    g.fill();
    g.fillStyle = '#fff';
    g.font = 'bold 13px Arial';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('P', X(q.x - q.dz * d, q.z + q.dx * d), Y(q.x - q.dz * d, q.z + q.dx * d) + 1);
  }
  for (const n of MAP.nodeList)
    if (n.type === 'light' && Math.abs(n.x - P.x) < R && Math.abs(n.z - P.z) < R) {
      const s = P.e && n.armOf[P.e.id] ? sigState(n, P.e.id, TR.time, P.inTL ? 'left' : 'straight') : null;
      g.fillStyle = s === 'g' ? '#3ecf73' : s === 'y' || s === 'ry' ? '#ffa200' : s ? '#e0303a' : '#888';
      g.beginPath();
      g.arc(X(n.x, n.z), Y(n.x, n.z), 6, 0, TAU);
      g.fill();
      g.strokeStyle = '#111';
      g.lineWidth = 1.5;
      g.stroke();
    }
  const dot = (w, col, r) => {
    const x = X(w.x, w.z);
    const y = Y(w.x, w.z);
    if (x < -10 || x > W + 10 || y < -10 || y > W + 10) return;
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  };
  for (const w of TR.veh)
    dot(
      w,
      w.siren ? ((TR.time * 4) % 1 < 0.5 ? '#3d7bff' : '#fff') : w.type === 'bike' ? '#ffd23c' : '#e9edf2',
      w.siren ? 6 : w.type === 'bike' ? 3 : 4,
    );
  for (const w of TR.ab) if (w.dir > 0) dot(w, '#e9edf2', 4);
  for (const w of TR.peds) dot(w, '#ff8a3c', 3);
  g.save();
  g.translate(c, c * 1.25);
  g.fillStyle = '#8ec5ff';
  g.strokeStyle = '#111';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, -13);
  g.lineTo(9, 10);
  g.lineTo(0, 5);
  g.lineTo(-9, 10);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
  const ang = Math.atan2(sh, -ch);
  g.fillStyle = '#fff';
  g.font = 'bold 20px Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('N', c + Math.cos(ang) * (c - 18), c + Math.sin(ang) * (c - 18));
}
function lookNeed() {
  if (AP.on || EX.phase !== 'drive') return null;
  const t = EX.t;
  if (!EX.started) return t - EX.look.mirror > 6 ? 'M' : t - EX.look.shL > 4 ? 'L' : null;
  const T = EX.task;
  if (T && T.type === 'park' && T.revT == null && P.v < 0.3 && P.e && P.e.id === MAP.role.park)
    return t - Math.max(EX.look.shL, EX.look.shR) > 5 ? 'R' : null;
  if (T && T.corner && T.passed && T.revT == null && P.v < 0.3)
    return t - Math.max(EX.look.shL, EX.look.shR) > 5 ? 'R' : null;
  const st = planNow();
  const n = P.apNode;
  if (n && st && st.node === n.id && P.apDist < 45 && n.type !== 'roundabout' && n.type !== 'pass') {
    const c = connFor(n, P.e, st.out);
    if (c && c.turn !== 'straight') {
      if (t - EX.look.mirror > 10) return 'M';
      if (P.apDist < 14 && t - (c.turn === 'left' ? EX.look.shL : EX.look.shR) > 6)
        return c.turn === 'left' ? 'L' : 'R';
    }
  }
  if (EX.ab.zone != null && P.ind) {
    if (t - EX.look.mirror > 6) return 'M';
    if (t - (P.ind < 0 ? EX.look.shL : EX.look.shR) > 4) return P.ind < 0 ? 'L' : 'R';
  }
  return null;
}
export function hudUpdate() {
  $('speed').textContent = Math.round(kmh(P.v));
  const bl = (TR.time * 1.5) % 1 < 0.5;
  $('indL').classList.toggle('on', P.ind < 0 && bl);
  $('indR').classList.toggle('on', P.ind > 0 && bl);
  $('gear').textContent = P.gear;
  $('limit').style.outline = P.limEff && !AP.on ? '3px solid var(--good)' : 'none';
  $('gear').style.borderColor = P.gearDenied > 0 ? 'var(--fault)' : '';
  $('gearSub').textContent = P.manual ? tx('MANUELL', 'MANUAL') : P.gear === 'D' ? 'D' + (P.gearNo || 1) : 'AUTO';
  const lim = $('limit');
  lim.hidden = !SIM.opt.hint || !SIM.help;
  if (isFinite(EX.limitNow)) {
    lim.textContent = EX.limitNow;
    lim.classList.remove('none');
  } else {
    lim.textContent = '130*';
    lim.classList.add('none');
  }
  $('wheelpos').style.left = 58 + (P.wheel / WHEEL_MAX) * 58 + 'px';
  $('rpmFill').style.width = clamp((P.rpm || 0) / 6500, 0, 1) * 100 + '%';
  $('rpmbar').classList.toggle('red', P.rpm > 4300);
  $('pdG').firstChild.style.height = (P.throttle || 0) * 100 + '%';
  $('pdB').firstChild.style.height = (P.brakeIn || 0) * 100 + '%';
  $('pdC').firstChild.style.height = (P.clutch || 0) * 100 + '%';
  $('pdC').style.display = P.manual ? '' : 'none';
  $('lpHand').classList.toggle('on', !!P.hand);
  $('lpAbs').classList.toggle('on', !!P.abs);
  $('lpLight').classList.toggle('on', !!P.lights);
  $('lpWip').classList.toggle('on', !!P.wiper);
  $('lpStall').hidden = !P.stalled;
  $('lpStall').classList.toggle('on', !!P.stalled);
  const now = EX.t;
  const need = lookNeed();
  for (const [id, k, nk] of [
    ['lkM', 'mirror', 'M'],
    ['lkL', 'shL', 'L'],
    ['lkR', 'shR', 'R'],
  ]) {
    const on = now - EX.look[k] < 1.2;
    $(id).classList.toggle('on', on);
    $(id).classList.toggle('need', !on && need === nk);
  }
  if (SIM.frame % 120 === 0 || !SIM.lkKeys) {
    SIM.lkKeys = true;
    $('lkMk').textContent = keyLabel(INPUT.map.mirror[0]);
    $('lkLk').textContent = keyLabel(INPUT.map.shL[0]);
    $('lkRk').textContent = keyLabel(INPUT.map.shR[0]);
  }
  if (instructionDone()) $('instr').classList.add('gone');
  else if (SIM.instrT && performance.now() - SIM.instrT > 9000) $('instr').classList.add('old');
  const nv = navState();
  const key = nv.k + (nv.n || '');
  if (SIM.navKey !== key) {
    SIM.navKey = key;
    $('navIc').innerHTML = navIcon(nv.k, nv.n);
    SIM.navD0 = nv.d || 0;
  }
  if (nv.d != null && nv.d > SIM.navD0) SIM.navD0 = nv.d;
  $('nav').classList.toggle('soon', !!SIM.help && nv.d != null && nv.d < 35 && /^(left|right|rb)$/.test(nv.k));
  const dd =
    nv.d == null
      ? null
      : nv.d >= 1000
        ? (nv.d / 1000).toFixed(1) + '<small>km</small>'
        : (nv.d > 100 ? Math.round(nv.d / 10) * 10 : nv.d > 20 ? Math.round(nv.d / 5) * 5 : Math.round(nv.d)) +
          '<small>m</small>';
  const dtx =
    dd == null ? '–' : nv.d < 3 && nv.k !== 'park' ? '<small style="margin:0">' + tx('jetzt', 'now') + '</small>' : dd;
  if (SIM.navTxt !== dtx) {
    SIM.navTxt = dtx;
    $('navDist').innerHTML = dtx;
  }
  $('navFill').style.width =
    (nv.d == null || !SIM.navD0 ? 0 : clamp(1 - nv.d / Math.min(SIM.navD0, 300), 0, 1) * 100) + '%';
  if (SIM.navDe !== nv.de) {
    SIM.navDe = nv.de;
    $('navDe').textContent = nv.de;
    $('navEn').textContent = nv.en;
  }
  const lg = SIM.help ? laneGuide() : null;
  const lk = lg ? (lg.needL ? 'L' : 'S') + (lg.right ? 'r' : '') : '';
  if (SIM.navLanes !== lk) {
    SIM.navLanes = lk;
    $('navLanes').hidden = !lg;
    $('navLanes').innerHTML = lg
      ? '<span class="' +
        (lg.needL ? 'on' : '') +
        '">↰</span><span class="' +
        (lg.needL ? '' : 'on') +
        '">' +
        (lg.right ? '↑↱' : '↑') +
        '</span>'
      : '';
  }
  let cg = 0;
  let cl = 0;
  let cs = 0;
  for (const f of EX.faults) {
    if (f.sev === 0) cg++;
    else if (f.sev === 1) cl++;
    else cs++;
  }
  $('scG').textContent = cg;
  $('scL').textContent = cl;
  $('scS').textContent = cs;
  $('scT').textContent = Math.floor(EX.t / 60) + ':' + String(Math.floor(EX.t % 60)).padStart(2, '0');
  $('score').style.display = SIM.opt.fb === 'off' ? 'none' : '';
  if (SIM.frame % 2 === 0 || SIM.state !== 'drive') miniMapDraw();
  let hint = '';
  if (SIM.mode !== 'demo' && SIM.state === 'drive') {
    const kl = (a) =>
      document.documentElement.classList.contains('touch') && TOUCH_LABEL[a]
        ? TOUCH_LABEL[a]
        : INPUT.map[a]
            .filter((c) => !/^(Pad|Touch):/.test(c))
            .map(keyLabel)
            .join('/');
    const env = SIM.env || {};
    if (P.stalled)
      hint =
        'Motor abgewürgt – Kupplung ganz durchtreten (' +
        kl('clutch') +
        ') zum Starten · Engine stalled – press the clutch fully (' +
        kl('clutch') +
        ') to restart';
    else if (
      P.hand &&
      P.v < 0.1 &&
      coachShowing() !== 'hand' &&
      EX.t > 1.5 &&
      EX.phase === 'drive' &&
      !(EX.task && EX.task.type === 'park' && EX.task.revT != null)
    )
      hint = 'Handbremse lösen: ' + kl('hand') + ' · Release the handbrake: ' + kl('hand');
    else if (P.gearDenied > 0)
      hint = P.manual
        ? 'Erst Kupplung treten (' +
          kl('clutch') +
          '), dann schalten · Press the clutch (' +
          kl('clutch') +
          ') before changing gear'
        : 'Gang nur im Stand wechseln · Change gear only when stopped';
    else if (P.manual && P.mg === 0 && P.v < 0.3 && EX.t > 2)
      hint =
        'Kupplung halten (' +
        kl('clutch') +
        '), 1. Gang mit ' +
        kl('gearUp') +
        ', dann Kupplung langsam kommen lassen und Gas geben · Hold the clutch (' +
        kl('clutch') +
        '), 1st gear with ' +
        kl('gearUp') +
        ', then release slowly with some gas';
    else if (!P.manual && P.gear === 'N' && P.throttle > 0.3) hint = 'Gang N (Leerlauf) · Neutral selected';
    else if (!SIM.help) hint = '';
    else if ((env.dark || env.rain || env.fog) && !P.lights && EX.t > 3 && SIM.opt.hint)
      hint = 'Abblendlicht einschalten: ' + kl('lights') + ' · Switch on the headlights: ' + kl('lights');
    else if (env.rain && !P.wiper && EX.t > 5 && SIM.opt.hint)
      hint = 'Scheibenwischer einschalten: ' + kl('wiper') + ' · Switch on the wipers: ' + kl('wiper');
    else if (SIM.opt.hint && EX.slowHintT != null && EX.t - EX.slowHintT < 6)
      hint = 'Sie können schneller fahren · You can drive faster';
    else if (SIM.opt.hint && laneGuide() && laneHint(laneGuide())) hint = laneHint(laneGuide());
    else if (SIM.opt.hint && EX.kerbGap != null && EX.kerbGap < 0.25 && P.v > 0.5 && !P.jx)
      hint = 'Zu dicht am Bordstein – etwas nach links · Too close to the kerb – move a little to the left';
    else if (EX.task && EX.task.corner && SIM.opt.hint) {
      const T = EX.task;
      hint = !T.passed
        ? T.type === 'turn'
          ? 'Tipp: an der Einmündung rechts vorbei, dahinter rechts anhalten, dann rückwärts hinein · Tip: drive past the side street on the right, stop beyond it, then reverse in'
          : 'An der Einmündung rechts vorbei, etwa eine Wagenlänge dahinter rechts anhalten · Drive past the side street on the right, stop about a car length beyond it'
        : T.revT == null
          ? 'Rundumblick, Rückwärtsgang, langsam rückwärts rechts um die Ecke · Look all round, reverse gear, slowly back round the corner to the right'
          : T.revIn && T.type === 'turn'
            ? 'Links blinken und vorwärts heraus, zurück, woher Sie kamen · Indicate left and drive out forwards, back the way you came'
            : T.revIn
              ? 'Gerade ausrichten, anhalten, Handbremse · Straighten up, stop, handbrake'
              : 'Langsam, dicht am Bordstein, nach hinten schauen · Slowly, close to the kerb, keep looking back';
    } else if (EX.task && EX.task.type === 'park' && P.e && P.e.id === MAP.role.park && SIM.opt.hint) {
      const G = parkPose();
      const T = EX.task;
      hint =
        T.revT == null
          ? G.u < (G.gu0 + G.gu1) / 2 + 4.5
            ? 'Rechts blinken, an der Lücke vorbei bis neben das vordere Auto fahren · Indicate right, drive past the space and stop beside the front car'
            : P.v > 0.3
              ? 'Anhalten · Stop here'
              : 'Rundumblick, Rückwärtsgang (' +
                kl('gear') +
                '), langsam zurück und ganz nach rechts lenken · Look round, reverse gear (' +
                kl('gear') +
                '), back slowly on full right lock'
          : P.v < 0.05 && Math.abs(G.dh) < 0.1 && G.inGap
            ? 'Handbremse anziehen (' + kl('hand') + ') · Apply the handbrake (' + kl('hand') + ') to finish'
            : Math.abs(G.dh) > 0.6
              ? 'Jetzt gerade lenken, dann ganz nach links · Straighten, then full left lock'
              : '';
    }
  } else if (SIM.mode === 'demo') hint = 'Musterfahrt (Esc = Pause) · Model drive (Esc = pause)';
  if (hint) hint = pick(hint);
  $('hint').hidden = !hint;
  $('hint').textContent = hint;
  coachUpdate();
  stackBottom();
}

const BOTTOM_STACK = ['looks', 'coach', 'hint'];
const STACK_GAP = 8;
export function stackBottom() {
  const hud = $('hud');
  if (!hud || !hud.getClientRects().length) return;
  let edge = window.innerHeight - hud.getBoundingClientRect().top;
  for (const id of BOTTOM_STACK) {
    const el = $(id);
    if (!el || el.hidden || !el.getClientRects().length) continue;
    const bottom = Math.round(edge + STACK_GAP) + 'px';
    if (el.style.bottom !== bottom) el.style.bottom = bottom;
    edge += STACK_GAP + el.offsetHeight;
  }
}
