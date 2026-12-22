import { TAU, clamp, escHtml, kmh } from '../core/util.js';
import { SIM } from '../core/state.js';
import { MAP, RB } from '../core/map.js';
import { CW } from '../core/carriageway.js';
import { gridNear, mapGrids } from '../core/grid.js';

const MAP_NEAR = [];
import { TR } from '../sim/traffic.js';
import { EX, LOOK_WIN, RULE_HINT_S, connFor, describe, fadeLevel, parkPose } from '../sim/examiner.js';
import { AP } from '../sim/autopilot.js';
import { INPUT } from '../input/controls.js';
import { P, WHEEL_MAX, playerAction } from '../sim/player.js';
import { tipFor } from './tips.js';
import { sfx, speak, speakStop } from '../audio/sound.js';
import { $, pick, tx } from './dom.js';
import { keyLabel } from './settings.js';
import { busEmit, busOn } from '../core/events.js';
import { coachShowing, coachUpdate } from './coach.js';
import { shortInstruction, shownArrow } from './instrshort.js';
import { toastShow, toastsClear } from './toasts.js';
import { dirIcon, dirInner, icon, mountIcons } from './icons.js';
import { COUNTER_ZERO, counterRise, counterState } from './counter.js';
import { promptDone, promptFor } from './prompts.js';
import { hotspotHint } from './hotspots.js';
import { feedRoom, hudScale } from './hudscale.js';

const TOUCH_LABEL = { gearUp: '▲', gearDn: '▼' };
const TOUCH_ICON = { hand: 'tt-park', lights: 'tt-lights', wiper: 'tt-wiper', indL: 'ind-l', indR: 'ind-r' };
const LANE_LEFT = icon('dir-left');
const LANE_AHEAD = icon('dir-straight');
const LANE_AHEAD_RIGHT = icon('dir-straight') + icon('dir-right');
const TASK_TILES = ['park', 'pull', 'gb', 'stop'];
const NUDGE = { left: 'left', right: 'right', straight: 'up', rb: 'spin' };
const PROMPT_OK_MS = 630;
const PROMPT_OK = 'ok';
const SLOTS = { minor: 'scL', serious: 'scS' };
const MOOD_LABEL = {
  happy: ['Alles gut', 'All good'],
  ok: ['Noch bestanden', 'Still passing'],
  worried: ['Knapp', 'Borderline'],
  sad: ['Nicht bestanden', 'Failed'],
};
const LABELS = [
  ['slotL', 'Leichte Fehler', 'Minor faults'],
  ['slotS', 'Schwere Fehler', 'Serious faults'],
  ['lpLight', 'Abblendlicht', 'Low beam'],
  ['lpWip', 'Scheibenwischer', 'Wipers'],
  ['lpAbs', 'ABS', 'ABS'],
  ['lpHand', 'Handbremse', 'Handbrake'],
  ['lpStall', 'Motor aus', 'Engine stalled'],
  ['score', 'Fehlerzähler', 'Fault counter'],
];

const SNAP = {};
const NO_ENV = {};
const HUD = {
  hintRaw: '',
  hintText: null,
  ready: false,
  seen: new Map(),
  counter: COUNTER_ZERO,
  second: -1,
  instrStage: '',
  prompt: null,
  promptKey: '',
  promptOkUntil: 0,
  coach: null,
  turnKey: '',
  turn: null,
  watch: null,
  scale: 0,
  room: -1,
  lookGlowAt: -1,
};

function put(id, prop, value) {
  const key = id + '|' + prop;
  if (HUD.seen.get(key) === value) return false;
  HUD.seen.set(key, value);
  const el = $(id);
  if (!el) return false;
  if (prop === 'text') el.textContent = value;
  else if (prop === 'html') el.innerHTML = value;
  else if (prop === 'hidden') el.hidden = value;
  else if (prop === 'class') el.className = value;
  else if (prop === 'title' || prop.startsWith('data-') || prop.startsWith('aria-')) el.setAttribute(prop, value);
  else el.style.setProperty(prop, value);
  return true;
}

function cls(id, name, on) {
  const key = id + '.' + name;
  const value = !!on;
  if (HUD.seen.get(key) === value) return false;
  HUD.seen.set(key, value);
  const el = $(id);
  if (el) el.classList.toggle(name, value);
  return true;
}

