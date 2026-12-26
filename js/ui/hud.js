import { clamp, escHtml, kmh } from '../core/util.js';
import { SIM } from '../core/state.js';
import { MAP } from '../core/map.js';
import { squareBay } from '../core/bays.js';
import { CW } from '../core/carriageway.js';
import { busEmit, busOn } from '../core/events.js';
import { TR } from '../sim/traffic.js';
import { EX, RULE_HINT_S, connFor, fadeLevel, parkPose } from '../sim/examiner.js';
import { boxNow } from '../sim/box-task.js';
import { brakeGoesBack } from '../sim/brake-reverse.js';
import { waitsForPlayer } from '../sim/ready.js';
import { pullOutSide } from '../sim/pull-out.js';
import { AP } from '../sim/autopilot.js';
import { INPUT, keyUnused } from '../input/controls.js';
import { P, playerAction } from '../sim/player.js';
import { sfx, speak, speakStop } from '../audio/sound.js';
import { $, pick, tx } from './dom.js';
import { keyLabel } from './settings.js';
import { tipFor } from './tips.js';
import { coachShowing, coachTicked, coachUpdate } from './coach.js';
import { addNote, cardAway, cardBack, cardNow, makeNote } from './direction.js';
import { toastShow, toastsClear } from './toasts.js';
import { dirIcon, icon } from './icons.js';
import { capsBind, capsHtml, capsKey, inputKind, onTouch } from './keycaps.js';
import { LESSON_RUN, lessonAction, lessonCard } from './lesson-run.js';
import { gearNeed } from './gearneed.js';
import { lookNeed, turnSide } from './lookneed.js';
import { promptDone, promptFor } from './prompts.js';
import { hotspotHint } from './hotspots.js';
import { gearStep, onYourOwn, taskStep } from './taskhint.js';
import { hudScale } from './hudscale.js';
import { placeNameUpdate } from './place-name.js';
import { testStartHere } from '../sim/place-spots.js';
import { testFromHere } from './test-here.js';

const PROMPT_OK_MS = 500;
const SIGNAL_FROM = 45;
const LOOK_BACK_HINT_S = 8;
const LOOKS_HINT_S = 10;
const LABELS = [
  ['indL', 'Blinker links', 'Left indicator'],
  ['indR', 'Blinker rechts', 'Right indicator'],
  ['lpLight', 'Abblendlicht', 'Low beam'],
  ['lpWip', 'Scheibenwischer', 'Wipers'],
  ['lpAbs', 'ABS', 'ABS'],
  ['lpHand', 'Handbremse', 'Handbrake'],
  ['lpStall', 'Motor aus', 'Engine stalled'],
  ['lkM', 'Spiegel prüfen', 'Check mirror'],
  ['lkL', 'Schulterblick links', 'Look left'],
  ['lkR', 'Schulterblick rechts', 'Look right'],
  ['tRepeat', 'Ansage wiederholen', 'Repeat instruction'],
];

const SNAP = {};
const VIEW = {};
const TASK = {};
const NO_ENV = {};
const NO_PLAN = [];
const HUD = {
  ready: false,
  seen: new Map(),
  notes: [],
  cardKey: '',
  back: false,
  prompt: null,
  promptKey: '',
  promptOkUntil: 0,
  scale: 0,
  lookGlowAt: -1,
  reversedAt: null,
  sawBack: false,
  looksLeft: 0,
  looksAt: 0,
};

function put(id, prop, value) {
  const key = id + '|' + prop;
  if (HUD.seen.get(key) === value) return;
  HUD.seen.set(key, value);
  const el = $(id);
  if (!el) return;
  if (prop === 'text') el.textContent = value;
  else if (prop === 'html') el.innerHTML = value;
  else if (prop === 'hidden') el.hidden = value;
  else if (prop === 'opacity') el.style.opacity = value;
  else el.setAttribute(prop, value);
}

function cls(id, name, on) {
  const key = id + '.' + name;
  const value = !!on;
  if (HUD.seen.get(key) === value) return;
  HUD.seen.set(key, value);
  const el = $(id);
  if (el) el.classList.toggle(name, value);
}

