import { busEmit } from '../core/events.js';
import { EXAM } from '../core/exam-route.js';
import { realTown } from '../core/map.js';
import { SIM } from '../core/state.js';
import { isOnboardingDone, loadProgress, saveProgress, skipOnboarding } from '../core/learning.js';
import { LESSONS, LESSON_BY_ID } from '../data/lessons.js';
import { APP } from './actions.js';
import { citiesFor } from './area-map.js';
import { camInUse } from './camrules.js';
import { $, bi, tx } from './dom.js';
import { chosenName } from './seedui.js';
import { NB } from './verdict.js';

const FIRST_VISIT = {
  title: ['Deine erste Fahrt', 'Your first drive'],
  text: [
    `2${NB}Minuten auf einer leeren Straße: richtig anfahren, lenken, bremsen, blinken, abbiegen.`,
    `2${NB}minutes on an empty road: set off correctly, steer, brake, signal, turn.`,
  ],
};
const CHOOSE = { title: ['Wie möchtest du fahren?', 'How do you want to drive?'], text: null };
export function roamNote() {
  const ready = citiesFor('roam').length;
  return [
    `${ready}${NB}Städte zur Wahl. Du fährst, wohin du willst.`,
    `${ready}${NB}cities to choose from. Drive wherever you like.`,
  ];
}
export const EXAM_NOTE = [
  `Du wählst die Stadt, der Prüfer sagt den Weg an. Bis zu ${EXAM.max / 60}${NB}Min.`,
  `Pick a city and follow the examiner. Up to ${EXAM.max / 60}${NB}min.`,
];
export const PRACTICE_NOTE = ['Situation wählen', 'Choose a situation'];

export const cityButtonLabel = (de, en) => tx(`Stadt wechseln, jetzt ${de}`, `Change city, now ${en}`);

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

export function homeView(progress) {
  const known = isOnboardingDone(progress);
  return {
    ...(known ? CHOOSE : FIRST_VISIT),
    intro: !known,
    town: chosenName(),
    roam: roamNote(),
    exam: EXAM_NOTE,
    practice: known ? PRACTICE_NOTE : null,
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
  const view = homeView(loadProgress());
  const [de, en] = view.town;
  $('townName').innerHTML = bi(de, en);
  $('bTown').setAttribute('aria-label', cityButtonLabel(de, en));
  say('homeT', view.title);
  say('homeD', view.text);
  show('homeIntro', view.intro);
  say('homeRoamN', view.roam);
  say('homeExamN', view.exam);
  show('bPractice', view.practice);
  say('homePracticeN', view.practice);
  show('bLesson', view.lesson);
  show('bHomeCam', !camInUse(SIM.opt));
  show('menuOsm', !!realTown());
  if (!view.lesson) return;
  $('bLesson').dataset.lesson = view.lesson.id;
  say('homeLessonT', view.lesson.title);
  say('homeLessonN', view.lesson.note);
}

function startLesson(id) {
  busEmit('modeSelected', 'lesson');
  APP.startLesson(id);
}

export function bindHome(focusMenu) {
  $('bContinue').addEventListener('click', () => {
    busEmit('firstDrive', 'started');
    startLesson(LESSONS[0].id);
  });
  $('bTown').addEventListener('click', () => APP.openStart('city'));
  $('bRoam').addEventListener('click', () => APP.openStart('roam'));
  $('bExam').addEventListener('click', () => APP.openStart('exam'));
  $('bLesson').addEventListener('click', () => startLesson($('bLesson').dataset.lesson));
  $('bPractice').addEventListener('click', () => APP.openPractice());
  $('bSkipOnboard').addEventListener('click', () => {
    busEmit('firstDrive', 'skipped');
    saveProgress(skipOnboarding(loadProgress()));
    refreshHome();
    focusMenu();
  });
}