function relabel() {
  for (const [id, de, en] of LABELS) {
    const el = $(id);
    if (!el) continue;
    el.title = tx(de, en);
    el.setAttribute('aria-label', tx(de, en));
  }
  const mood = $('mood');
  if (mood) {
    const [de, en] = MOOD_LABEL[mood.dataset.mood] || MOOD_LABEL.happy;
    mood.title = tx(de, en);
    mood.setAttribute('aria-label', tx(de, en));
  }
  HUD.promptKey = '';
}

function moodShow(mood) {
  const box = $('mood');
  if (!box) return;
  const changed = box.dataset.mood !== mood;
  box.dataset.mood = mood;
  $('moodUse').setAttribute('href', '#i-face-' + mood);
  const [de, en] = MOOD_LABEL[mood];
  box.title = tx(de, en);
  box.setAttribute('aria-label', tx(de, en));
  if (changed) {
    box.classList.remove('bump');
    void box.offsetWidth;
    box.classList.add('bump');
  }
}

function counterShow(next, rise) {
  for (const [slot, id] of Object.entries(SLOTS)) {
    put(id, 'text', String(next[slot]));
    const box = $(id).parentElement;
    box.dataset.n = String(next[slot]);
    if (rise.includes(slot)) {
      box.classList.remove('bump');
      void box.offsetWidth;
      box.classList.add('bump');
    }
  }
  moodShow(next.mood);
  const score = $('score');
  const practice = SIM.mode !== 'exam';
  const failedNow = !practice && next.failed && !score.classList.contains('failed');
  score.classList.toggle('failed', !practice && next.failed);
  score.classList.toggle('hit', !practice && next.serious > 0);
  score.classList.toggle('failIn', failedNow && rise.length > 0);
  $('failTag').hidden = practice || !next.failed;
}

function counterUpdate() {
  if (EX.faults.length === HUD.counter.n) return;
  const next = counterState(EX.faults, HUD.counter);
  const rise = counterRise(HUD.counter, next);
  HUD.counter = next;
  counterShow(next, rise);
}

function hudReset() {
  hudSetup();
  scaleApply();
  HUD.seen.clear();
  HUD.counter = COUNTER_ZERO;
  HUD.second = -1;
  HUD.instrStage = '';
  HUD.prompt = null;
  HUD.promptKey = '';
  HUD.promptOkUntil = 0;
  HUD.coach = null;
  HUD.turnKey = '';
  HUD.turn = null;
  SIM.lkKeys = false;
  SIM.navKey = null;
  SIM.navTxt = null;
  SIM.navDe = null;
  SIM.navLanes = null;
  if (!$('score')) return;
  const badge = $('modeBadge');
  if (badge) {
    const label =
      SIM.mode === 'train'
        ? tx('Üben · Strecke', 'Practice · Route')
        : SIM.mode === 'free'
          ? tx('Üben · Frei', 'Practice · Free')
          : '';
    badge.textContent = label;
    badge.hidden = !label;
  }
  counterShow(COUNTER_ZERO, []);
  for (const id of Object.values(SLOTS)) $(id).parentElement.classList.remove('bump');
  $('hint').hidden = true;
}

function hudSetup() {
  if (HUD.ready || typeof document === 'undefined' || !$('hud')) return;
  HUD.ready = true;
  mountIcons();
  relabel();
  $('score').addEventListener('animationend', (ev) => {
    if (!(ev.target instanceof Element)) return;
    if (ev.animationName === 'slotFlash') ev.target.classList.remove('bump');
    if (ev.animationName === 'failRing') ev.target.classList.remove('failIn');
  });
  for (const [id, act] of [
    ['lkM', 'mirror'],
    ['lkL', 'shL'],
    ['lkR', 'shR'],
  ]) {
    const chip = $(id);
    if (chip)
      chip.addEventListener('click', () => {
        if (SIM.state === 'drive' && !AP.on && INPUT.lookKeys) INPUT.tap = act;
      });
  }
  const limEl = $('limit');
  if (limEl)
    limEl.addEventListener('click', () => {
      if (SIM.state !== 'drive' || AP.on || P.manual || P.gear !== 'D') return;
      playerAction('cruise');
      sfx('click');
    });
  scaleApply();
  if (typeof ResizeObserver === 'function') {
    HUD.watch = new ResizeObserver(layoutApply);
    for (const id of ['hud', 'instr', ...BOTTOM_STACK]) if ($(id)) HUD.watch.observe($(id));
  }
  window.addEventListener('resize', () => {
    scaleApply();
    layoutApply();
  });
}

