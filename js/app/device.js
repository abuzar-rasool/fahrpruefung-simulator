import { $ } from '../ui/dom.js';

const PHONE_MAX_SHORT_SIDE = 600;
const COPIED_MS = 2000;

export function deviceType(win = window) {
  const coarse = !!(win.matchMedia && win.matchMedia('(pointer: coarse)').matches);
  if (!coarse) return 'desktop';
  const shortSide = Math.min(win.screen.width, win.screen.height);
  return shortSide < PHONE_MAX_SHORT_SIDE ? 'mobile' : 'tablet';
}

export function phoneAllowed(search = location.search) {
  return /[?&]phone\b/.test(search);
}

export function phoneBlocked(win = window) {
  return deviceType(win) === 'mobile' && !phoneAllowed(win.location.search);
}

async function copyLink() {
  const url = location.origin + location.pathname;
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch (e) {
    return false;
  }
}

export function showPhoneGate() {
  for (const id of ['menu', 'consent', 'drive']) $(id).hidden = true;
  $('view').hidden = true;
  $('phoneGate').hidden = false;
  const button = $('phoneCopy');
  const done = $('phoneCopied');
  button.onclick = async () => {
    done.hidden = !(await copyLink());
    if (!done.hidden) setTimeout(() => (done.hidden = true), COPIED_MS);
  };
}
