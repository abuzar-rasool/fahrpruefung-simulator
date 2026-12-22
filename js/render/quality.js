const WINDOW = 1200;
const PAUSE = 350;
const SLOW_SCREEN = 22;
const HELD_GAP = 25.9;
const EASY_WORK = 12.5;
const FITS_60 = 16;
const WORTHWHILE = 0.93;
const LATE_WINDOWS = 2;
const CALM = { normal: 9600, remembered: 60000, tight: 160000 };
const RETRY = { first: 20000, most: 160000 };
const PROBATION = 12000;
const SETTLED = 30000;
const WEEK = 7 * 24 * 3600 * 1000;
const SHARPNESS_STEPS = 4;
const STRIDE = { graphics: 2, script: 1 };

export const QUALITY_KEY = 'fahrsimQuality';
export const FULL = Object.freeze({ graphics: 0, script: 0, hold: false });

export function pixelRatioAt(step, cap, floor) {
  return cap - (Math.max(0, cap - floor) * Math.min(step, SHARPNESS_STEPS)) / SHARPNESS_STEPS;
}
export const shadowPause = (step) => Math.max(0, step - SHARPNESS_STEPS) * 2;

const median = (list) => (list.length ? list.sort((a, b) => a - b)[list.length >> 1] : null);

function measure({ gaps, ticks, script, graphics }, held) {
  gaps.sort((a, b) => a - b);
  if (gaps.length > 3) gaps.pop();
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  const missed = gaps.filter((gap) => gap > (held ? 45 : 28)).length / gaps.length;
  ticks.sort((a, b) => a - b);
  return {
    mean,
    late: held ? missed > 0.2 : mean > 22,
    calm: held ? missed < 0.05 : mean < 21 && missed < 0.05,
    tick: ticks[Math.floor(ticks.length / 10)],
    script: median(script) ?? 0,
    graphics: median(graphics),
  };
}

export function slowSide({ tick, script, graphics }, budget = 1000 / 60) {
  if (graphics != null && script + graphics < FITS_60) return tick >= SLOW_SCREEN ? 'screen' : 'other';
  if (graphics == null) return script >= 0.7 * budget ? 'script' : 'graphics';
  return graphics >= script ? 'graphics' : 'script';
}