function relabel() {
  for (const [id, de, en] of LABELS) {
    const el = $(id);
    if (el) el.setAttribute('aria-label', tx(de, en));
  }
  HUD.promptKey = '';
  HUD.cardKey = '';
}

function hudReset() {
  hudSetup();
  scaleApply();
  HUD.seen.clear();
  HUD.cardKey = '';
  HUD.prompt = null;
  HUD.promptKey = '';
  HUD.promptOkUntil = 0;
  if ($('hint')) $('hint').hidden = true;
}

export function hudClear() {
  HUD.notes = [];
  HUD.cardKey = '';
}

function hudSetup() {
  if (HUD.ready || typeof document === 'undefined' || !$('hud')) return;
  HUD.ready = true;
  relabel();
  capsBind();
  for (const [id, act] of [
    ['lkM', 'mirror'],
    ['lkL', 'shL'],
    ['lkR', 'shR'],
  ])
    $(id).addEventListener('click', (ev) => {
      if (ev.detail === 0 && SIM.state === 'drive' && !AP.on) INPUT.tap = act;
    });
  $('limit').addEventListener('click', () => {
    if (SIM.state !== 'drive' || AP.on || P.manual || P.gear !== 'D') return;
    playerAction('cruise');
    sfx('click');
  });
  $('hint').addEventListener('click', (ev) => {
    if (ev.target instanceof Element && ev.target.closest('button')) testFromHere();
  });
  scaleApply();
  window.addEventListener('resize', scaleApply);
}

function scaleApply() {
  const scale = hudScale(window.innerWidth, window.innerHeight, onTouch());
  if (scale === HUD.scale) return;
  HUD.scale = scale;
  document.documentElement.style.setProperty('--hud-u', String(scale));
}

busOn('beforeDrive', hudClear);
busOn('driveStart', hudReset);
busOn('keptDriving', hudReset);
busOn('settingChanged', (k) => {
  if (k === 'lang') relabel();
});
busOn('layoutFound', () => {
  HUD.looksLeft = LOOKS_HINT_S;
  HUD.looksAt = EX.t;
});

function looksDue() {
  const passed = clamp(EX.t - HUD.looksAt, 0, 1);
  HUD.looksAt = EX.t;
  if (HUD.prompt?.id === 'looks') HUD.looksLeft = P.lookKey ? 0 : HUD.looksLeft - passed;
  return HUD.looksLeft > 0 && INPUT.lookKeys && inputKind() === 'keys';
}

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
const explainKey = () => (keyUnused('KeyT') ? keyLabel('KeyT') : '');
export function toast(f) {
  const mode = SIM.opt.fb;
  if (f.sev > 0) SIM.lastFault = f;
  if (AP.on || EX.crash) return;
  if (!SIM.help) {
    if (!SIM.opt.exFb || f.sev === 0) return;
    if (!toastShow(f, { key: explainKey(), touch: onTouch(), onClick: () => tipOpen(f) })) return;
    sfx(f.sev >= 2 ? 'fault' : 'note');
    return;
  }
  if (mode === 'pause' && f.sev > 0 && SIM.state === 'drive') {
    sfx('fault');
    tipOpen(f);
    return;
  }
  if (mode === 'off' && f.sev < 3) return;
  const praise = f.sev === 0;
  if (praise) {
    if (performance.now() - (SIM.praiseT || -1e9) < 40000) return;
    SIM.praiseT = performance.now();
  }
  if (!toastShow(f, praise ? {} : { key: explainKey(), touch: onTouch(), onClick: () => tipOpen(f) })) return;
  sfx(f.sev >= 2 ? 'fault' : f.sev === 1 ? 'note' : 'good');
}

export function showInstr(de, en, said, opts = {}) {
  hudSetup();
  const spoken = EX.said && EX.said.de === de ? EX.said : null;
  HUD.notes = addNote(
    HUD.notes,
    makeNote({ de, en, icon: said, said: spoken, t: EX.t, dist: EX.dist, repeated: opts.repeated, short: opts.short }),
  );
  put('instrDe', 'text', de);
  put('instrEn', 'text', en);
  $('instrSay').setAttribute('aria-live', SIM.opt.sound && SIM.opt.voice ? 'off' : 'polite');
  HUD.cardKey = '';
  cardUpdate();
  if (!opts.silent) speak(de, en);
}

