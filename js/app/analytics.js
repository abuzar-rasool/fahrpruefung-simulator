import { busOn } from '../core/events.js';
import { SIM } from '../core/state.js';
import { MAP } from '../core/map.js';
import { EX, exSummary } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { HT } from '../input/headtrack.js';
import { renderer } from '../render/view.js';

export const ANALYTICS = {
  key: 'phc_GOn3GvP0VW7fC1xzQzf8Owx8VRd5LUv4vH6z8jwpOOx',
  host: 'https://eu.i.posthog.com',
  assets: 'https://eu-assets.i.posthog.com',
};
export const APP_VERSION = '0.1.0';
const FLAGS = ['practice-lane-hints', 'fault-replay-beta'];
const CONSENT_KEY = 'fahrsimConsent';
const DRIVES_KEY = 'fahrsimDrives';
const TASK_CODE = /^(parkok|parkBad|parkMinor|revok|revBad|revMinor|umkehrok|turnBad|turnHint|gbok|gb)$/;

const drive = { on: false, wired: false, mode: null, t0: 0, nextProgress: 120 };
const perf = { id: 0, frames: [], last: 0, sent: true };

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

const analyticsEnabled = () => !!ANALYTICS.key;
const consentGiven = () => stored(CONSENT_KEY) === 'yes';
const consentAsked = () => stored(CONSENT_KEY) === 'yes' || stored(CONSENT_KEY) === 'no';

export function setConsent(yes) {
  store(CONSENT_KEY, yes ? 'yes' : 'no');
  if (!yes) {
    try {
      localStorage.removeItem(DRIVES_KEY);
    } catch (e) {}
  }
  if (yes && window.posthog && window.posthog.opt_in_capturing) window.posthog.opt_in_capturing();
  else if (yes) loadPosthog();
  else if (window.posthog && window.posthog.opt_out_capturing) window.posthog.opt_out_capturing();
  syncFlags();
}

function loadPosthog() {
  if (!analyticsEnabled() || window.posthog) return;
  const s = document.createElement('script');
  s.src = ANALYTICS.assets + '/static/array.js';
  s.async = true;
  s.onload = () => {
    window.posthog.init(ANALYTICS.key, {
      api_host: ANALYTICS.host,
      person_profiles: 'always',
      persistence: 'localStorage',
      autocapture: false,
      capture_pageview: true,
      capture_pageleave: true,
      disable_session_recording: true,
      disable_surveys: false,
      capture_exceptions: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      capture_performance: { web_vitals: true, network_timing: false },
    });
    if (window.posthog.onFeatureFlags) window.posthog.onFeatureFlags(syncFlags);
    window.posthog.register({ app_lang: SIM.opt.lang, town_style_choice: SIM.opt.townStyle, app_version: APP_VERSION });
  };
  document.head.appendChild(s);
}

export function track(event, props) {
  if (!analyticsEnabled() || !consentGiven() || !window.posthog || !window.posthog.capture) return;
  window.posthog.capture(event, props);
}

function syncFlags() {
  SIM.flags = {};
  if (!consentGiven() || !window.posthog || !window.posthog.isFeatureEnabled) return;
  for (const f of FLAGS) {
    const on = window.posthog.isFeatureEnabled(f);
    if (on !== undefined) SIM.flags[f] = !!on;
  }
}

function captureError(err) {
  if (!analyticsEnabled() || !consentGiven() || !window.posthog || !window.posthog.captureException) return;
  const e = err instanceof Error ? err : new Error(String(err));
  window.posthog.captureException(e, { $exception_fingerprint: e.name + ': ' + e.message, app_version: APP_VERSION });
}

