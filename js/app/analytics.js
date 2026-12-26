import { busEmit, busOn } from '../core/events.js';
import { SIM } from '../core/state.js';
import { MAP } from '../core/map.js';
import { EX, exSummary } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { HT } from '../input/headtrack.js';
import { pictureReport } from '../render/view.js';
import { STREET } from '../render/street-parts.js';
import { APP } from '../ui/actions.js';
import { closeDialog, openDialog } from '../ui/dialog.js';
import { $ } from '../ui/dom.js';
import { touchOn } from './touch.js';
import { deviceType } from '../ui/device.js';
import { frameStats } from './frame-stats.js';
import { hiddenMs } from './hidden-time.js';
import { ANALYTICS, ANONYMOUS, APP_VERSION, fromDevelopment, loadLibrary } from './usage.js';

export { ANALYTICS, APP_VERSION };
const CONSENT_KEY = 'fahrsimConsent';
const YES = 'yes-place';
const NO = 'no';
const DRIVES_KEY = 'fahrsimDrives';
const STATS_KEY = 'fahrsimStats';
const TASK_CODE =
  /^(parkok|parkBad|parkMinor|boxok|boxBad|boxMinor|revok|revBad|revMinor|umkehrok|turnBad|turnHint|gbok|gb)$/;
const VERDICT_RANK = { fail: 1, border: 2, pass: 3 };
const LOST_MIN_S = 2;
const LOST_EVERY_MS = 60000;

const ph = { state: 'none', pending: null, loadFailure: '', load: {} };
const drive = {
  on: false,
  agreed: false,
  wired: false,
  mode: null,
  nextProgress: 120,
  moved: false,
  jx: 0,
  inJx: false,
  lastFault: null,
  lastFaultT: 0,
  repeats: 0,
  n: 0,
};
const rest = { on: false };
const perf = { id: 0, frames: [], last: 0, drawn: -1, sent: true };
const sum = {};
const KERB = /^kerb/;
const SHORT_DRIVE_FRAMES = 60;
const HARD_BRAKE = 4;
const SWERVE_MS = 2;
const ht = { t0: 0, found: false, lostAt: 0, lastLost: -LOST_EVERY_MS };

function stored(key) {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}
function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (e) {}
}
function forget(key) {
  try {
    localStorage.removeItem(key);
  } catch (e) {}
}
function stats() {
  try {
    return Object.assign(
      { examsFinished: 0, examsPassed: 0, best: null, htUsed: false },
      JSON.parse(stored(STATS_KEY)),
    );
  } catch (e) {
    return { examsFinished: 0, examsPassed: 0, best: null, htUsed: false };
  }
}
const round1 = (x) => Math.round(x * 10) / 10;
const round2 = (x) => Math.round(x * 100) / 100;

