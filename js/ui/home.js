import { busEmit } from '../core/events.js';
import { EXAM } from '../core/exam-route.js';
import { isOnboardingDone, loadProgress, saveProgress, skipOnboarding } from '../core/learning.js';
import { LESSONS, LESSON_BY_ID } from '../data/lessons.js';
import { APP } from './actions.js';
import { $, bi } from './dom.js';
import { placeIn } from './places.js';
import { placeHasExam, townChoice } from './seedui.js';
import { NB } from './verdict.js';

const INTRO = {
  title: ['Zuerst das Auto kennenlernen', 'First, get to know the car'],
  text: [
    `2${NB}Minuten auf einer ruhigen Straße: Gas, Lenkung, Blinker, Schulterblick, Bremse.`,
    `2${NB}minutes on a quiet road: throttle, steering, signals, shoulder check, brake.`,
  ],
  main: ['Einführung starten', 'Start the intro'],
};
const ROAM = {
  title: ['Frei fahren', 'Free roam'],
  text: [
    'Du wählst auf der Karte, wo du startest und in welche Richtung. Den Weg bestimmst du. Fehler siehst du sofort.',
    'Choose on the map where you start and which way you face. The route is up to you. You see mistakes straight away.',
  ],
  main: ['Startort wählen', 'Choose where to start'],
};

function examNote(hasExam, where) {
  const minutes = EXAM.max / 60;
  return hasExam
    ? [
        `Bis zu ${minutes}${NB}Minuten ${where[0]}, der Prüfer sagt den Weg an`,
        `Up to ${minutes}${NB}minutes ${where[1]}, the examiner gives directions`,
      ]
    : null;
}

function lastFaultLesson(progress) {
  const last = LESSON_BY_ID[progress.lastFaultLesson];
  return last
    ? {
        id: last.id,
        title: [last.de + ' üben', 'Practise: ' + last.en],
        note: [`Letzter Fehler · ${last.minutes}${NB}Min`, `Last fault · ${last.minutes}${NB}min`],
      }
    : null;
}

export function homeView(progress, { hasExam = true, where = ['', ''] } = {}) {
  const exam = examNote(hasExam, where);
  if (!isOnboardingDone(progress))
    return { ...INTRO, kind: 'lesson', lessonId: LESSONS[0].id, roam: true, exam, lesson: null, practice: false };
  return { ...ROAM, kind: 'roam', lessonId: '', roam: false, exam, lesson: lastFaultLesson(progress), practice: true };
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
  $('bRoam').hidden = !view.roam;
  $('bExam').hidden = !view.exam;
  if (view.exam) say('homeExamN', view.exam);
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

function startExam() {
  busEmit('modeSelected', 'exam');
  APP.startDrive('exam');
}

function startMain() {
  const { mode, kind, lesson } = $('bContinue').dataset;
  if (mode === 'demo') {
    busEmit('modeSelected', 'demo');
    APP.startDrive('demo');
  } else if (kind === 'lesson') startLesson(lesson);
  else APP.openFreePicker();
}

export function bindHome(focusMenu) {
  $('bContinue').addEventListener('click', startMain);
  $('bRoam').addEventListener('click', () => APP.openFreePicker());
  $('bExam').addEventListener('click', startExam);
  $('bLesson').addEventListener('click', () => startLesson($('bLesson').dataset.lesson));
  $('bPractice').addEventListener('click', () => APP.openFreePicker({ practise: true }));
  $('bSkipOnboard').addEventListener('click', () => {
    saveProgress(skipOnboarding(loadProgress()));
    refreshHome();
    focusMenu();
  });
}
