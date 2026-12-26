const WINDOW = 1000;
const PAUSE = 350;
const SLOW_SCREEN = 22;
const HELD_GAP = 25.9;
const FITS_60 = 16;
const WORTHWHILE = 0.93;
const LATE_WINDOWS = 3;
const CALM = { normal: 3000, tight: 45000, hold: 4500 };
const RETRY = { first: 20000, most: 160000 };
const PROBATION = 12000;
const SETTLED = 30000;
const WEEK = 7 * 24 * 3600 * 1000;
const SHARPNESS_STEPS = 4;
const VERSION = 2;

export const QUALITY_KEY = 'fahrsimQuality';
export const FULL = Object.freeze({ graphics: 0, script: 0, hold: false });

export function pixelRatioAt(step, cap, floor) {
  return cap - (Math.max(0, cap - floor) * Math.min(step, SHARPNESS_STEPS)) / SHARPNESS_STEPS;
}
export const shadowPause = (step) => Math.max(0, step - SHARPNESS_STEPS) * 2;
export const treeReach = ({ graphics, script }, lowEnd) => (lowEnd || graphics >= 2 || script >= 2 ? 0.5 : 1);
const SELDOM = 4;
export function shadowTurn(base, { graphics, script, hold }, lowEnd) {
  if (lowEnd) return Math.max(base, SELDOM + shadowPause(graphics));
  return Math.max(base + shadowPause(graphics), hold && script > 0 ? SELDOM : 0);
}

const noLowerThan = (level, saved) =>
  level.graphics <= saved.graphics && level.script <= saved.script && (!level.hold || saved.hold);

const median = (list) => (list.length ? list.sort((a, b) => a - b)[list.length >> 1] : null);

function measure({ gaps, ticks, script, graphics, invalid }, held) {
  const recent = gaps.slice(-6).some((gap) => gap > (held ? 45 : 22));
  gaps.sort((a, b) => a - b);
  if (gaps.length > 3) gaps.pop();
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  const missed = gaps.filter((gap) => gap > (held ? 45 : 28)).length / gaps.length;
  ticks.sort((a, b) => a - b);
  const gpu = median(graphics);
  const unreliable = gpu != null ? gpu > mean * 1.5 : invalid;
  return {
    mean,
    late: recent && (held ? missed > 0.2 : mean > 22),
    calm: held ? missed < 0.05 : mean < 21 && missed < 0.05,
    tick: ticks[Math.floor(ticks.length / 10)],
    script: median(script) ?? 0,
    graphics: unreliable ? null : gpu,
    unreliable,
  };
}

export function slowSide({ tick, script, graphics, unreliable = false }, budget = 1000 / 60) {
  if (unreliable && script < FITS_60) return 'other';
  if (graphics != null && script + graphics <= FITS_60) return tick >= SLOW_SCREEN ? 'screen' : 'other';
  if (graphics == null) return script >= 0.7 * budget ? 'script' : 'graphics';
  return graphics >= script ? 'graphics' : 'script';
}

const emptyUsual = () => ({ script: [], graphics: [], changes: 0 });