function resetSummary() {
  Object.assign(sum, {
    movingT: 0,
    ratioT: 0,
    ratioW: 0,
    overT: 0,
    maxOver: 0,
    hard: 0,
    hardOn: false,
    kerb: 0,
    swerve: 0,
    swerveCool: 0,
    prevD: null,
    rev: 0,
    wSign: 0,
    stops: 0,
    rolling: false,
    stall0: P.stallN || 0,
    crashes: 0,
    crashOn: !!EX.crash,
    mirror: 0,
    shoulder: 0,
    look: Object.assign({}, EX.look),
    turns: 0,
    jConn: null,
    statT: 0,
  });
}
function summaryStep(dt) {
  const v = P.v;
  const kmhNow = v * 3.6;
  const lim = EX.curLim;
  if (v > 1) {
    sum.movingT += dt;
    sum.rolling = true;
    if (isFinite(lim) && lim > 0) {
      sum.ratioT += (kmhNow / lim) * dt;
      sum.ratioW += dt;
      if (kmhNow > lim) {
        sum.overT += dt;
        if (kmhNow - lim > sum.maxOver) sum.maxOver = kmhNow - lim;
      }
    }
  } else if (v < 0.1) {
    sum.statT += dt;
    if (sum.rolling) sum.stops++;
    sum.rolling = false;
  }
  const decel = -P.acc;
  if (decel > HARD_BRAKE && !sum.hardOn) {
    sum.hard++;
    sum.hardOn = true;
  } else if (decel < HARD_BRAKE / 2) sum.hardOn = false;
  sum.swerveCool -= dt;
  if (P.loc && !P.jx) {
    if (sum.prevD !== null && Math.abs(P.loc.dist - sum.prevD) / dt > SWERVE_MS && v > 3 && sum.swerveCool <= 0) {
      sum.swerve++;
      sum.swerveCool = 2;
    }
    sum.prevD = P.loc.dist;
  } else sum.prevD = null;
  const w = P.wheel;
  const sign = w > 0.08 ? 1 : w < -0.08 ? -1 : 0;
  if (sign && sum.wSign && sign !== sum.wSign) sum.rev++;
  if (sign) sum.wSign = sign;
  if (EX.crash && !sum.crashOn) sum.crashes++;
  sum.crashOn = !!EX.crash;
  const L = EX.look;
  if (L) {
    if (L.mirror !== sum.look.mirror) sum.mirror++;
    if (L.shL !== sum.look.shL) sum.shoulder++;
    if (L.shR !== sum.look.shR) sum.shoulder++;
    sum.look.mirror = L.mirror;
    sum.look.shL = L.shL;
    sum.look.shR = L.shR;
  }
  if (P.jx) sum.jConn = P.conn || sum.jConn;
  else if (sum.jConn) {
    if (sum.jConn.turn === 'left' || sum.jConn.turn === 'right') sum.turns++;
    sum.jConn = null;
  }
}
function summaryProps(reason) {
  const min = EX.t / 60;
  return {
    mode: drive.mode,
    reason,
    drive_number: drive.n,
    minutes: round1(min),
    avg_speed_ratio: sum.ratioW ? round2(sum.ratioT / sum.ratioW) : null,
    seconds_over_limit: Math.round(sum.overT),
    max_over_limit_kmh: Math.round(sum.maxOver),
    hard_brakes: sum.hard,
    kerb_touches: sum.kerb,
    lane_swerves: sum.swerve,
    steering_reversals_per_min: min >= 0.5 ? round1(sum.rev / min) : null,
    stops: sum.stops,
    stalls: Math.max(0, (P.stallN || 0) - sum.stall0),
    crashes: sum.crashes,
    mirror_checks_per_turn: HT.on && sum.turns ? round2(sum.mirror / sum.turns) : null,
    shoulder_checks_per_turn: sum.turns ? round2(sum.shoulder / sum.turns) : null,
    turns: sum.turns,
    seconds_stationary: Math.round(sum.statT),
    input_device: inputDevice(),
    head_tracking_on: !!HT.on,
  };
}

const analyticsEnabled = () => !!ANALYTICS.key;
const consentGiven = () => stored(CONSENT_KEY) === YES;
const consentAsked = () => [YES, NO].includes(stored(CONSENT_KEY));
const ready = () => ph.state === 'ready' && !!window.posthog;

export function setConsent(yes, where = 'settings') {
  store(CONSENT_KEY, yes ? YES : NO);
  ph.pending = { choice: yes ? 'yes' : 'no', where };
  followAnswer();
  if (!ready()) loadPosthog();
}

function followAnswer() {
  const yes = consentGiven();
  if (!yes) {
    forget(DRIVES_KEY);
    forget(STATS_KEY);
    drive.on = false;
    drive.agreed = false;
    rest.on = false;
    stopPerf();
  }
  const box = $('oStats');
  if (box) box.checked = yes;
  if (ready()) applyConsent();
}

function onOtherTab({ key }) {
  if (key !== CONSENT_KEY && key !== null) return;
  ph.pending = null;
  followAnswer();
  if (!consentAsked()) return;
  closeConsent();
  if (!ready()) loadPosthog();
}

function applyConsent() {
  const p = window.posthog;
  const yes = consentGiven();
  try {
    if (yes && p.opt_in_capturing) p.opt_in_capturing({ captureEventName: false });
    if (!yes && p.opt_out_capturing) p.opt_out_capturing();
    if (yes && p.set_config) p.set_config({ advanced_disable_flags: false });
    if (yes && p.reloadFeatureFlags) p.reloadFeatureFlags();
  } catch (e) {}
  if (ph.pending) {
    p.capture('consent_decided', ph.pending);
    ph.pending = null;
  }
}

function loadPosthog() {
  if (!analyticsEnabled() || fromDevelopment() || ph.state === 'loading' || ph.state === 'ready') return;
  ph.state = 'loading';
  const failed = () => {
    ph.state = 'none';
  };
  loadLibrary((p) => {
    const yes = consentGiven();
    p.init(ANALYTICS.key, {
      ...ANONYMOUS,
      cookieless_mode: 'on_reject',
      disable_surveys: !yes,
      advanced_disable_flags: !yes,
      capture_performance: yes ? { web_vitals: true, network_timing: false } : false,
    });
    p.register({
      app_lang: SIM.opt.lang,
      town_style_choice: SIM.opt.townStyle,
      app_version: APP_VERSION,
      head_tracking_on: !!HT.on,
      input_device: inputDevice(),
      device_type: deviceType(),
    });
    ph.state = 'ready';
    applyConsent();
    p.capture('$pageview');
    sendLoadFailure();
  }, failed);
}

