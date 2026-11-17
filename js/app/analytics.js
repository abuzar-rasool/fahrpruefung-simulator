import { busOn } from '../core/events.js';
import { SIM } from '../core/state.js';
import { MAP } from '../core/map.js';
import { EX, exSummary } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { HT } from '../input/headtrack.js';

const posthogConfig = window.POSTHOG_CONFIG || {};

export const ANALYTICS = {
  key: posthogConfig.key,
  host: posthogConfig.host,
  assets: posthogConfig.host && posthogConfig.host.replace('.i.', '-assets.i.'),
};
const CONSENT_KEY = 'fahrsimConsent';
const DRIVES_KEY = 'fahrsimDrives';
const TASK_CODE = /^(parkok|parkBad|parkMinor|revok|revBad|revMinor|umkehrok|turnBad|turnHint|gbok|gb)$/;

const drive = { on: false, mode: null, t0: 0, nextProgress: 120 };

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

export const analyticsEnabled = () => !!ANALYTICS.key && !!ANALYTICS.host;
export const consentGiven = () => stored(CONSENT_KEY) === 'yes';
export const consentAsked = () => stored(CONSENT_KEY) === 'yes' || stored(CONSENT_KEY) === 'no';

export function setConsent(yes) {
  store(CONSENT_KEY, yes ? 'yes' : 'no');
  if (!yes) {
    try {
      localStorage.removeItem(DRIVES_KEY);
    } catch (e) {}
  }
  if (yes) {
    if (window.posthog && window.posthog.opt_in_capturing) window.posthog.opt_in_capturing();
    else loadPosthog();
  } else if (window.posthog && window.posthog.opt_out_capturing) window.posthog.opt_out_capturing();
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
      capture_pageview: true,
      capture_pageleave: true,
      logs: {
        serviceName: 'fahrpruefung-simulator-web',
        environment:
          location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? 'development' : 'production',
      },
      capture_exceptions: {
        capture_unhandled_errors: true,
        capture_unhandled_rejections: true,
        capture_console_errors: false,
      },
    });
    window.posthog.register({ app_lang: SIM.opt.lang, town_style_choice: SIM.opt.townStyle });
    posthogLog('info', 'simulator analytics initialized', { language: SIM.opt.lang, town_style: SIM.opt.townStyle });
  };
  document.head.appendChild(s);
}

export function track(event, props) {
  if (!analyticsEnabled() || !consentGiven() || !window.posthog || !window.posthog.capture) return;
  window.posthog.capture(event, props);
}

function posthogLog(level, message, attributes) {
  if (!analyticsEnabled() || !consentGiven() || !window.posthog || !window.posthog.logger) return;
  const logger = window.posthog.logger;
  if (typeof logger[level] === 'function') logger[level](message, attributes);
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
  posthogLog('info', 'simulator drive ended', {
    mode: drive.mode,
    reason,
    verdict: s.verdict,
    minor_faults: s.light,
    serious_faults: s.severe,
    ended_early: !!s.fatal,
  });
}

export function analyticsInit() {
  if (!analyticsEnabled()) {
    const missingVariable = ANALYTICS.key ? 'POSTHOG_HOST' : 'POSTHOG_KEY';
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
      console.error(
        new Error(
          `${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`,
        ),
      );
    return;
  }
  if (consentGiven()) loadPosthog();
  else if (!consentAsked()) showConsent();
  const box = document.getElementById('oStats');
  if (box) {
    document.getElementById('oStatsRow').hidden = false;
    box.checked = consentGiven();
    box.onchange = () => setConsent(box.checked);
  }
  busOn('driveStart', (mode) => {
    endDrive('restarted');
    Object.assign(drive, { on: true, mode, nextProgress: 120 });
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
    posthogLog('info', 'simulator drive started', {
      mode,
      town_style: MAP.style,
      transmission: SIM.opt.trans,
      head_tracking: !!HT.on,
      weather: SIM.opt.weather,
      traffic: SIM.opt.dens,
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
    if (!drive.on || EX.t < drive.nextProgress) return;
    drive.nextProgress += 120;
    track('drive_progress', driveProps());
  });
  busOn('examEnd', () => endDrive('finished'));
  busOn('menu', () => endDrive('left'));
  window.addEventListener('pagehide', () => endDrive('closed'));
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