export function pictureLadder({ graphics = 6, script = 3, start = FULL, remembered = false } = {}) {
  const most = { graphics, script };
  const useless = { free: { graphics: 0, script: 0 }, held: { graphics: 0, script: 0 } };
  const ceiling = { graphics: 0, script: 0, hold: 0 };
  const patience = {};
  let level = start;
  let trust = remembered;
  let span = null;
  let tickAt = -Infinity;
  let drawnAt = -Infinity;
  let changedAt = 0;
  let lateWindows = 0;
  let calmSince = null;
  let descent = null;
  let climb = null;
  let screenLimited = false;
  let slow = { ms: 0, side: null };

  const open = (now) => (span = { from: now, gaps: [], ticks: [], script: [], graphics: [] });
  const budget = () => (level.hold ? 1000 / 30 : 1000 / 60);

  function wait(name, now, least = RETRY.first) {
    const length = Math.max(least, patience[name] ?? RETRY.first);
    patience[name] = Math.min(RETRY.most, length * 2);
    return now + length;
  }
  function change(next, now) {
    level = Object.freeze({ ...level, ...next });
    changedAt = now;
    calmSince = null;
    lateWindows = 0;
  }
  function lanes(now, m, tried) {
    const side = slowSide(m, budget());
    if (side === 'screen') return [];
    const order = side === 'script' ? ['script', 'graphics'] : ['graphics', 'script'];
    const blocked = useless[level.hold ? 'held' : 'free'];
    return order.filter(
      (lane) =>
        !tried.includes(lane) &&
        level[lane] < most[lane] &&
        now >= blocked[lane] &&
        !(lane === 'graphics' && side === 'script' && m.graphics != null && m.graphics < 0.4 * budget()),
    );
  }
  const lower = (lane, now) => change({ [lane]: Math.min(most[lane], level[lane] + STRIDE[lane]) }, now);
  function tryLane(lane, now, m, { begin = level, before = m.mean, tried = [] } = {}) {
    descent = { lane, begin, before, from: level[lane], idle: m[lane] != null && m[lane] < EASY_WORK };
    descent.tried = [...tried, lane];
    lower(lane, now);
  }
  function holdEven(begin, now) {
    if (level.hold) return;
    useless.held.graphics = useless.held.script = 0;
    ceiling.hold = wait('hold', now);
    change({ ...begin, hold: true }, now);
  }
  function descend(now, m) {
    if (climb && now - climb.at < PROBATION) {
      ceiling[climb.lane] = wait(climb.lane, now, climb.trusted ? RETRY.most : RETRY.first);
      change(climb.from, now);
      climb = null;
      return;
    }
    climb = null;
    const [lane] = lanes(now, m, []);
    if (lane) tryLane(lane, now, m);
    else holdEven(level, now);
  }
  function judge(now, m) {
    const { lane, begin, from, before, tried, idle } = descent;
    if (!m.late) {
      descent = null;
      return;
    }
    if (level[lane] < most[lane]) {
      lower(lane, now);
      return;
    }
    const helped = m.mean <= before * WORTHWHILE;
    const [next] = lanes(now, m, tried);
    if (next) {
      if (idle && !helped) change({ [lane]: from }, now);
      tryLane(next, now, m, descent);
      return;
    }
    descent = null;
    const target = level.hold ? 'held' : 'free';
    for (const name of tried) useless[target][name] = wait(target + name, now);
    if (!level.hold) holdEven(begin, now);
    else if (!helped) change(begin, now);
  }
  function rise(now, m) {
    if (climb && now - climb.at >= PROBATION) climb = null;
    const lowered = ['graphics', 'script'].filter((lane) => level[lane] > 0);
    const lane = lowered.length
      ? lowered.find((name) => now >= ceiling[name])
      : level.hold && m.tick < SLOW_SCREEN && now >= ceiling.hold && 'hold';
    if (!lane) return;
    const room = 0.75 * (lane === 'hold' ? 1000 / 60 : budget());
    const spare = lane === 'hold' ? Math.max(m.script, m.graphics ?? 0) < room : (m[lane] ?? 0) < room;
    const calm = trust ? CALM.remembered : spare ? CALM.normal : CALM.tight;
    if (now - calmSince < calm) return;
    climb = { lane, from: level, at: now, trusted: trust };
    trust = false;
    change(lane === 'hold' ? { hold: false } : { [lane]: level[lane] - 1 }, now);
  }
  function watchScreen(now, m) {
    const limited = m.tick >= SLOW_SCREEN && m.script + (m.graphics ?? 0) < FITS_60;
    if (level.hold && limited) screenLimited = true;
    else if (screenLimited && m.tick < SLOW_SCREEN) {
      screenLimited = false;
      ceiling.hold = now;
    }
  }
  function decide(now) {
    const m = measure(span, level.hold);
    watchScreen(now, m);
    if (m.late || level.hold) slow = { ms: slow.ms + now - span.from, side: screenLimited ? 'screen' : slowSide(m) };
    lateWindows = m.late ? lateWindows + 1 : 0;
    calmSince = m.calm ? (calmSince ?? span.from) : null;
    if (descent) judge(now, m);
    else if (lateWindows >= LATE_WINDOWS) descend(now, m);
    else if (m.calm) rise(now, m);
  }
  function interrupted(now) {
    if (descent) change(descent.begin, now);
    descent = null;
    lateWindows = 0;
    calmSince = null;
    tickAt = drawnAt = now;
    open(now);
  }

  return {
    get level() {
      return level;
    },
    get slow() {
      return slow;
    },
    forgetSlow() {
      slow = { ms: 0, side: null };
    },
    settled(now) {
      return !descent && !climb && !screenLimited && now - changedAt >= SETTLED ? level : null;
    },
    tick(now, work = {}) {
      const gap = now - tickAt;
      if (!(gap >= 0 && gap <= PAUSE)) {
        interrupted(now);
        return true;
      }
      tickAt = now;
      span.ticks.push(gap);
      if (work.graphics != null) span.graphics.push(work.graphics);
      if (level.hold && now - drawnAt < HELD_GAP && gap < SLOW_SCREEN) return false;
      if (work.script != null) span.script.push(work.script);
      span.gaps.push(now - drawnAt);
      drawnAt = now;
      if (now - span.from >= WINDOW) {
        decide(now);
        open(now);
      }
      return true;
    },
  };
}

export function rememberedLevel(text, device, now, { graphics = 6, script = 3 } = {}) {
  try {
    const saved = JSON.parse(text);
    const step = (value, most) => Number.isInteger(value) && value >= 0 && value <= most;
    if (saved.v !== 1 || saved.device !== device || typeof saved.hold !== 'boolean') return null;
    if (!Number.isFinite(saved.at) || saved.at > now || now - saved.at > WEEK) return null;
    if (!step(saved.graphics, graphics) || !step(saved.script, script)) return null;
    return Object.freeze({ graphics: saved.graphics, script: saved.script, hold: saved.hold });
  } catch (e) {
    return null;
  }
}
export const levelToRemember = (level, device, now) => JSON.stringify({ v: 1, at: now, device, ...level });
