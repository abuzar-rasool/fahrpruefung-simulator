export const ANALYTICS = {
  key: 'phc_GOn3GvP0VW7fC1xzQzf8Owx8VRd5LUv4vH6z8jwpOOx',
  host: 'https://eu.i.posthog.com',
  assets: 'https://eu-assets.i.posthog.com',
};
const LIVE_KEY = ANALYTICS.key;
export const APP_VERSION = '2.8.0';

export const ANONYMOUS = {
  api_host: ANALYTICS.host,
  person_profiles: 'always',
  persistence: 'localStorage',
  autocapture: false,
  capture_pageview: false,
  capture_pageleave: true,
  disable_session_recording: true,
  disable_surveys: true,
  advanced_disable_flags: true,
  capture_exceptions: false,
  capture_heatmaps: false,
  capture_dead_clicks: false,
  enable_recording_console_log: false,
  capture_performance: false,
};

export const fromDevelopment = () =>
  ANALYTICS.key === LIVE_KEY && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

export function loadLibrary(loaded, failed = () => {}) {
  const script = document.createElement('script');
  script.src = ANALYTICS.assets + '/static/array.js';
  script.async = true;
  script.onerror = failed;
  script.onload = () => (window.posthog && window.posthog.init ? loaded(window.posthog) : failed());
  document.head.appendChild(script);
}

export function countPhoneVisit(lang, { driveLink = false } = {}) {
  if (!ANALYTICS.key || fromDevelopment()) return;
  loadLibrary((p) => {
    p.init(ANALYTICS.key, { ...ANONYMOUS, cookieless_mode: 'always' });
    p.register({ app_lang: lang, app_version: APP_VERSION, device_type: 'mobile' });
    p.capture('$pageview');
    if (driveLink) p.capture('unsupported_device_shown', { device_type: 'mobile' });
  });
}