export function repeatInstruction() {
  if (!EX.said || !EX.onSay) return;
  showInstr(EX.said.de, EX.said.en, EX.said.icon, { repeated: true });
  busEmit('instructionRepeated');
}

function laneGuide() {
  if (EX.laneWish) return EX.laneWish;
  const n = P.apNode;
  const e = P.e;
  const st = EX.plan[0];
  if (!n || !e || P.jx || !st || st.node !== n.id) return null;
  const tl = e.tl[P.dir];
  if (!tl || P.apDist > tl.len + tl.taper + 70) return null;
  const c = connFor(n, e, st.out);
  const left = c?.turn === 'left';
  if (!c || left === !!P.inTL || (left && !st.said)) return null;
  return { side: left ? -1 : 1, late: P.apDist < Math.min(20, tl.len) };
}

function parkingNow() {
  const T = EX.task;
  return !!(T && T.type === 'park' && !T.corner && P.e && P.e.id === MAP.role.park && !P.jx);
}

function parkIn() {
  if (EX.task?.type === 'box')
    return EX.task.phase === 'in' ? Math.max(0, -boxNow(MAP.edges[EX.task.edge]).along) : null;
  if (!parkingNow()) return null;
  const G = parkPose();
  return Math.max(0, (G.gu0 + G.gu1) / 2 - G.u);
}

function viewState() {
  const v = VIEW;
  const n = P.jx ? P.jx.node : P.apNode;
  const step = EX.plan[0];
  v.t = EX.t;
  v.plan = EX.phase === 'drive' ? EX.plan : NO_PLAN;
  v.dist = EX.dist;
  v.zone = EX.ab.zone != null;
  v.task = !!EX.task;
  v.practice = !!SIM.help && SIM.mode !== 'demo';
  v.junctionIn = !P.jx && n && step && step.node === n.id ? Math.max(0, P.apDist) : null;
  v.exitIn = v.zone ? Math.max(0, CW.decel[0] - CW.local(P.x, P.z).s) : null;
  v.parkIn = v.task && v.practice ? parkIn() : null;
  v.lane = laneGuide();
  v.lesson = SIM.lesson ? lessonCard(LESSON_RUN, EX.dist - LESSON_RUN.dist0) : null;
  v.v = P.v;
  v.junction = !!P.jx && P.jx.node.type !== 'pass';
  v.nearIn = P.apNode && P.apNode.type !== 'pass' ? P.apDist : null;
  return v;
}

function cardUpdate() {
  const s = viewState();
  const card = cardNow(HUD.notes, s);
  cls('instr', 'gone', !card);
  if (!card) return;
  HUD.back =
    !card.stays &&
    cardBack(HUD.back, {
      v: s.v,
      junction: s.junction,
      junctionIn: s.nearIn,
      fresh: card.start || (!!s.lesson && !LESSON_RUN.moved),
    });
  cls('instr', 'back', HUD.back);
  cls('instr', 'away', cardAway(HUD.back, P.lookYaw || 0));
  put('instrDist', 'text', card.metres == null ? '' : card.metres + ' m');
  const key = [card.arrow, card.n, card.icon, card.de, card.subDe].join('|');
  if (key === HUD.cardKey) return;
  HUD.cardKey = key;
  put('instrIc', 'html', card.arrow ? dirIcon(card.arrow, card.n, 'lg') : icon(card.icon, 'lg'));
  put('instrShDe', 'text', card.de);
  put('instrShEn', 'text', card.en);
  put('instrSubDe', 'text', card.subDe);
  put('instrSubEn', 'text', card.subEn);
  if (!card.say) {
    put('instrDe', 'text', card.de);
    put('instrEn', 'text', card.en);
  }
  put(
    'instr',
    'aria-label',
    card.say ? tx('Ansage wiederholen: ', 'Repeat instruction: ') + tx(card.say.de, card.say.en) : tx(card.de, card.en),
  );
  cls('instr', 'urgent', card.urgent);
  cls('instr', 'wide', card.wide);
}