export function pictureLadder({ graphics = 6, script = 3, current = FULL, start = null, remembered = false } = {}) {
  const most = { graphics, script };
  const useless = { free: { graphics: 0, script: 0 }, held: { graphics: 0, script: 0 } };
  const ceiling = { graphics: 0, script: 0, hold: 0 };
  const patience = {};
  let level = start ?? current;
  let carried = remembered ? start : null;
  let recovered = null;
  let span = null;
  let tickAt = -Infinity;
  let drawnAt = -Infinity;
  let lateWindows = 0;
  let calmSince = null;
  let descent = null;
  let climb = null;
  let screenLimited = false;
  let slow = { ms: 0, side: null };
  let usual = emptyUsual();

  const open = (now) => (span = { from: now, gaps: [], ticks: [], script: [], graphics: [], invalid: false });
  const budget = () => (level.hold ? 1000 / 30 : 1000 / 60);

  function wait(name, now) {
    const length = patience[name] ?? RETRY.first;
    patience[name] = Math.min(RETRY.most, length * 2);
    return now + length;
  }
  function change(next) {
    level = Object.freeze({ ...level, ...next });
    usual.changes++;
    calmSince = null;
    lateWindows = 0;
  }
  function trial(now, m, begin = level) {
    const side = slowSide(m, budget());
    const blocked = useless[level.hold ? 'held' : 'free'];
    const order = side === 'script' ? ['script', 'graphics'] : ['graphics', 'script'];
    const lane = order.find(
      (name) => level[name] < most[name] && now >= blocked[name] && (m[name] == null || m[name] >= 0.6 * budget()),
    );
    if (!lane || side === 'screen') {
      if (!level.hold) change({ ...begin, hold: true });
      return;
    }
    descent = { lane, begin, from: level, before: m };
    change({ [lane]: level[lane] + 1 });
  }
  function judge(now, m) {
    const { lane, begin, from, before } = descent;
    const quicker = m.mean <= before.mean * WORTHWHILE;
    const lighter = before[lane] != null && m[lane] != null && m[lane] <= before[lane] * WORTHWHILE;
    if (!quicker && !lighter) {
      if (
        m.late &&
        !m.unreliable &&
        lane === 'graphics' &&
        before.graphics == null &&
        m.graphics == null &&
        m.tick >= SLOW_SCREEN &&
        level.graphics < Math.min(most.graphics, SHARPNESS_STEPS)
      ) {
        change({ graphics: level.graphics + 1 });
        return;
      }
      const target = level.hold ? 'held' : 'free';
      useless[target][lane] = wait(target + lane, now);
      change(from);
    }
    descent = null;
    if (m.late && slowSide(m, budget()) !== 'other') trial(now, m, quicker ? level : begin);
  }
  function rise(now, m) {
    if (climb) {
      if (carried && noLowerThan(level, carried)) {
        recovered = level;
        carried = level.graphics || level.script || level.hold ? level : null;
      }
      if (now - climb.at >= PROBATION) climb = null;
    }
    const lowered = ['graphics', 'script'].filter((lane) => level[lane] > 0);
    const lane = lowered.length
      ? lowered.find((name) => now >= ceiling[name])
      : level.hold && m.tick < SLOW_SCREEN && now >= ceiling.hold && 'hold';
    if (!lane) return;
    const room = 0.9 * (lane === 'hold' ? 1000 / 60 : budget());
    const spare = lane === 'hold' ? Math.max(m.script, m.graphics ?? 0) < room : (m[lane] ?? 0) < room;
    const first = lane === 'hold' ? CALM.hold : CALM.normal;
    const calm = spare && climb ? WINDOW : spare || carried ? first : CALM.tight;
    if (now - calmSince < calm) return;
    climb = { lane, from: level, at: now };
    change(lane === 'hold' ? { hold: false } : { [lane]: level[lane] - 1 });
  }
  function watchScreen(now, m) {
    const limited = m.tick >= SLOW_SCREEN && m.script + (m.graphics ?? 0) <= FITS_60;
    if (level.hold && limited) screenLimited = true;
    else if (screenLimited && m.tick < SLOW_SCREEN) {
      screenLimited = false;
      ceiling.hold = now;
    }
  }
  function decide(now) {
    const m = measure(span, level.hold);
    usual.script.push(m.script);
    if (m.graphics != null) usual.graphics.push(m.graphics);
    watchScreen(now, m);
    if (m.late || level.hold) slow = { ms: slow.ms + now - span.from, side: screenLimited ? 'screen' : slowSide(m) };
    const side = slowSide(m, budget());
    const late = m.late && side !== 'other';
    lateWindows = late ? lateWindows + 1 : 0;
    calmSince = m.calm ? (calmSince ?? span.from) : null;
    if (descent) judge(now, m);
    else if (climb && side !== 'screen' && lateWindows >= 2 && now - climb.at < PROBATION) {
      ceiling[climb.lane] = wait(climb.lane, now);
      change(climb.from);
      climb = null;
      recovered = null;
    } else if (lateWindows >= LATE_WINDOWS) {
      climb = null;
      recovered = null;
      trial(now, m);
    } else if (m.calm) rise(now, m);
  }
  function interrupted(now) {
    if (descent) change(descent.from);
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
    get usual() {
      return { script: median([...usual.script]), graphics: median([...usual.graphics]), changes: usual.changes };
    },
    forgetSlow() {
      slow = { ms: 0, side: null };
      usual = emptyUsual();
    },
    settled(now) {
      if (descent || screenLimited) return null;
      return !climb && calmSince != null && now - calmSince >= SETTLED ? level : recovered;
    },
    tick(now, work = {}) {
      const gap = now - tickAt;
      if (!(gap >= 0 && gap <= PAUSE)) {
        interrupted(now);
        return true;
      }
      tickAt = now;
      span.ticks.push(gap);
      if (Number.isFinite(work.graphics) && work.graphics > 0 && work.graphics < PAUSE)
        span.graphics.push(work.graphics);
      else if (work.graphics != null) span.invalid = true;
      if (level.hold && now - drawnAt < HELD_GAP && gap < SLOW_SCREEN) return false;
      if (Number.isFinite(work.script) && work.script >= 0 && work.script < PAUSE) span.script.push(work.script);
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

function savedRecord(text, device, gfx, graphics, script) {
  try {
    const saved = JSON.parse(text);
    const step = (value, most) => Number.isInteger(value) && value >= 0 && value <= most;
    if (saved.v !== VERSION || saved.gfx !== gfx || saved.device !== device || typeof saved.hold !== 'boolean')
      return null;
    if (!Number.isFinite(saved.at)) return null;
    if (!step(saved.graphics, graphics) || !step(saved.script, script)) return null;
    return saved;
  } catch (e) {
    return null;
  }
}
export function rememberedLevel(text, device, now, { graphics = 6, script = 3, gfx = 'auto' } = {}) {
  const saved = savedRecord(text, device, gfx, graphics, script);
  if (!saved || saved.at > now || now - saved.at > WEEK) return null;
  return Object.freeze({ graphics: saved.graphics, script: saved.script, hold: saved.hold });
}
export function levelToRemember(level, device, now, gfx = 'auto', previous = null) {
  const saved = savedRecord(previous, device, gfx, 6, 3);
  const at = saved && noLowerThan(level, saved) ? saved.at : now;
  return JSON.stringify({ v: VERSION, at, device, gfx, ...level });
}