export function track(event, props, opts) {
  if (!analyticsEnabled() || !consentGiven() || !ready() || !window.posthog.capture) return;
  window.posthog.capture(event, props, opts);
}
function register(props) {
  if (ready() && window.posthog.register) window.posthog.register(props);
}

function sendLoadFailure() {
  if (!ready() || !ph.loadFailure) return;
  track('load_failed', { reason: ph.loadFailure });
  ph.loadFailure = '';
}

function captureError(err) {
  if (!analyticsEnabled() || !consentGiven() || !ready() || !window.posthog.captureException) return;
  const e = err instanceof Error ? err : new Error(String(err));
  window.posthog.captureException(e, { $exception_fingerprint: e.name + ': ' + e.message, app_version: APP_VERSION });
}

function inputDevice() {
  try {
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
    if (pads.length) return 'gamepad';
  } catch (e) {}
  if (touchOn()) return 'touch';
  return SIM.opt.steer === 'mouse' ? 'mouse' : 'keyboard';
}

function startPerf() {
  const id = ++perf.id;
  Object.assign(perf, { frames: [], last: 0, drawn: -1, sent: !consentGiven() });
  const tick = (now) => {
    if (id !== perf.id || perf.sent || !drive.on) return;
    requestAnimationFrame(tick);
    if (SIM.state !== 'drive') {
      perf.last = 0;
      return;
    }
    if (SIM.frame === perf.drawn) return;
    perf.drawn = SIM.frame;
    if (perf.last) perf.frames.push(now - perf.last);
    perf.last = now;
  };
  if (!perf.sent) requestAnimationFrame(tick);
}
function stopPerf() {
  perf.id++;
  perf.sent = true;
  perf.frames = [];
}
export function loadTimes(result, now, hidden) {
  const { models = 0, world = 0, shaders = 0, pictures = 0 } = Object(result?.stages);
  const ms = result?.ms ?? 0;
  return {
    load_ms: Math.round(now),
    load_hidden_ms: hidden,
    load_download_ms: Math.max(0, Math.round(now - ms)) + models + pictures,
    load_town_ms: world,
    load_graphics_ms: Math.max(0, shaders - pictures),
  };
}
function sendPerf() {
  const { chip, renderer, picture } = pictureReport();
  track('perf_sample', {
    ...frameStats(perf.frames),
    gpu: chip || 'unknown',
    renderer,
    ...picture,
    ...ph.load,
  });
  stopPerf();
}

function routeProgress() {
  const total = MAP.route.length;
  return total && EX.mode === 'exam' ? Math.round((1 - EX.plan.length / total) * 100) : null;
}
function howFar() {
  const { time, dist } = exSummary();
  return { minutes: round1(time / 60), km: round1(dist / 1000), route_progress_pct: routeProgress() };
}
function driveProps() {
  return { mode: drive.mode, town: MAP.seed, town_style: MAP.style, ...howFar() };
}
function examOutcome(reason, verdict) {
  if (drive.mode !== 'exam') return {};
  const { code = null, crash = false } = EX.stopped || {};
  const atEnd = { pass: 'passed', border: 'almost_passed', fail: 'failed' };
  const early = crash ? 'crashed' : code ? 'stopped' : null;
  return { outcome: early || (reason === 'finished' ? atEnd[verdict] : 'ended_by_player'), stop_code: code };
}
function keptDriving(code) {
  endDrive('ended');
  rest.on = drive.agreed;
  if (rest.on) track('kept_driving', { stop_code: code, ...howFar() });
}
function endRest(reason) {
  if (!rest.on) return;
  rest.on = false;
  const { severe, fatal, light } = exSummary();
  track('kept_driving_ended', { reason, minor: light, serious: severe + fatal, ...howFar() });
}
function endDrive(reason) {
  endRest(reason);
  if (!drive.on) return;
  if (!perf.sent && perf.frames.length >= SHORT_DRIVE_FRAMES) sendPerf();
  drive.on = false;
  const s = exSummary();
  const set = {};
  if (consentGiven() && reason === 'finished' && drive.mode === 'exam') {
    const st = stats();
    st.examsFinished++;
    if (s.verdict === 'pass') st.examsPassed++;
    if (!st.best || (VERDICT_RANK[s.verdict] || 0) > (VERDICT_RANK[st.best] || 0)) st.best = s.verdict;
    store(STATS_KEY, JSON.stringify(st));
    Object.assign(set, { exams_finished: st.examsFinished, exams_passed: st.examsPassed, best_verdict: st.best });
  }
  track('drive_summary', summaryProps(reason));
  track(
    'drive_ended',
    Object.assign(driveProps(), {
      reason,
      ...examOutcome(reason, s.verdict),
      verdict: s.verdict,
      minor: s.light,
      serious: s.severe,
      ending: s.fatal,
      last_fault_code: drive.lastFault,
      seconds_since_last_fault: drive.lastFault ? Math.round(EX.t - drive.lastFaultT) : null,
      instructions_repeated: drive.repeats,
      $set: set,
    }),
  );
  if (reason === 'finished' && drive.mode !== 'demo') track('drive_finished', { mode: drive.mode, verdict: s.verdict });
}