function slowTarget() {
  if (P.gear === 'R' || EX.task || EX.ab.zone != null || EX.phase !== 'drive') return 0;
  if (P.jx || !P.apNode || !P.e || P.apDist > 68) return 0;
  const step = EX.plan[0];
  const c = step?.node === P.apNode.id ? connFor(P.apNode, P.e, step.out, EX.plan[1]?.out) : P.apConn;
  if (!c || !Number.isFinite(c.vmax) || c.turn === 'straight' || P.v - c.vmax <= 1) return 0;
  const needed = clamp((P.v * P.v - c.vmax * c.vmax) / 4.2 + P.v * 0.85, 24, 65);
  return P.apDist > needed ? 0 : Math.max(5, Math.round(kmh(c.vmax) / 5) * 5);
}

const lookingBack = () => P.gear === 'R' && P.lookAt === 'shR';

function lookBackDue() {
  if (P.gear !== 'R') {
    HUD.reversedAt = null;
    HUD.sawBack = false;
    return false;
  }
  HUD.sawBack ||= lookingBack();
  if (P.sv < -0.1) HUD.reversedAt ??= EX.t;
  return !HUD.sawBack && HUD.reversedAt != null && EX.t - HUD.reversedAt < LOOK_BACK_HINT_S;
}

const BOX_NEAR = 45;
const boxNear = (T) =>
  T?.type === 'box' && T.phase !== 'soon' && !P.jx && P.e?.id === T.edge && boxNow(P.e).away < BOX_NEAR;
function boxState(T) {
  const e = MAP.edges[T.edge];
  const G = boxNow(e);
  const out = T.phase === 'out';
  return {
    out,
    backs: out ? Math.abs(G.turned) < Math.PI / 2 : T.first ? T.first < 0 : squareBay(e.bay),
    moved: T.moved,
    entered: !!T.first,
    along: G.along,
    angle: G.angle,
    road: G.road,
  };
}

function taskState() {
  const T = EX.task;
  const s = TASK;
  s.type = EX.phase !== 'drive' ? '' : boxNear(T) ? 'box' : T && T.corner ? 'corner' : parkingNow() ? 'park' : '';
  if (!s.type) return s;
  s.help = !!SIM.help;
  s.v = P.v;
  s.gear = P.gear;
  s.ind = P.ind || 0;
  s.manual = !!P.manual;
  s.backKey = !!P.backKey;
  s.brakeBack = brakeGoesBack();
  s.reversing = T.revT != null;
  s.passed = !!T.passed;
  s.revIn = !!T.revIn;
  s.turnRound = T.type === 'turn';
  if (s.type === 'box') s.box = boxState(T);
  if (s.type === 'park') {
    const G = parkPose();
    s.angle = G.dh;
    s.toCar = (G.gu0 + G.gu1) / 2 + 4.5 - G.u;
  }
  return s;
}

function taskNow(s, need) {
  s.slow = EX.slowHintT != null && EX.t - EX.slowHintT < 6;
  s.rule = EX.ruleHint && EX.t - EX.ruleHint.t < RULE_HINT_S ? EX.ruleHint.text : '';
  s.kerb = EX.kerbGap != null && EX.kerbGap < 0.25 && P.v > 0.5 && !P.jx ? EX.kerbSide || 1 : 0;
  s.around = !!need?.around;
  return taskStep(s);
}

function parkSetDue() {
  if (!parkingNow() || EX.task.revT == null) return false;
  const G = parkPose();
  return P.v < 0.05 && Math.abs(G.dh) < 0.1 && G.inGap;
}

