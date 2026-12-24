import { TOPIC_BY_ID } from '../data/topics.js';
import { faultTitle } from './faulttitles.js';
import { junctionVerdict } from './junction-practice.js';

export const NB = '\u00a0';
export const SHORT_DRIVE_M = 300;

export const JUDGE_TITLE = ['So werten wir', 'How we judge'];
export const JUDGE_RULE = [
  'Bestanden: kein schwerer Fehler und höchstens 6 leichte. Knapp: 1 schwerer und höchstens 3 leichte. Sonst nicht bestanden. Das ist die Regel von Glowlane. In der echten Prüfung entscheidet der Prüfer.',
  'Passed: no serious fault and at most 6 minor. Borderline: 1 serious and at most 3 minor. Otherwise not passed. This is Glowlane’s rule. In the real test the examiner decides.',
];

const AREAS = {
  VB: ['Beobachtung', 'Observation'],
  FP: ['Position auf der Straße', 'Position on the road'],
  GA: ['Geschwindigkeit', 'Speed'],
  KO: ['Blinken und Verständigung', 'Signals and communication'],
  FB: ['Bedienung des Autos', 'Control of the car'],
};

const NO_FAULTS = ['Keine Fehler', 'No faults'];
const TOO_SHORT = ['Zu kurz gefahren', 'Drive was too short'];

export const SEVERITY_WORD = {
  1: ['Leichter Fehler', 'Minor fault'],
  2: ['Schwerer Fehler', 'Serious fault'],
  3: ['Prüfung wäre beendet', 'Test would end'],
};

const faultsDe = (n) => n + NB + 'Fehler';
const faultsEn = (n) => n + NB + (n === 1 ? 'fault' : 'faults');
const seriousDe = (n) => n + NB + (n === 1 ? 'schwerer' : 'schwere');
const minorDe = (n) => n + NB + (n === 1 ? 'leichter' : 'leichte');