function startDrive(mode) {
  Object.assign(drive, {
    on: consentGiven(),
    agreed: consentGiven(),
    mode,
    nextProgress: 120,
    moved: false,
    jx: 0,
    inJx: false,
    lastFault: null,
    lastFaultT: 0,
    repeats: 0,
  });
  startPerf();
  resetSummary();
  const n = (+stored(DRIVES_KEY) || 0) + 1;
  drive.n = n;
  const set = { drives_total: n };
  if (consentGiven()) {
    store(DRIVES_KEY, String(n));
    const st = stats();
    if (HT.on && !st.htUsed) {
      st.htUsed = true;
      store(STATS_KEY, JSON.stringify(st));
    }
    set.head_tracking_used = st.htUsed;
  }
  register({ head_tracking_on: !!HT.on, input_device: inputDevice() });
  track('drive_started', {
    mode,
    town: MAP.seed,
    town_style: MAP.style,
    drive_number: n,
    transmission: SIM.opt.trans,
    head_tracking: !!HT.on,
    time_of_day: SIM.cond.time,
    weather: SIM.cond.weather,
    traffic: SIM.cond.dens,
    conditions_random: SIM.opt.time === 'zufall' || SIM.opt.weather === 'zufall' || SIM.opt.dens === 'zufall',
    $set: set,
    $set_once: { first_seen_version: APP_VERSION, first_drive_at: new Date().toISOString() },
  });
}

function onFault(f) {
  if (!drive.on) return;
  if (TASK_CODE.test(f.code))
    track('task_result', { code: f.code, severity: f.sev, mode: drive.mode, minute: Math.round(f.t / 6) / 10 });
  if (KERB.test(f.code)) sum.kerb++;
  if (f.sev < 1) return;
  drive.lastFault = f.code;
  drive.lastFaultT = EX.t;
  track('fault', {
    code: f.code,
    severity: f.sev,
    category: f.cat,
    mode: drive.mode,
    road: P.e ? P.e.kind : 'autobahn',
    speed_kmh: Math.round(P.v * 3.6),
    minute: Math.round(f.t / 6) / 10,
    town: MAP.seed,
    sim_caused: !!f.simCaused,
  });
}

function onSlowJudged(d) {
  if (!drive.on) return;
  track('slow_driving', Object.assign({ mode: drive.mode, road: P.e ? P.e.kind : null, town: MAP.seed }, d));
}

function onCarReset(d) {
  if (!drive.on) return;
  track('car_reset', {
    reason: d.reason,
    mode: drive.mode,
    road: d.road,
    town: MAP.seed,
    speed_kmh: d.speedKmh,
    seconds: round1(d.seconds),
    minute: Math.round(EX.t / 6) / 10,
  });
}

function onStep(dt) {
  if (!drive.on) return;
  summaryStep(dt || 1 / 60);
  if (!drive.moved && P.v > 1) {
    drive.moved = true;
    track('car_moved', { mode: drive.mode, seconds_to_first_move: round1(EX.t) });
  }
  if (drive.jx < 3) {
    const inJx = !!P.jx;
    if (inJx && !drive.inJx) {
      drive.jx++;
      track('junction_reached', { mode: drive.mode, index: drive.jx });
    }
    drive.inJx = inJx;
  }
  if (!perf.sent && EX.t >= 60) sendPerf();
  if (EX.t < drive.nextProgress) return;
  drive.nextProgress += 120;
  track('drive_progress', driveProps());
}

