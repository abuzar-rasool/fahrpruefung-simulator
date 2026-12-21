import { FAULT_TO_LESSON, LESSONS, LESSON_BY_ID } from '../data/lessons.js';

const STORAGE_KEY = 'fahrsimLearn';
const VERSION = 1;

export function defaultProgress() {
  return {
    v: VERSION,
    skills: {},
    examsPassed: 0,
    examsTaken: 0,
    lastFaultCode: null,
    lastFaultLesson: null,
    lastLessonId: null,
    camUpsellDismissed: false,
  };
}

export function loadProgress() {
  const base = defaultProgress();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      if (raw.skills && typeof raw.skills === 'object') base.skills = { ...raw.skills };
      base.examsPassed = Number(raw.examsPassed) || 0;
      base.examsTaken = Number(raw.examsTaken) || 0;
      base.lastFaultCode = typeof raw.lastFaultCode === 'string' ? raw.lastFaultCode : null;
      base.lastFaultLesson = typeof raw.lastFaultLesson === 'string' ? raw.lastFaultLesson : null;
      base.lastLessonId = typeof raw.lastLessonId === 'string' ? raw.lastLessonId : null;
      base.camUpsellDismissed = !!raw.camUpsellDismissed;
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
  if (FAULT_TO_LESSON[code]) return FAULT_TO_LESSON[code];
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
    if (serious === 0 || lesson?.unfail) {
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

export function recommendNext(progress, { hasExamRoute = true } = {}) {
  const summary = progressSummary(progress);
  const first = LESSONS[0];
  if (summary.done === 0 && (!progress?.skills?.[first.id] || progress.skills[first.id].completed === 0)) {
    return {
      kind: 'lesson',
      lessonId: first.id,
      kicker: ['1 Min · ohne Vorkenntnisse', '1 min · no prior experience'],
      title: ['Erste Fahrt starten', 'Start your first drive'],
      sub: [first.subDe, first.subEn],
      minutes: first.minutes,
      reason: 'first',
    };
  }
  const reviewItem = summary.items.find((i) => i.status === 'review');
  if (reviewItem) {
    const lesson = LESSON_BY_ID[reviewItem.id];
    return {
      kind: 'lesson',
      lessonId: lesson.id,
      kicker: ['Gezielt verbessern', 'Targeted practice'],
      title: [lesson.de + ' üben', 'Practise: ' + lesson.en],
      sub: [lesson.minutes + ' Min · ' + lesson.subDe, lesson.minutes + ' min · ' + lesson.subEn],
      minutes: lesson.minutes,
      reason: 'review',
    };
  }
  const nextOpen = summary.items.find((i) => i.status === 'open');
  if (nextOpen) {
    const lesson = LESSON_BY_ID[nextOpen.id];
    const stepNum = Math.min(summary.total, summary.done + 1);
    return {
      kind: 'lesson',
      lessonId: lesson.id,
      kicker: ['Schritt ' + stepNum + ' von ' + summary.total, 'Step ' + stepNum + ' of ' + summary.total],
      title: ['Weiter: ' + lesson.de, 'Next: ' + lesson.en],
      sub: [lesson.minutes + ' Min · ' + lesson.subDe, lesson.minutes + ' min · ' + lesson.subEn],
      minutes: lesson.minutes,
      reason: 'next',
    };
  }
  if (hasExamRoute) {
    return {
      kind: 'exam',
      lessonId: null,
      kicker: summary.ready
        ? ['Prüfungsreif', 'Test ready']
        : ['Alle Grundlagen geschafft', 'All foundations completed'],
      title: ['Probeprüfung starten', 'Start mock test'],
      sub: [
        'Vollständige Prüfungsstrecke ohne Navi – wie beim TÜV',
        'Full test route without sat-nav – just like the real exam',
      ],
      minutes: 25,
      reason: 'exam',
    };
  }
  const toMaster = summary.items.find((i) => i.status !== 'mastered') || summary.items[summary.items.length - 1];
  const lesson = LESSON_BY_ID[toMaster.id];
  return {
    kind: 'lesson',
    lessonId: lesson.id,
    kicker: ['Stadttraining vertiefen', 'City training'],
    title: ['Festigen: ' + lesson.de, 'Master: ' + lesson.en],
    sub: [lesson.minutes + ' Min · ' + lesson.subDe, lesson.minutes + ' min · ' + lesson.subEn],
    minutes: lesson.minutes,
    reason: 'master',
  };
}
