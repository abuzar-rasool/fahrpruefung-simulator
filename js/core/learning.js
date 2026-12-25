import { FAULT_TO_LESSON, LESSONS, LESSON_BY_ID } from '../data/lessons.js';

const STORAGE_KEY = 'fahrsimLearn';
const VERSION = 1;
const DRIVEN_ENOUGH_M = 500;
const MOST_IDS = 8;
export const NEVER_MET = 2;
const NEED = [3, 1, 1, 0.5];
const SURE = NEED.length - 1;
const RECENT = { thisDrive: 0.25, lastDrive: 0.5 };

const textList = (list) => (Array.isArray(list) ? list.filter((id) => typeof id === 'string').slice(0, MOST_IDS) : []);
export const topicSkill = (topicId) => 'topic:' + topicId;

export function defaultProgress() {
  return {
    v: VERSION,
    onboardingDone: false,
    hintsFirst: true,
    skills: {},
    examsPassed: 0,
    examsTaken: 0,
    lastFaultCode: null,
    lastFaultLesson: null,
    lastLessonId: null,
    lastRounds: {},
    lastTests: {},
    situations: {},
    lastSituations: [],
  };
}

export function isOnboardingDone(progress) {
  if (!progress) return false;
  if (progress.onboardingDone) return true;
  const first = LESSONS[0];
  if (first && (progress.skills?.[first.id]?.completed || 0) >= 1) return true;
  return (progress.examsTaken || 0) > 0;
}

export function skipOnboarding(progress) {
  return {
    ...defaultProgress(),
    ...(progress || {}),
    skills: { ...(progress?.skills || {}) },
    onboardingDone: true,
  };
}

const came = (done, id) => done.filter((q) => q.id === id && q.state !== 'apart');
const inARow = (before, results) =>
  results.reduce((row, { state }) => (state === 'met' ? Math.min(SURE, (row ?? 0) + 1) : 0), before);

export function recordDrive(progress, metres, done) {
  const lastSituations = [...new Set(done.map(({ id }) => id))].filter((id) => came(done, id).length);
  const situations = { ...progress.situations };
  for (const id of lastSituations) situations[id] = inARow(situations[id], came(done, id));
  const next = lastSituations.length ? { ...progress, situations, lastSituations } : progress;
  return next.onboardingDone || !(metres >= DRIVEN_ENOUGH_M) ? next : skipOnboarding(next);
}

export function situationNeed(progress, id, done) {
  const { situations, lastSituations } = progress || defaultProgress();
  const now = came(done, id);
  const need = NEED[inARow(situations[id], now)] ?? NEVER_MET;
  return need * (now.length ? RECENT.thisDrive : lastSituations.includes(id) ? RECENT.lastDrive : 1);
}

export function loadProgress() {
  const base = defaultProgress();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      if (raw.skills && typeof raw.skills === 'object') base.skills = { ...raw.skills };
      base.onboardingDone = Boolean(raw.onboardingDone);
      base.examsPassed = Number(raw.examsPassed) || 0;
      base.examsTaken = Number(raw.examsTaken) || 0;
      base.lastFaultCode = typeof raw.lastFaultCode === 'string' ? raw.lastFaultCode : null;
      base.lastFaultLesson = typeof raw.lastFaultLesson === 'string' ? raw.lastFaultLesson : null;
      base.lastLessonId = typeof raw.lastLessonId === 'string' ? raw.lastLessonId : null;
      for (const [key, ids] of Object.entries(raw.lastRounds || {})) base.lastRounds[key] = textList(ids);
      for (const [centre, seed] of Object.entries(raw.lastTests || {}))
        if (Number.isSafeInteger(seed) && seed > 0) base.lastTests[centre] = seed;
      for (const [id, inARow] of Object.entries(raw.situations || {}))
        if (Number.isInteger(inARow)) base.situations[id] = Math.max(0, Math.min(SURE, inARow));
      base.lastSituations = textList(raw.lastSituations);
      if (isOnboardingDone(base)) base.onboardingDone = true;
      base.hintsFirst = typeof raw.hintsFirst === 'boolean' ? raw.hintsFirst : !base.onboardingDone;
    }
  } catch (e) {}
  return base;
}

export function saveProgress(progress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...progress, v: VERSION }));
  } catch (e) {}
}

export function lessonForFault(code) {
  if (!code) return null;
  if (code in FAULT_TO_LESSON) return FAULT_TO_LESSON[code];
  const key = Object.keys(FAULT_TO_LESSON).find((k) => code.startsWith(k));
  return key ? FAULT_TO_LESSON[key] : null;
}

export function skillStatus(progress, lessonId) {
  const rec = progress?.skills?.[lessonId];
  if (!rec) return 'open';
  if (rec.needsReview) return 'review';
  if (rec.clean >= 2) return 'mastered';
  if (rec.completed >= 1) return 'practised';
  return 'open';
}

export function recordLessonAttempt(
  progress,
  lessonId,
  { completed = false, serious = 0, minor = 0, faultCode = null },
) {
  const next = {
    ...progress,
    skills: { ...(progress?.skills || {}) },
    lastLessonId: lessonId,
  };
  const prev = next.skills[lessonId] || { attempts: 0, completed: 0, clean: 0, needsReview: false };
  const rec = { ...prev, attempts: prev.attempts + 1 };
  const lesson = LESSON_BY_ID[lessonId];
  if (completed) {
    if (lesson?.onboarding) next.onboardingDone = true;
    if (serious === 0) {
      rec.completed += 1;
      if (serious === 0 && minor <= 1) rec.clean += 1;
      rec.needsReview = false;
      if (next.lastFaultLesson === lessonId) {
        next.lastFaultLesson = null;
        next.lastFaultCode = null;
      }
    } else {
      rec.needsReview = true;
    }
  } else if (serious > 0) {
    rec.needsReview = true;
  }
  next.skills[lessonId] = rec;
  if (faultCode && serious > 0) {
    const mapped = lessonForFault(faultCode);
    if (mapped) {
      next.lastFaultCode = faultCode;
      next.lastFaultLesson = mapped;
    }
  }
  return next;
}

