import { busEmit } from '../core/events.js';
import { EXAM } from '../core/exam-route.js';
import { isOnboardingDone, loadProgress, saveProgress, skipOnboarding } from '../core/learning.js';
import { LESSONS, LESSON_BY_ID } from '../data/lessons.js';
import { APP } from './actions.js';
import { cameraOffered } from './camera-offer.js';
import { $, bi } from './dom.js';
import { placeIn } from './places.js';
import { placeHasExam, townChoice } from './seedui.js';
import { NB } from './verdict.js';

const FIRST_VISIT = {
  title: ['Zuerst das Auto kennenlernen', 'First, get to know the car'],
  text: [
    `2${NB}Minuten auf einer ruhigen Straße, eins nach dem anderen: Gas, Lenkung, Bremse, Blinker, Abbiegen.`,
    `2${NB}minutes on a quiet road, one thing at a time: gas, steering, brake, signals, turning.`,
  ],
};
const CHOOSE = { title: ['Wie möchtest du fahren?', 'How do you want to drive?'], text: null };
export const ROAM_NOTE = [
  'Du wählst den Start auf der Karte und fährst, wohin du willst.',
  'Pick a start on the map and drive wherever you like.',
];

export function examNote(where) {
  const minutes = EXAM.max / 60;
  return [
    `Bis zu ${minutes}${NB}Min ${where[0]}. Der Prüfer sagt den Weg an.`,
    `Up to ${minutes}${NB}min ${where[1]}. The examiner gives directions.`,
  ];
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
  const known = isOnboardingDone(progress);
  return {
    ...(known ? CHOOSE : FIRST_VISIT),
    intro: !known,
    roam: ROAM_NOTE,
    exam: hasExam ? examNote(where) : null,
    practice: known,
    lesson: known ? lastFaultLesson(progress) : null,
  };
}

function show(id, on) {
  $(id).hidden = !on;
}

function say(id, text) {
  show(id, text);
  if (text) $(id).innerHTML = bi(text[0], text[1]);
}

export function refreshHome() {
  const place = townChoice();
  const view = homeView(loadProgress(), { hasExam: placeHasExam(place), where: placeIn(place) });
  say('homeT', view.title);
  say('homeD', view.text);
  show('homeIntro', view.intro);
  say('homeRoamN', view.roam);
  say('homeExamN', view.exam);
  show('bExam', view.exam);
  show('bPractice', view.practice);
  show('bLesson', view.lesson);
  show('bHomeCam', cameraOffered());
  if (!view.lesson) return;
  $('bLesson').dataset.lesson = view.lesson.id;
  say('homeLessonT', view.lesson.title);
  say('homeLessonN', view.lesson.note);
}

function startLesson(id) {
  busEmit('modeSelected', 'lesson');
  APP.startLesson(id);
}

function startExam() {
  busEmit('modeSelected', 'exam');
  APP.startDrive('exam');
}

export function bindHome(focusMenu) {
  $('bContinue').addEventListener('click', () => startLesson(LESSONS[0].id));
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