function promptSnap() {
  const helping = !!SIM.help && !!SIM.opt.hint && !EX.quiet && EX.phase === 'drive';
  const pullsOut = pullOutSide();
  const parked = !!pullsOut && !!P.hand;
  const need = helping && !parked ? lookNeed() : null;
  const side = !helping || parked ? 0 : pullsOut || turnSide();
  const s = SNAP;
  s.demo = SIM.mode === 'demo';
  s.paused = SIM.state !== 'drive';
  s.startsAt = waitsForPlayer() ? Math.round(kmh(P.v)) : 0;
  s.help = !!SIM.help;
  s.hints = !!SIM.opt.hint && !EX.quiet;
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
  s.coachOk = coachTicked();
  s.lesson = SIM.lesson ? lessonAction() : null;
  s.fading = !!EX.fade && EX.fade.at == null;
  s.env = SIM.env || NO_ENV;
  s.turn = side < 0 ? 'left' : side > 0 ? 'right' : null;
  s.turnNear = !!side && (!!pullsOut || P.apDist < SIGNAL_FROM);
  s.inJunction = !!P.jx;
  s.mirrorDue = !!need?.mirror;
  s.mirrorFresh = EX.t - EX.look.mirror < 1;
  s.lookTurn = need?.shoulder ? (need.side < 0 ? 'left' : 'right') : null;
  s.slowTo = helping ? slowTarget() : 0;
  const task = taskState();
  const gear = gearNeed(helping);
  s.gearStep = gearStep(task) || gear;
  s.lookBackDue = lookBackDue() && !onYourOwn(task);
  s.lookingBack = task.lookingBack = lookingBack();
  s.looks = looksDue();
  s.looked = !!P.lookKey;
  s.task = helping ? taskNow(task, need) : null;
  s.test = testStartHere();
  s.notice = null;
  if (helping) s.notice = hotspotHint(!!promptFor(s));
  return s;
}

function promptUpdate(snap) {
  const now = performance.now();
  if (!snap.speedWarning && now < HUD.promptOkUntil) return;
  const next = promptFor(snap);
  const kind = next ? inputKind() : '';
  const key = next ? next.id + '|' + SIM.opt.lang + '|' + next.de + '|' + capsKey(next.keys, kind) : '';
  if (key === HUD.promptKey) return;
  const el = $('hint');
  if (!snap.speedWarning && HUD.prompt && promptDone(HUD.prompt, snap)) {
    HUD.prompt = null;
    HUD.promptKey = 'ok';
    HUD.promptOkUntil = now + PROMPT_OK_MS;
    el.classList.add('ok');
    const use = el.querySelector(':scope > svg.ic use');
    if (use) use.setAttribute('href', '#i-good');
    return;
  }
  HUD.prompt = next;
  HUD.promptKey = key;
  el.hidden = !next;
  if (!next) return;
  el.className = '';
  el.dataset.id = next.id;
  const inner =
    icon(next.icon) + capsHtml(next.keys, kind) + '<span class="pt">' + escHtml(tx(next.de, next.en)) + '</span>';
  el.innerHTML = next.press ? '<button type="button">' + inner + '</button>' : inner;
}

function gearText() {
  if (!P.manual && P.cruise && !P.hand) return tx('Tempomat', 'Cruise');
  if (!P.manual) return onTouch() || P.gear !== 'D' ? String(P.gear) : '';
  return String(P.gear);
}

function dashUpdate() {
  const speed = kmh(P.v);
  put('speed', 'text', String(Math.round(speed)));
  cls('speed', 'over', SIM.help && EX.speedWarning);
  const blink = (TR.time * 1.5) % 1 < 0.5;
  cls('indL', 'on', (P.haz || P.ind < 0) && blink);
  cls('indR', 'on', (P.haz || P.ind > 0) && blink);
  const gear = gearText();
  put('gear', 'text', gear);
  put('gearbox', 'hidden', !gear);
  cls('gearbox', 'denied', P.gearDenied > 0);
  const limited = isFinite(EX.limitNow);
  put('limit', 'hidden', !SIM.opt.hint || !SIM.help);
  put('limit', 'text', limited ? String(EX.limitNow) : '130');
  cls('limit', 'none', !limited);
  cls('lpHand', 'on', P.hand);
  cls('lpAbs', 'on', P.abs);
  cls('lpLight', 'on', P.lights);
  cls('lpWip', 'on', P.wiper);
  cls('lpStall', 'on', P.stalled);
  cls('extra', 'on', gear || P.hand || P.abs || P.lights || P.wiper || P.stalled);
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

function glowUpdate() {
  if (AP.on || !P.lookAt || !P.lookEvT || P.lookEvT === HUD.lookGlowAt) return;
  HUD.lookGlowAt = P.lookEvT;
  lookFlash(P.lookAt);
}

export function hudUpdate() {
  hudSetup();
  put('fade', 'opacity', String(fadeLevel()));
  dashUpdate();
  glowUpdate();
  cardUpdate();
  promptUpdate(promptSnap());
  coachUpdate();
  placeNameUpdate();
}