function gpuName() {
  try {
    const gl = renderer && renderer.getContext();
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  } catch (e) {
    return 'unknown';
  }
}
function startPerf() {
  const id = ++perf.id;
  Object.assign(perf, { frames: [], last: 0, sent: !consentGiven() });
  const tick = (now) => {
    if (id !== perf.id || perf.sent || !drive.on) return;
    if (perf.last) perf.frames.push(now - perf.last);
    perf.last = now;
    requestAnimationFrame(tick);
  };
  if (!perf.sent) requestAnimationFrame(tick);
}
function sendPerf() {
  perf.sent = true;
  const f = perf.frames.slice().sort((a, b) => a - b);
  const median = f.length ? f[Math.floor(f.length / 2)] : null;
  track('perf_sample', {
    mode: drive.mode,
    town_style: MAP.style,
    frame_ms: median === null ? null : Math.round(median * 10) / 10,
    fps: median ? Math.round(1000 / median) : null,
    frames: f.length,
    gpu: gpuName(),
  });
}

function routeProgress() {
  const total = MAP.route.length;
  return total && EX.mode === 'exam' ? Math.round((1 - EX.plan.length / total) * 100) : null;
}
function driveProps() {
  return {
    mode: drive.mode,
    town: MAP.seed,
    town_style: MAP.style,
    minutes: Math.round((EX.t / 60) * 10) / 10,
    km: Math.round((EX.dist / 1000) * 10) / 10,
    route_progress_pct: routeProgress(),
  };
}
function endDrive(reason) {
  if (!drive.on) return;
  drive.on = false;
  const s = exSummary();
  track(
    'drive_ended',
    Object.assign(driveProps(), { reason, verdict: s.verdict, minor: s.light, serious: s.severe, ending: s.fatal }),
  );
  if (reason === 'finished' && drive.mode !== 'demo') track('drive_finished', { mode: drive.mode, verdict: s.verdict });
}

export function analyticsInit() {
  if (!analyticsEnabled()) return;
  if (consentGiven()) loadPosthog();
  else if (!consentAsked()) showConsent();
  const box = document.getElementById('oStats');
  if (box) {
    document.getElementById('oStatsRow').hidden = false;
    box.checked = consentGiven();
    box.onchange = () => setConsent(box.checked);
  }
  if (drive.wired) return;
  drive.wired = true;
  busOn('driveStart', (mode) => {
    endDrive('restarted');
    Object.assign(drive, { on: true, mode, nextProgress: 120 });
    startPerf();
    const n = (+stored(DRIVES_KEY) || 0) + 1;
    if (consentGiven()) store(DRIVES_KEY, String(n));
    track('drive_started', {
      mode,
      town: MAP.seed,
      town_style: MAP.style,
      drive_number: n,
      transmission: SIM.opt.trans,
      head_tracking: !!HT.on,
      time_of_day: SIM.opt.time,
      weather: SIM.opt.weather,
      traffic: SIM.opt.dens,
      $set: { drives_total: n },
    });
  });
  busOn('fault', (f) => {
    if (!drive.on) return;
    if (TASK_CODE.test(f.code))
      track('task_result', { code: f.code, severity: f.sev, mode: drive.mode, minute: Math.round(f.t / 6) / 10 });
    if (f.sev < 1) return;
    track('fault', {
      code: f.code,
      severity: f.sev,
      category: f.cat,
      mode: drive.mode,
      road: P.e ? P.e.kind : 'autobahn',
      speed_kmh: Math.round(P.v * 3.6),
      minute: Math.round(f.t / 6) / 10,
      town: MAP.seed,
    });
  });
  busOn('step', () => {
    if (drive.on && !perf.sent && EX.t >= 60) sendPerf();
    if (!drive.on || EX.t < drive.nextProgress) return;
    drive.nextProgress += 120;
    track('drive_progress', driveProps());
  });
  busOn('examEnd', () => endDrive('finished'));
  busOn('menu', () => endDrive('left'));
  window.addEventListener('pagehide', () => endDrive('closed'));
  window.addEventListener('error', (e) => captureError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => captureError(e.reason));
}

function showConsent() {
  const el = document.getElementById('consent');
  if (!el) return;
  el.hidden = false;
  document.getElementById('consentYes').onclick = () => {
    setConsent(true);
    el.hidden = true;
  };
  document.getElementById('consentNo').onclick = () => {
    setConsent(false);
    el.hidden = true;
  };
}