const roundKey = (town, topicId) => town + ':' + topicId;
export const lastRound = (progress, town, topicId) => progress?.lastRounds?.[roundKey(town, topicId)] || [];
export function rememberRound(progress, town, topicId, ids) {
  return { ...progress, lastRounds: { ...progress.lastRounds, [roundKey(town, topicId)]: ids } };
}

export const lastTest = (progress, centre) => progress.lastTests[centre] || null;
export const rememberTest = (progress, centre, seed) => ({
  ...progress,
  lastTests: { ...progress.lastTests, [centre]: seed },
});

export function recordTopicRound(progress, topicId, results) {
  const count = (...states) => results.filter(({ state }) => states.includes(state)).length;
  const minor = count('nearly');
  const serious = results.length - minor - count('done');
  const { lastLessonId } = progress;
  return { ...recordLessonAttempt(progress, topicSkill(topicId), { completed: true, serious, minor }), lastLessonId };
}

export function recordExamOutcome(
  progress,
  { completed = false, verdict = 'fail', topFaultCode = null, topFaultSev = 2 },
) {
  if (!completed) return progress;
  const next = {
    ...progress,
    skills: { ...(progress?.skills || {}) },
  };
  next.examsTaken = (next.examsTaken || 0) + 1;
  if (verdict === 'pass') next.examsPassed = (next.examsPassed || 0) + 1;
  if (topFaultCode && (topFaultSev >= 2 || verdict !== 'pass')) {
    const mapped = lessonForFault(topFaultCode);
    if (mapped) {
      next.lastFaultCode = topFaultCode;
      next.lastFaultLesson = mapped;
      const prev = next.skills[mapped] || { attempts: 0, completed: 0, clean: 0, needsReview: false };
      next.skills[mapped] = { ...prev, needsReview: true };
    }
  }
  return next;
}

export function progressSummary(progress) {
  const items = LESSONS.map((l) => {
    const rec = progress?.skills?.[l.id];
    const status = skillStatus(progress, l.id);
    return {
      id: l.id,
      shortDe: l.shortDe,
      shortEn: l.shortEn,
      minutes: l.minutes,
      status,
      completed: (rec?.completed || 0) >= 1,
    };
  });
  const done = items.filter((i) => i.completed).length;
  const mastered = items.filter((i) => i.status === 'mastered').length;
  return {
    done,
    mastered,
    total: items.length,
    examsPassed: progress?.examsPassed || 0,
    ready: done === items.length && (progress?.examsPassed || 0) >= 2,
    items,
  };
}

export function nextOpenLesson(progress, afterId = null) {
  const open = (l) => !l.onboarding && l.id !== afterId && ['open', 'review'].includes(skillStatus(progress, l.id));
  const from = LESSONS.findIndex((l) => l.id === afterId) + 1;
  const next = [...LESSONS.slice(from), ...LESSONS.slice(0, from)].find(open);
  return next ? next.id : null;
}

export function nextAfterDrive({
  kind,
  lessonId = null,
  clean = false,
  verdict = 'fail',
  incomplete = false,
  topFault = null,
  progress = null,
  hasExamRoute = true,
  places = 0,
  round = null,
  canGoOn = false,
}) {
  const lesson = (id) => 'lesson:' + id;
  const exam = hasExamRoute ? 'exam' : 'choose';
  const faultLesson = lessonForFault(topFault);
  if (kind === 'again') {
    const more = round.at + 1 < round.of ? 'again:' + (round.at + 1) : null;
    if (round.topic) {
      const retry = 'again:' + round.at;
      return more ? { main: more, second: retry } : { main: 'topic:' + round.topic, second: clean ? 'choose' : retry };
    }
    if (!clean) return { main: 'again:' + round.at, second: more || 'result' };
    return { main: more || exam, second: 'result' };
  }
  if (kind === 'junction') return { main: 'retry', second: 'choose' };
  if (kind === 'lesson') {
    const intro = LESSON_BY_ID[lessonId]?.onboarding;
    if (!clean) return { main: 'retry', second: intro ? 'roam' : 'choose' };
    if (intro)
      return progress?.hintsFirst && hasExamRoute ? { main: 'hints', second: 'roam' } : { main: 'roam', second: exam };
    const next = nextOpenLesson(progress, lessonId);
    if (next) return { main: lesson(next), second: exam };
    return hasExamRoute ? { main: 'exam', second: 'choose' } : { main: 'choose', second: 'retry' };
  }
  if (kind === 'exam') {
    if (canGoOn) return { main: 'driveOn', second: places ? 'again:0' : 'exam' };
    if (!incomplete && verdict !== 'pass' && places) return { main: 'again:0', second: 'exam' };
    if (!incomplete && verdict !== 'pass' && faultLesson) return { main: lesson(faultLesson), second: 'exam' };
    return { main: 'exam', second: places ? 'again:0' : 'same' };
  }
  if (places) return { main: 'continue', second: 'again:0' };
  return { main: 'continue', second: faultLesson ? lesson(faultLesson) : exam };
}