export function clockText(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

export function countText(serious, minor) {
  const de = [];
  const en = [];
  if (serious) {
    de.push(seriousDe(serious));
    en.push(serious + NB + 'serious ' + (serious === 1 ? 'fault' : 'faults'));
  }
  if (minor) {
    de.push(minorDe(minor));
    en.push(minor + NB + 'minor ' + (minor === 1 ? 'fault' : 'faults'));
  }
  if (!de.length) return NO_FAULTS;
  return [de.join(', ') + ' Fehler', en.join(', ')];
}

export function rankFaults(faults) {
  const groups = new Map();
  for (const f of faults) {
    if (f.sev < 1) continue;
    const title = faultTitle(f).de;
    const g = groups.get(title);
    if (!g) groups.set(title, { fault: f, sev: f.sev, count: 1, t: f.t });
    else {
      g.count++;
      if (f.sev > g.sev) Object.assign(g, { fault: f, sev: f.sev, t: f.t });
    }
  }
  return [...groups.values()].sort((a, b) => b.sev - a.sev || b.count - a.count || a.t - b.t);
}

function examVerdict(s, incomplete, fatal) {
  if (incomplete)
    return {
      state: 'early',
      title: ['Vorzeitig beendet', 'Ended early'],
      reason: ['Diese Fahrt zählt nicht als Probeprüfung.', 'This drive does not count as a mock test.'],
    };
  if (s.verdict === 'fail') {
    const title = ['Nicht bestanden', 'Not passed'];
    if (s.fatal) {
      const name = fatal ? faultTitle(fatal) : { de: 'Zusammenstoß', en: 'Collision' };
      return {
        state: 'fail',
        title,
        reason: [
          name.de + '. In der echten Prüfung wäre die Fahrt hier zu Ende.',
          name.en + '. In the real test the drive would end here.',
        ],
      };
    }
    if (s.severe >= 2)
      return {
        state: 'fail',
        title,
        reason: [
          s.severe + NB + 'schwere Fehler. Ab 2 schweren Fehlern werten wir die Fahrt als nicht bestanden.',
          s.severe + NB + 'serious faults. From 2 serious faults we count the drive as not passed.',
        ],
      };
    if (s.severe === 1)
      return {
        state: 'fail',
        title,
        reason: [
          '1' + NB + 'schwerer und ' + s.light + NB + 'leichte Fehler sind zusammen zu viel.',
          '1' + NB + 'serious fault and ' + s.light + NB + 'minor faults are too many together.',
        ],
      };
    return {
      state: 'fail',
      title,
      reason: [
        s.light + NB + 'leichte Fehler. Bis zu 6 sind erlaubt.',
        s.light + NB + 'minor faults. Up to 6 are allowed.',
      ],
    };
  }
  if (s.verdict === 'border')
    return {
      state: 'border',
      title: ['Knapp', 'Borderline'],
      reason: [
        '1' + NB + 'schwerer Fehler. In der echten Prüfung kann das schon zu viel sein.',
        '1' + NB + 'serious fault. In the real test this can already be too much.',
      ],
    };
  return {
    state: 'pass',
    title: ['Bestanden', 'Passed'],
    reason: s.light
      ? ['Kein schwerer Fehler, ' + minorDe(s.light) + '.', 'No serious fault, ' + s.light + NB + 'minor.']
      : ['Keine Fehler.', 'No faults.'],
  };
}

function lessonVerdict(s, lesson, completed) {
  const n = s.light + s.severe + s.fatal;
  if (!completed)
    return {
      state: 'early',
      title: ['Vorzeitig beendet', 'Ended early'],
      reason: [lesson.de + ': noch nicht geschafft.', lesson.en + ': not finished yet.'],
    };
  if (lesson.onboarding) return { state: 'done', title: ['Geschafft', 'Done'], reason: [lesson.doneDe, lesson.doneEn] };
  if (!n)
    return {
      state: 'done',
      title: ['Geschafft', 'Done'],
      reason: [lesson.de + ': keine Fehler.', lesson.en + ': no faults.'],
    };
  return {
    state: 'nearly',
    title: ['Fast geschafft', 'Nearly there'],
    reason: [lesson.de + ': ' + faultsDe(n) + '.', lesson.en + ': ' + faultsEn(n) + '.'],
  };
}

function againVerdict(lesson, completed, repeated) {
  if (!completed)
    return {
      state: 'early',
      title: ['Vorzeitig beendet', 'Ended early'],
      reason: ['Fahr bis hinter die Stelle, dann zählt es.', 'Drive past the place, then it counts.'],
    };
  if (repeated)
    return {
      state: 'nearly',
      title: ['Noch nicht', 'Not yet'],
      reason: [lesson.aboutDe + ': wieder passiert.', lesson.aboutEn + ': it happened again.'],
    };
  return {
    state: 'done',
    title: ['Diesmal richtig', 'Right this time'],
    reason: [lesson.aboutDe + ': nicht mehr passiert.', lesson.aboutEn + ': did not happen again.'],
  };
}

const PLACE_TITLE = {
  done: ['Geschafft', 'Done'],
  nearly: ['Fast geschafft', 'Nearly there'],
  early: ['Vorzeitig beendet', 'Ended early'],
  other: ['Noch nicht', 'Not yet'],
};
const NOT_DONE = {
  late: ['Zu spät in der richtigen Spur', 'Too late for the right lane'],
  way: ['Einen anderen Weg gefahren', 'Took another way'],
  missed: ['Ausfahrt verpasst', 'Missed the exit'],
  task: ['Die Aufgabe kam nicht zustande', 'The task could not take place'],
  open: ['Nicht zu Ende gefahren', 'Not driven to the end'],
};

function placeProblem({ state, fault }, { kind, task }) {
  if (fault && (state === 'fault' || state === 'nearly')) {
    const { de, en } = faultTitle(fault);
    return [de, en];
  }
  if (state === 'way' && (kind === 'leave' || kind === 'through')) return NOT_DONE.missed;
  return NOT_DONE[state === 'open' && task ? 'task' : state];
}

export function placeOutcome(result, place) {
  return result.state === 'done' ? ['geschafft', 'done'] : placeProblem(result, place);
}

export function topicVerdict({ topic, place }, result, endedEarly = false) {
  const { state } = result;
  if (state === 'done') {
    const { goodDe, goodEn } = TOPIC_BY_ID[topic];
    return { state, title: PLACE_TITLE.done, reason: [goodDe, goodEn] };
  }
  const early = state === 'open' && endedEarly;
  const [de, en] = placeProblem(result, place);
  return {
    state: early ? 'early' : 'nearly',
    title: PLACE_TITLE[early ? 'early' : state] || PLACE_TITLE.other,
    reason: early
      ? ['Fahr bis hinter die Stelle, dann zählt es.', 'Drive past the place, then it counts.']
      : [de + '.', en + '.'],
  };
}

function freeVerdict(s) {
  const title = ['Deine Fahrt', 'Your drive'];
  const n = s.light + s.severe + s.fatal;
  if (!n && s.dist < SHORT_DRIVE_M)
    return {
      state: 'free',
      title,
      reason: ['Zu kurz gefahren für eine Auswertung.', 'The drive was too short to judge.'],
    };
  const minutes = Math.max(1, Math.round(s.time / 60));
  return {
    state: 'free',
    title,
    reason: [
      faultsDe(n) + ' in ' + minutes + NB + (minutes === 1 ? 'Minute' : 'Minuten') + '.',
      faultsEn(n) + ' in ' + minutes + NB + (minutes === 1 ? 'minute' : 'minutes') + '.',
    ],
  };
}

export function driveVerdict({
  kind,
  summary,
  lesson = null,
  completed = false,
  incomplete = false,
  fatal = null,
  repeated = false,
  scene = null,
}) {
  if (kind === 'again') return againVerdict(lesson, completed && !fatal, repeated);
  if (kind === 'exam') return examVerdict(summary, incomplete, fatal);
  if (kind === 'junction') return junctionVerdict(scene, summary);
  if (kind === 'lesson') return lessonVerdict(summary, lesson, completed);
  return freeVerdict(summary);
}

export function areaResults(faults, { dist, incomplete = false }) {
  const short = incomplete || dist < SHORT_DRIVE_M;
  return Object.entries(AREAS).map(([id, name]) => {
    const own = faults.filter((f) => f.cat === id && f.sev > 0);
    const serious = own.filter((f) => f.sev > 1).length;
    const text = own.length || !short ? countText(serious, own.length - serious) : TOO_SHORT;
    return { id, name, text };
  });
}