function onFace(on) {
  const now = performance.now();
  if (!on) {
    ht.lostAt = now;
    return;
  }
  if (ht.t0 && !ht.found) {
    ht.found = true;
    track('face_found', { seconds: round1((now - ht.t0) / 1000) });
  }
  const lost = ht.lostAt ? (now - ht.lostAt) / 1000 : 0;
  ht.lostAt = 0;
  if (drive.on && lost >= LOST_MIN_S && now - ht.lastLost >= LOST_EVERY_MS) {
    ht.lastLost = now;
    track('head_tracking_lost', { mode: drive.mode, seconds: round1(lost) });
  }
}

const takesRequests = () => analyticsEnabled() && consentGiven() && ready() && !fromDevelopment();

function requestCity(name) {
  if (!takesRequests()) return false;
  track('city_requested', { city: name });
  return true;
}

function wire() {
  Object.assign(APP, { takesRequests, requestCity });
  busOn('loadFailed', (reason) => {
    ph.loadFailure = reason;
    sendLoadFailure();
  });
  busOn('loaded', (result) => {
    Object.assign(ph.load, loadTimes(result, performance.now(), hiddenMs()));
  });
  busOn('streetPart', () => {
    if (STREET.state.whole) ph.load.load_street_ms ??= Math.round(performance.now());
  });
  busOn('beforeDrive', () => endDrive('restarted'));
  busOn('driveStart', startDrive);
  busOn('keptDriving', keptDriving);
  busOn('fault', onFault);
  busOn('slowJudged', onSlowJudged);
  busOn('signTrap', (d) => {
    if (drive.on) track('sign_trap_shown', { sign: d.sign, result: d.result, mode: drive.mode, town: MAP.seed });
  });
  busOn('carReset', onCarReset);
  busOn('step', onStep);
  busOn('examEnd', () => endDrive('finished'));
  busOn('menu', () => endDrive('left'));
  busOn('pause', (on) => {
    if (drive.on) track(on ? 'drive_paused' : 'drive_resumed', { mode: drive.mode, minutes: round1(EX.t / 60) });
  });
  busOn('firstDrive', (action) => track('first_drive', { action }));
  busOn('modeSelected', (mode) => track('mode_selected', { mode }));
  busOn('instructionRepeated', () => {
    if (!drive.on) return;
    drive.repeats++;
    track('instruction_repeated', { mode: drive.mode });
  });
  busOn('tipOpened', (code) => track('tip_opened', { code, mode: drive.mode }));
  busOn('reportViewed', (r) => {
    if (drive.mode === 'exam') endDrive('ended');
    if (drive.agreed) track('report_viewed', r);
  });
  busOn('settingChanged', (setting, value) => {
    if (setting === 'lang') register({ app_lang: value });
    track('setting_changed', { setting, value });
  });
  busOn('htStart', (result) => {
    if (result === 'granted') Object.assign(ht, { t0: performance.now(), found: false, lostAt: 0 });
    track('head_tracking_started', { result });
  });
  busOn('htFace', onFace);
  busOn('htSetupDone', (d) => track('head_tracking_setup_completed', d));
  busOn('webglLost', () => track('webgl_context_lost', { mode: drive.on ? drive.mode : null }));
  window.addEventListener('storage', onOtherTab);
  window.addEventListener('pagehide', () => endDrive('closed'));
  window.addEventListener('error', (e) => captureError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => captureError(e.reason));
}

export function analyticsInit() {
  if (!analyticsEnabled()) return;
  if (consentAsked()) loadPosthog();
  else showConsent();
  const box = $('oStats');
  if (box) {
    $('oStatsRow').hidden = false;
    box.checked = consentGiven();
    box.onchange = () => setConsent(box.checked, 'settings');
  }
  if (drive.wired) return;
  drive.wired = true;
  wire();
}

function consentOpen(open) {
  document.documentElement.classList.toggle('consent-open', open);
}

function showConsent() {
  const el = $('consent');
  if (!el) return;
  consentOpen(true);
  openDialog(el, $('consentCard'));
  busEmit('consentAsk');
  const answer = (yes) => {
    setConsent(yes, 'banner');
    closeConsent();
  };
  $('consentYes').onclick = () => answer(true);
  $('consentNo').onclick = () => answer(false);
}

function closeConsent() {
  const el = $('consent');
  if (!el || el.hidden) return;
  consentOpen(false);
  closeDialog(el);
  busEmit('consentDone', consentGiven());
}