function scaleApply() {
  const scale = hudScale(window.innerWidth, window.innerHeight, onTouch());
  if (scale === HUD.scale) return;
  HUD.scale = scale;
  const root = document.documentElement.style;
  root.setProperty('--hud-u', String(scale));
  root.setProperty('--hud-dash', String(scale));
}

function feedFit() {
  const card = $('instr');
  const feed = $('toasts');
  if (!card || !feed) return;
  const feedBottom = $('topR').offsetTop + feed.offsetTop + Math.max(1, feed.offsetHeight);
  const beside = card.offsetTop < feedBottom;
  const room = feedRoom(window.innerWidth, card.offsetWidth, beside, HUD.scale);
  if (room !== HUD.room) {
    HUD.room = room;
    feed.style.setProperty('--feed-room', room + 'px');
  }
}

function layoutApply() {
  feedFit();
  stackBottom();
}

busOn('driveStart', hudReset);
busOn('settingChanged', (k) => {
  if (k !== 'lang') return;
  relabel();
  feedFit();
});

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
  toastsClear();
  INPUT.held.clear();
  speakStop();
}
export function toast(f) {
  const mode = SIM.opt.fb;
  if (f.sev > 0) SIM.lastFault = f;
  if (AP.on || EX.crash) return;
  if (!SIM.help) {
    if (!SIM.opt.exFb || f.sev === 0) return;
    if (!toastShow(f, { key: keyLabel('KeyT'), onClick: () => tipOpen(f) })) return;
    sfx(f.sev >= 2 ? 'fault' : 'note');
    return;
  }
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
  if (!toastShow(f, { key: keyLabel('KeyT'), onClick: f.sev > 0 ? () => tipOpen(f) : null })) return;
  sfx(f.sev >= 2 ? 'fault' : f.sev === 1 ? 'note' : 'good');
}
export function showInstr(de, en, said, opts = {}) {
  hudSetup();
  const el = $('instr');
  const s = shortInstruction(de, en, said);
  const tile = instrTile(s, said);
  $('instrDe').textContent = de;
  $('instrEn').textContent = en;
  $('instrShDe').textContent = s.de;
  $('instrShEn').textContent = s.en;
  $('instrSubDe').textContent = s.subDe;
  $('instrSubEn').textContent = s.subEn;
  $('instrIc').innerHTML = tile.html;
  $('instrIc').className = 'tile' + (tile.neutral ? ' neutral' : '') + (tile.nudge ? ' n-' + tile.nudge : '');
  $('instrSubIc').innerHTML = thenIcon(s, said);
  for (const c of [...el.classList]) if (c.startsWith('k-')) el.classList.remove(c);
  el.classList.add('k-' + (s.k || s.kind));
  el.classList.toggle('urgent', s.urgent);
  el.classList.remove('old', 'flash', 'gone');
  void el.offsetWidth;
  el.classList.add('flash');
  HUD.instrStage = '';
  SIM.instrT = performance.now();
  if (!opts.silent) speak(de, en);
}
function instrTile(s, said) {
  const arrow = shownArrow(s, said, true);
  if (arrow) return { html: dirIcon(arrow, s.n, 'lg'), neutral: false, nudge: NUDGE[arrow] || '' };
  if (TASK_TILES.includes(s.k)) return { html: dirIcon(s.k, 0, 'lg'), neutral: false, nudge: '' };
  if (s.k === 'info') return { html: icon('info', 'lg'), neutral: false, nudge: '' };
  return { html: icon('examiner', 'lg'), neutral: true, nudge: '' };
}
function thenIcon(s, said) {
  if (!s.thenK) return '';
  const arrow = shownArrow({ k: s.thenK }, said, true);
  return arrow ? dirIcon(arrow, 0) : '';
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
function laneGuide() {
  const n = P.apNode;
  const e = P.e;
  const st = EX.plan[0];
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
    right: (n.connMap[e.id] || []).some((q) => q.turn === 'right' && !q.bike && !q.closed),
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
  const st = EX.plan[0];
  const T = EX.task;
  const straight = { k: 'straight', d: null, de: 'Dem Straßenverlauf folgen', en: 'Follow the road' };
  if (EX.phase !== 'drive') return { k: 'park', d: null, de: 'Fahrt beendet', en: 'Drive finished' };
  if (EX.ab.zone != null) {
    const d = CW.decel[0] - CW.local(P.x, P.z).s;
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
        de: SIM.help ? 'Spiegel, links blinken, Schulterblick, anfahren' : 'Losfahren, wenn frei',
        en: SIM.help ? 'Mirrors, indicate left, shoulder check, pull out' : 'Pull out when clear',
      };
    straight.d = P.apNode && P.apDist < 900 ? Math.max(0, P.apDist) : null;
    return straight;
  }
  const d = P.jx ? 0 : Math.max(0, P.apDist);
  const preview = EX.said?.preview;
  if (preview && EX.said.until === EX.plan[1]) {
    const left = preview.turn === 'left';
    return {
      k: preview.turn,
      d: d + preview.distance,
      de: left ? 'Nächste Möglichkeit links' : 'Nächste Möglichkeit rechts',
      en: left ? 'Next available left turn' : 'Next available right turn',
    };
  }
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
  const boxes = mapGrids(MAP).boxes;
  const edges = gridNear(boxes, P.x, P.z, R, MAP_NEAR)
    .map((i) => boxes.items[i])
    .filter(near);
  for (const e of edges) line(e.poly.p, Math.max(5, (e.hw * 2 + (e.sw || 0) * 2) * sc), '#59626b');
  for (const e of edges) line(e.poly.p, Math.max(3.5, e.hw * 2 * sc), e.zone ? '#8d949c' : '#a4abb3');
  const F = CW.local(P.x, P.z);
  if (CW.on && CW.straight && Math.abs(F.d - CW.dMed) < R + 30)
    for (const d of [CW.laneE[0] - 1.9, CW.laneW[0] + 1.9])
      line(
        [CW.world(Math.max(CW.s0, F.s - R), d), CW.world(Math.min(CW.s1, F.s + R), d)],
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
      const st = EX.plan[0];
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
    for (const st of EX.plan.slice(P.jx ? 1 : 0, P.jx ? 3 : 2)) {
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
      [{ x: P.x, z: P.z }, CW.world(Math.max(F.s, CW.decel[0]), CW.laneE[0]), CW.world(CW.decel[1], CW.dAux)],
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
      g.fillStyle = '#888';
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
  if (!EX.started) return t - EX.look.shL > 4 ? 'L' : t - EX.look.mirror > 6 ? 'M' : null;
  const T = EX.task;
  if (T && T.type === 'park' && T.revT == null && P.v < 0.3 && P.e && P.e.id === MAP.role.park)
    return t - Math.max(EX.look.shL, EX.look.shR) > 5 ? 'R' : null;
  if (T && T.corner && T.passed && T.revT == null && P.v < 0.3)
    return t - Math.max(EX.look.shL, EX.look.shR) > 5 ? 'R' : null;
  const st = EX.plan[0];
  const n = P.apNode;
  if (P.jx?.node?.type === 'roundabout' && P.ind > 0) {
    if (t - EX.look.shR > LOOK_WIN.shBefore - 0.2) return 'R';
  }
  if (n && st && st.node === n.id && P.apDist < 45 && n.type !== 'roundabout' && n.type !== 'pass') {
    const c = connFor(n, P.e, st.out);
    if (c && c.turn !== 'straight') {
      if (P.apDist < 30 && t - (c.turn === 'left' ? EX.look.shL : EX.look.shR) > LOOK_WIN.shBefore - 0.2)
        return c.turn === 'left' ? 'L' : 'R';
      if (t - EX.look.mirror > LOOK_WIN.mirBefore - 0.5) return 'M';
    }
  }
  if (EX.ab.zone != null && P.ind) {
    if (t - (P.ind < 0 ? EX.look.shL : EX.look.shR) > LOOK_WIN.shBefore - 0.2) return P.ind < 0 ? 'L' : 'R';
    if (t - EX.look.mirror > 6) return 'M';
  }
  return null;
}
function turnAhead() {
  const n = P.apNode;
  const st = EX.plan[0];
  const e = P.e;
  const key = n && st && e && st.node === n.id ? n.id + '|' + st.out + '|' + e.id : '';
  if (key === HUD.turnKey) return HUD.turn;
  HUD.turnKey = key;
  HUD.turn = null;
  if (!key || n.type === 'roundabout' || n.type === 'pass') return null;
  const c = connFor(n, e, st.out);
  HUD.turn = c && c.turn !== 'straight' ? c.turn : null;
  return HUD.turn;
}
function keyText(a) {
  return document.documentElement.classList.contains('touch') && TOUCH_LABEL[a]
    ? TOUCH_LABEL[a]
    : INPUT.map[a]
        .filter((c) => !/^(Pad|Touch):/.test(c))
        .map(keyLabel)
        .join('/');
}
function taskHint(lane) {
  const T = EX.task;
  if (EX.slowHintT != null && EX.t - EX.slowHintT < 6) return 'Sie können schneller fahren · You can drive faster';
  if (EX.ruleHint && EX.t - EX.ruleHint.t < RULE_HINT_S) return EX.ruleHint.text;
  if (lane && laneHint(lane)) return laneHint(lane);
  if (EX.kerbGap != null && EX.kerbGap < 0.25 && P.v > 0.5 && !P.jx)
    return EX.kerbSide < 0
      ? 'Zu dicht am linken Bordstein – etwas nach rechts · Too close to the left kerb – move a little to the right'
      : 'Zu dicht am Bordstein – etwas nach links · Too close to the kerb – move a little to the left';
  if (T && T.corner)
    return !T.passed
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
  if (!parkingNow()) return '';
  const G = parkPose();
  if (T.revT == null)
    return G.u < (G.gu0 + G.gu1) / 2 + 4.5
      ? 'Rechts blinken, an der Lücke vorbei bis neben das vordere Auto fahren · Indicate right, drive past the space and stop beside the front car'
      : P.v > 0.3
        ? 'Anhalten · Stop here'
        : 'Rundumblick, Rückwärtsgang (' +
          keyText('gear') +
          '), langsam zurück und ganz nach rechts lenken · Look round, reverse gear (' +
          keyText('gear') +
          '), back slowly on full right lock';
  return Math.abs(G.dh) > 0.6 ? 'Jetzt gerade lenken, dann ganz nach links · Straighten, then full left lock' : '';
}
function parkingNow() {
  const T = EX.task;
  return !!(T && T.type === 'park' && !T.corner && P.e && P.e.id === MAP.role.park);
}
function parkSetDue() {
  if (!parkingNow() || EX.task.revT == null) return false;
  const G = parkPose();
  return P.v < 0.05 && Math.abs(G.dh) < 0.1 && G.inGap;
}
function hintText(hint) {
  if (hint === HUD.hintRaw) return HUD.hintText;
  const cut = hint.indexOf(' · ');
  HUD.hintRaw = hint;
  HUD.hintText = hint ? { de: hint.slice(0, cut), en: hint.slice(cut + 3) } : null;
  return HUD.hintText;
}
function promptSnap(lane) {
  const helping = !!SIM.help && !!SIM.opt.hint;
  const turn = helping ? turnAhead() : null;
  const s = SNAP;
  s.demo = SIM.mode === 'demo';
  s.paused = SIM.state !== 'drive';
  s.help = !!SIM.help;
  s.hints = !!SIM.opt.hint;
  s.stalled = !!P.stalled;
  s.hand = !!P.hand;
  s.v = P.v;
  s.speedWarning = EX.speedWarning;
  s.manual = !!P.manual;
  s.mg = P.mg;
  s.gearDenied = P.gearDenied || 0;
  s.neutralGas = !P.manual && P.gear === 'N' && P.throttle > 0.3;
  s.lights = !!P.lights;
  s.wiper = !!P.wiper;
  s.ind = P.ind || 0;
  s.t = EX.t;
  s.phase = EX.phase;
  s.parkReversing = !!(EX.task && EX.task.type === 'park' && EX.task.revT != null);
  s.parkSet = helping && parkSetDue();
  s.coach = coachShowing();
  s.env = SIM.env || NO_ENV;
  s.turn = turn;
  s.turnNear = !!turn && P.apDist < 45;
  s.inJunction = !!P.jx;
  const needLook = helping && INPUT.lookKeys && EX.phase === 'drive' ? lookNeed() : null;
  const turnSign = turn === 'left' ? -1 : turn === 'right' ? 1 : 0;
  s.lookTurn =
    !helping || !INPUT.lookKeys || P.jx
      ? null
      : !EX.started && !P.hand && needLook === 'L'
        ? 'left'
        : turnSign && Math.sign(P.ind) === turnSign && needLook === (turnSign < 0 ? 'L' : 'R')
          ? turn
          : null;
  s.textHint = hintText(helping ? taskHint(lane) : '');
  if (helping) s.textHint ||= hotspotHint(!!s.coach || !!promptFor(s));
  return s;
}
const onTouch = () => document.documentElement.classList.contains('touch');
function touchCap(action) {
  const inner = TOUCH_ICON[action] ? icon(TOUCH_ICON[action]) : TOUCH_LABEL[action] || '';
  return inner ? '<kbd class="kc q">' + inner + '</kbd>' : '';
}
function capHtml(action) {
  if (onTouch()) return touchCap(action);
  const code = (INPUT.map[action] || []).find((c) => !/^(Pad|Touch):/.test(c));
  const label = code ? keyLabel(code) : '';
  if (!label) return '';
  return '<kbd class="kc press' + (label.length > 2 ? ' w' : '') + '">' + escHtml(label) + '</kbd>';
}
function promptHtml(p) {
  if (p.text) return '<span class="pt">' + escHtml(tx(p.text.de, p.text.en)) + '</span>';
  const caps = p.keys.map(capHtml).filter(Boolean).join('<span class="plus">+</span>');
  const shownInCap = onTouch() && p.keys.some((action) => TOUCH_ICON[action] === p.icon);
  return caps + (shownInCap ? '' : icon(p.icon)) + '<span class="pt">' + escHtml(tx(p.de, p.en)) + '</span>';
}
function promptKey(p) {
  if (!p) return '';
  const lang = SIM.opt.lang;
  if (p.text) return p.id + '|' + lang + '|' + p.text.de;
  let key = p.id + '|' + lang + '|' + p.de + (onTouch() ? '|touch' : '');
  for (const action of p.keys) key += '|' + ((INPUT.map[action] || [])[0] || '');
  return key;
}
function promptShow(p, html) {
  const el = $('hint');
  if (!p) {
    el.hidden = true;
    return;
  }
  el.className = p.text ? 'pr txt' : 'pr';
  el.dataset.id = p.id;
  el.innerHTML = html;
  el.hidden = false;
  stackBottom();
}
function promptOk() {
  const el = $('hint');
  el.classList.add('ok');
  for (const cap of el.querySelectorAll('.kc')) cap.classList.remove('press');
  const use = el.querySelector(':scope > svg.ic use');
  if (use) use.setAttribute('href', '#i-good');
}
function promptUpdate(snap) {
  if (coachShowing() && !snap.speedWarning) {
    if (HUD.prompt) {
      HUD.prompt = null;
      HUD.promptKey = '';
      promptShow(null, '');
    }
    return;
  }
  const now = performance.now();
  if (!snap.speedWarning && now < HUD.promptOkUntil) return;
  const next = promptFor(snap);
  const key = promptKey(next);
  if (key === HUD.promptKey) return;
  if (!snap.speedWarning && HUD.prompt && promptDone(HUD.prompt, snap)) {
    promptOk();
    HUD.prompt = null;
    HUD.promptKey = PROMPT_OK;
    HUD.promptOkUntil = now + PROMPT_OK_MS;
    return;
  }
  HUD.prompt = next;
  HUD.promptKey = key;
  promptShow(next, next ? promptHtml(next) : '');
}
function guideCue() {
  if (!SIM.help || !SIM.opt.laneGuide || P.gear === 'R' || EX.task || EX.ab.zone != null || EX.phase !== 'drive')
    return null;
  if (P.jx || !P.apNode || !P.e || P.apDist > 68) return null;
  const step = EX.plan[0];
  const c = step?.node === P.apNode.id ? connFor(P.apNode, P.e, step.out, EX.plan[1]?.out) : P.apConn;
  if (!c || !Number.isFinite(c.vmax) || c.turn === 'straight') return null;
  const needed = clamp(Math.max(24, Math.max(0, (P.v * P.v - c.vmax * c.vmax) / 4.2) + P.v * 0.85), 24, 65);
  if (P.apDist > needed) return null;
  const target = Math.round(kmh(c.vmax));
  const excess = P.v - c.vmax;
  const caution = excess > 1.0;
  const lead =
    excess > 2.2
      ? tx('Abbremsen auf ', 'Slow to ')
      : excess > 0.7
        ? tx('Gas weg · ', 'Ease off · ')
        : tx('Kurve · ', 'Turn · ');
  return { caution, text: lead + target + ' km/h' };
}
function navUpdate(lane) {
  const nv = navState();
  const key = nv.k + (nv.n || '');
  if (SIM.navKey !== key) {
    SIM.navKey = key;
    put('navIc', 'html', dirInner(nv.k, nv.n));
    SIM.navD0 = nv.d || 0;
  }
  if (nv.d != null && nv.d > SIM.navD0) SIM.navD0 = nv.d;
  cls('nav', 'soon', nv.d != null && nv.d < 35 && /^(left|right|rb)$/.test(nv.k));
  const dd =
    nv.d == null
      ? null
      : nv.d >= 1000
        ? (nv.d / 1000).toFixed(1) + '<small>km</small>'
        : (nv.d > 100 ? Math.round(nv.d / 10) * 10 : nv.d > 20 ? Math.round(nv.d / 5) * 5 : Math.round(nv.d)) +
          '<small>m</small>';
  const dtx =
    dd == null ? '–' : nv.d < 3 && nv.k !== 'park' ? '<small style="margin:0">' + tx('jetzt', 'now') + '</small>' : dd;
  put('navDist', 'html', dtx);
  const done = nv.d == null || !SIM.navD0 ? 0 : clamp(1 - nv.d / Math.min(SIM.navD0, 300), 0, 1);
  put('navFill', 'width', Math.round(done * 100) + '%');
  put('navDe', 'text', nv.de);
  put('navEn', 'text', nv.en);
  const cue = guideCue();
  put('navCue', 'hidden', !cue);
  put('navCue', 'text', cue?.text ?? '');
  cls('navCue', 'caution', !!cue?.caution);
  const lk = lane ? (lane.needL ? 'L' : 'S') + (lane.right ? 'r' : '') : '';
  if (SIM.navLanes !== lk) {
    SIM.navLanes = lk;
    $('navLanes').hidden = !lane;
    $('navLanes').innerHTML = lane
      ? '<span class="' +
        (lane.needL ? 'on' : '') +
        '">' +
        LANE_LEFT +
        '</span><span class="' +
        (lane.needL ? '' : 'on') +
        '">' +
        (lane.right ? LANE_AHEAD_RIGHT : LANE_AHEAD) +
        '</span>'
      : '';
  }
}
function dashUpdate() {
  put('speed', 'text', String(Math.round(kmh(P.v))));
  const blink = (TR.time * 1.5) % 1 < 0.5;
  cls('indL', 'on', P.ind < 0 && blink);
  cls('indR', 'on', P.ind > 0 && blink);
  put('gear', 'text', String(P.gear));
  put('gear', 'border-color', P.gearDenied > 0 ? 'var(--fault)' : '');
  const holding = !P.manual && !P.hand && !!P.autoHold;
  const cruising = !P.manual && !P.hand && !!P.cruise;
  cls('hud', 'auto', !P.manual);
  put(
    'gearSub',
    'text',
    P.manual
      ? tx('MANUELL', 'MANUAL')
      : holding
        ? tx('HALT', 'HOLD')
        : cruising
          ? tx('TEMPO', 'CRUISE')
          : P.gear === 'D'
            ? 'D' + (P.gearNo || 1)
            : 'AUTO',
  );
  cls('gearbox', 'hold', holding || cruising);
  put('limit', 'hidden', !SIM.opt.hint || !SIM.help);
  const limited = isFinite(EX.limitNow);
  const speedKmh = Math.round(kmh(P.v));
  put('limit', 'text', limited ? String(EX.limitNow) : '130*');
  cls('limit', 'none', !limited);
  cls('limit', 'cruise', cruising);
  cls(
    'limit',
    'sweet',
    !cruising && limited && SIM.opt.speedAssist && speedKmh >= EX.limitNow - 2 && speedKmh <= EX.limitNow,
  );
  cls('limit', 'near', limited && speedKmh > EX.limitNow && !EX.speedWarning);
  cls('limit', 'over', limited && EX.speedWarning);
  put(
    'limit',
    'title',
    P.manual
      ? tx('Tempolimit', 'Speed limit')
      : tx('Tempolimit · C / Klick = Tempomat', 'Speed limit · C / click = Cruise'),
  );
  const wheelUnit = clamp(P.wheel / WHEEL_MAX, -1, 1);
  const wheelShown = Math.sign(wheelUnit) * Math.pow(Math.abs(wheelUnit), 0.65);
  put('wheelpos', 'left', Math.round((58 + wheelShown * 58) * 2) / 2 + 'px');
  cls('wheelbar', 'centred', Math.abs(P.wheel) < 0.08);
  put('rpmFill', 'width', Math.round(clamp((P.rpm || 0) / 6500, 0, 1) * 100) + '%');
  cls('rpmbar', 'red', P.rpm > 4300);
  put('pdG', '--v', Math.round((P.throttle || 0) * 100) + '%');
  put('pdB', '--v', Math.round((P.brakeIn || 0) * 100) + '%');
  put('pdC', '--v', Math.round((P.clutch || 0) * 100) + '%');
  put('pdC', 'display', P.manual ? '' : 'none');
  cls('lpHand', 'on', P.hand);
  cls('lpAbs', 'on', P.abs);
  cls('lpLight', 'on', P.lights);
  cls('lpWip', 'on', P.wiper);
  put('lpStall', 'hidden', !P.stalled);
  cls('lpStall', 'on', P.stalled);
}
function lookFlash(kind) {
  const el = $('lookGlow');
  if (!el) return;
  const side = kind === 'shL' || kind === 'mirrorL' ? 'l' : kind === 'shR' || kind === 'mirrorR' ? 'r' : 'i';
  el.hidden = false;
  el.className = side;
  void el.offsetWidth;
  el.classList.add('go');
}

function looksUpdate() {
  const now = EX.t;
  const need = lookNeed();
  for (const [id, k, nk] of LOOK_CHIPS) {
    const fresh = k === 'mirror' ? 6 : LOOK_WIN.shBefore - 0.2;
    const on = now - EX.look[k] < fresh;
    cls(id, 'on', on);
    cls(id, 'need', !on && need === nk);
  }
  if (!AP.on && P.lookAt && P.lookEvT && P.lookEvT !== HUD.lookGlowAt) {
    HUD.lookGlowAt = P.lookEvT;
    lookFlash(P.lookAt);
  }
  if (SIM.frame % 120 !== 0 && SIM.lkKeys) return;
  SIM.lkKeys = true;
  put('lkMk', 'text', keyLabel(INPUT.map.mirror[0]));
  put('lkLk', 'text', keyLabel(INPUT.map.shL[0]));
  put('lkRk', 'text', keyLabel(INPUT.map.shR[0]));
}
function instrAge() {
  const stage = instructionDone() ? 'gone' : SIM.instrT && performance.now() - SIM.instrT > 9000 ? 'old' : '';
  if (!stage || stage === HUD.instrStage) return;
  HUD.instrStage = stage;
  $('instr').classList.add(stage);
}
function clockUpdate() {
  const second = Math.floor(EX.t);
  if (second === HUD.second) return;
  HUD.second = second;
  put('scT', 'text', Math.floor(second / 60) + ':' + String(second % 60).padStart(2, '0'));
}
function coachStack() {
  const coach = coachShowing();
  if (coach === HUD.coach) return;
  HUD.coach = coach;
  if (HUD.watch && $('coach')) HUD.watch.observe($('coach'));
  stackBottom();
}
export function hudUpdate() {
  hudSetup();
  const fade = fadeLevel();
  if (fade || $('fade').style.opacity !== '0') $('fade').style.opacity = String(fade);
  dashUpdate();
  looksUpdate();
  instrAge();
  const lane = laneGuide();
  navUpdate(lane);
  counterUpdate();
  clockUpdate();
  cls('topR', 'nofb', SIM.mode === 'exam' ? !SIM.opt.exFb : SIM.opt.fb === 'off');
  if (SIM.help && (!SIM.lesson || SIM.lesson.hud !== 'lesson') && (SIM.frame % 2 === 0 || SIM.state !== 'drive'))
    miniMapDraw();
  promptUpdate(promptSnap(SIM.help ? lane : null));
  coachUpdate();
  coachStack();
}

const LOOK_CHIPS = [
  ['lkM', 'mirror', 'M'],
  ['lkL', 'shL', 'L'],
  ['lkR', 'shR', 'R'],
];
const BOTTOM_STACK = ['looks', 'coach', 'hint'];
const STACK_GAP = 6;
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
