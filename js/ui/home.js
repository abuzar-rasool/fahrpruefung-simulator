import { busEmit } from '../core/events.js';
import { isOnboardingDone, loadProgress, recommendNext, saveProgress, skipOnboarding } from '../core/learning.js';
import { LESSON_BY_ID } from '../data/lessons.js';
import { APP } from './actions.js';
import { $, bi } from './dom.js';
import { placeIn } from './places.js';
import { placeHasExam, townChoice } from './seedui.js';
import { NB } from './verdict.js';

const NEW_LEARNER = {
  title: ['Zuerst das Auto kennenlernen', 'First, get to know the car'],
  text: [
    `2${NB}Minuten auf einer ruhigen Straße: Gas, Lenkung, Blinker, Schulterblick, Bremse.`,
    `2${NB}minutes on a quiet road: throttle, steering, signals, shoulder check, brake.`,
  ],
  main: ['Einführung starten', 'Start the intro'],
};

export function homeView(progress, { hasExam = true, where = ['', ''] } = {}) {
  const next = recommendNext(progress, { hasExamRoute: hasExam });
  if (next.kind === 'lesson')
    return { ...NEW_LEARNER, kind: 'lesson', lessonId: next.lessonId, lesson: null, practice: false };
  const last = LESSON_BY_ID[progress.lastFaultLesson];
  const lesson = last
    ? {
        id: last.id,
        title: [last.de + ' üben', 'Practise: ' + last.en],
        note: [`Letzter Fehler · ${last.minutes}${NB}Min`, `Last fault · ${last.minutes}${NB}min`],
      }
    : null;
  if (next.kind === 'exam')
    return {
      kind: 'exam',
      lessonId: '',
      title: ['Probeprüfung', 'Mock test'],
      text: [
        `Bis zu 20${NB}Minuten ${where[0]}. Der Prüfer sagt den Weg an. Am Ende siehst du, was gut war und was fehlt.`,
        `Up to 20${NB}minutes ${where[1]}. The examiner gives directions. At the end you see what went well and what is missing.`,
      ],
      main: ['Probeprüfung starten', 'Start mock test'],
      lesson,
      practice: true,
    };
  const place = where.map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return {
    kind: 'practice',
    lessonId: '',
    title: ['Üben', 'Practise'],
    text: [`${place[0]} gibt es noch keine Probeprüfung.`, `There is no mock test ${where[1]} yet.`],
    main: ['Übung wählen', 'Choose an exercise'],
    lesson,
    practice: false,
  };
}

const say = (id, text) => ($(id).innerHTML = bi(text[0], text[1]));

export function refreshHome() {
  const progress = loadProgress();
  const place = townChoice();
  const view = homeView(progress, { hasExam: placeHasExam(place), where: placeIn(place) });
  const main = $('bContinue');
  main.dataset.kind = view.kind;
  main.dataset.lesson = view.lessonId;
  say('bContinue', view.main);
  say('homeT', view.title);
  say('homeD', view.text);
  $('bSkipOnboard').hidden = isOnboardingDone(progress);
  $('bLesson').hidden = !view.lesson;
  if (view.lesson) {
    $('bLesson').dataset.lesson = view.lesson.id;
    say('homeLessonT', view.lesson.title);
    say('homeLessonN', view.lesson.note);
  }
  $('bPractice').hidden = !view.practice;
}

function startLesson(id) {
  busEmit('modeSelected', 'lesson');
  APP.startLesson(id);
}

function startMain() {
  const { mode, kind, lesson } = $('bContinue').dataset;
  if (mode === 'demo') {
    busEmit('modeSelected', 'demo');
    APP.startDrive('demo');
  } else if (kind === 'lesson') startLesson(lesson);
  else if (kind === 'practice') APP.openFreePicker();
  else {
    busEmit('modeSelected', 'exam');
    APP.startDrive('exam');
  }
}

export function bindHome(focusMenu) {
  $('bContinue').addEventListener('click', startMain);
  $('bLesson').addEventListener('click', () => startLesson($('bLesson').dataset.lesson));
  $('bPractice').addEventListener('click', () => APP.openFreePicker());
  $('bSkipOnboard').addEventListener('click', () => {
    saveProgress(skipOnboarding(loadProgress()));
    refreshHome();
    focusMenu();
  });
}
