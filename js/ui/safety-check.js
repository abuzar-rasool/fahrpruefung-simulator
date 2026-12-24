import { SAFETY_QUESTIONS } from '../data/safety-check.js';
import { closeDialog, openDialog } from './dialog.js';
import { $, $$, bi } from './dom.js';
import { uiSfx } from '../audio/uisfx.js';

const ASKED = 2;
const BEHIND = ['menu', 'pause', 'report'];
const CHECK = { go: null, questions: [], at: 0, last: [], behind: [] };

function shuffled(list, roll) {
  const rest = [...list];
  return list.map(() => rest.splice(Math.floor(roll() * rest.length), 1)[0]);
}

export function drawQuestions(roll, last = []) {
  const fresh = SAFETY_QUESTIONS.filter(({ id }) => !last.includes(id));
  const drawn = [];
  for (const question of shuffled(fresh, roll))
    if (drawn.length < ASKED && !drawn.some(({ about }) => about[0] === question.about[0])) drawn.push(question);
  return drawn.map((question) => ({
    ...question,
    options: shuffled([question.right, ...question.wrong], roll).map((text) => ({
      text,
      right: text === question.right,
    })),
  }));
}

const skipped = () => navigator.webdriver && !/[?&]safety\b/.test(location.search);

function say(id, [de, en]) {
  $(id).innerHTML = bi(de, en);
}

function showQuestion() {
  const { about, ask, options } = CHECK.questions[CHECK.at];
  const of = CHECK.questions.length;
  say('safetyTag', [
    `Frage ${CHECK.at + 1} von ${of} · ${about[0]}`,
    `Question ${CHECK.at + 1} of ${of} · ${about[1]}`,
  ]);
  say('safetyT', ask);
  $('safetyList').innerHTML = options
    .map(
      ({ text }, i) =>
        `<button class="listRow" type="button" data-option="${i}"><span class="ml"><strong>${bi(text[0], text[1])}</strong></span><small></small></button>`,
    )
    .join('');
  $('safetyWhy').innerHTML = '';
  $('bSafetyNext').hidden = true;
  $('bSafetySkip').hidden = false;
}

function answer(chosen) {
  const { options, why } = CHECK.questions[CHECK.at];
  for (const [i, row] of $$('#safetyList .listRow').entries()) {
    row.disabled = true;
    if (options[i].right) row.dataset.result = 'right';
    else if (i === chosen) row.dataset.result = 'wrong';
    const mark = options[i].right ? ['Richtig', 'Correct'] : i === chosen ? ['Falsch', 'Wrong'] : null;
    if (mark) row.querySelector('small').innerHTML = bi(mark[0], mark[1]);
  }
  uiSfx(options[chosen].right ? 'confirm' : 'back');
  say('safetyWhy', why);
  const more = CHECK.at + 1 < CHECK.questions.length;
  say('bSafetyNext', more ? ['Nächste Frage', 'Next question'] : ['Losfahren', 'Start the drive']);
  $('bSafetySkip').hidden = !more;
  $('bSafetyNext').hidden = false;
  $('bSafetyNext').focus({ preventScroll: true });
}

function close() {
  const { go } = CHECK;
  CHECK.go = null;
  for (const id of CHECK.behind) $(id).hidden = false;
  closeDialog($('safety'));
  return go;
}

function next() {
  CHECK.at++;
  if (CHECK.at >= CHECK.questions.length) {
    close()();
    return;
  }
  showQuestion();
  $('safetyT').focus({ preventScroll: true });
}

export function safetyCheck(go) {
  if (skipped()) {
    go();
    return;
  }
  CHECK.go = go;
  CHECK.at = 0;
  CHECK.questions = drawQuestions(Math.random, CHECK.last);
  CHECK.last = CHECK.questions.map(({ id }) => id);
  showQuestion();
  openDialog($('safety'), $('safetyT'));
  CHECK.behind = BEHIND.filter((id) => !$(id).hidden);
  for (const id of CHECK.behind) $(id).hidden = true;
}

export function bindSafetyCheck() {
  $('safetyList').addEventListener('click', (ev) => {
    const row = ev.target instanceof Element && ev.target.closest('[data-option]');
    if (row instanceof HTMLElement) answer(Number(row.dataset.option));
  });
  $('bSafetyNext').addEventListener('click', next);
  $('bSafetySkip').addEventListener('click', () => close()());
  $('bSafetyBack').addEventListener('click', close);
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && CHECK.go) close();
  });
}
