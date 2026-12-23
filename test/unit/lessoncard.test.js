import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, LESSON_BY_ID } from '../../js/data/lessons.js';
import { ACTIONS } from '../../js/input/controls.js';
import { INTRO_STEPS } from '../../js/sim/intro-run.js';
import { ICONS } from '../../js/ui/icons.js';
import { introAction, introCard } from '../../js/ui/intro-text.js';
import { LESSON_RUN, lessonAction, lessonCard } from '../../js/ui/lesson-run.js';
import { useTown } from '../helpers/district.js';
import { learnIntro } from '../helpers/intro-learner.js';

const run = (id, more = {}) => ({ ...LESSON_RUN, lesson: LESSON_BY_ID[id], done: false, ...more });

test('every lesson has a short goal in both languages', () => {
  for (const l of LESSONS.filter(({ onboarding }) => !onboarding)) {
    const card = lessonCard(run(l.id));
    for (const t of [card.de, card.en]) assert.ok(t && t.length <= 32, l.id + ': ' + t);
  }
});

const PLAYERS = [
  { delay: 0.25, tap: 0.2 },
  { delay: 0.7, tap: 0.4 },
  { ignores: ['turn:indL'], seconds: 70 },
  { ignores: ['turn:shL'], seconds: 70 },
];

test('the intro names one goal and one key at a time, short and in both languages', () => {
  useTown('offenbach');
  const intro = run('first-drive');
  const goals = new Set();
  const steps = new Set();
  for (const player of PLAYERS)
    learnIntro({
      ...player,
      each: () => {
        const card = lessonCard(intro);
        const prompt = lessonAction(intro);
        const seen = [card.de, card.subDe, prompt?.id].join();
        steps.add(card.subDe);
        if (goals.has(seen)) return;
        goals.add(seen);
        for (const t of [card.de, card.en]) assert.ok(t && t.length <= 32, t);
        assert.ok(card.arrow || ICONS[card.icon], card.de);
        assert.ok(card.stays, 'the card stays large');
        if (!prompt) return;
        for (const t of [prompt.de, prompt.en]) assert.ok(t.split(' ').length <= 3, t);
        assert.ok(ICONS[prompt.icon], prompt.icon);
        assert.equal(prompt.keys.length, 1);
        assert.ok(
          ACTIONS.some(({ id }) => id === prompt.keys[0]),
          prompt.id,
        );
      },
    });
  for (let n = 1; n <= INTRO_STEPS; n++) assert.ok(steps.has(`Schritt ${n} von ${INTRO_STEPS}`), 'step ' + n);
  for (const text of ['Schritt 2 von 6 · noch 10 m', 'Schritt 4 von 6 · noch 1 s', 'Das Auto wartet auf dich'])
    assert.ok(steps.has(text), text);
});

test('a failed try is explained in a few words, and mouse or gamepad players are not told to tap', () => {
  const again = (why, keys) => introCard({ task: 'turn', step: 6, steps: 6, room: 40, again: { why }, keys }).en;
  assert.equal(again('steer', true), 'Again, with steering help');
  assert.equal(again('steer', false), 'Again, take your time');
  assert.equal(again('room', true), 'Carry on from here');
  assert.equal(again('signal', true), 'Again: signal, shoulder check');
  assert.equal(again('junction', true), 'Turn left', 'being moved back for more room is no failed try');
  assert.equal(introAction({ cue: 'left', keys: true }).en, 'Tap briefly');
  assert.equal(introAction({ cue: 'left', keys: false }).en, 'Steer gently');
});

test('pulling out has three steps, then the metres that are left', () => {
  assert.equal(lessonCard(run('pull-out')).subDe, 'Schritt 1 von 3');
  assert.equal(lessonCard(run('pull-out', { sawInd: true })).subDe, 'Schritt 2 von 3');
  assert.equal(lessonCard(run('pull-out', { sawInd: true, sawLook: true })).subDe, 'Schritt 3 von 3');
  const away = run('pull-out', { sawInd: true, sawLook: true, moved: true });
  assert.equal(lessonCard(away, 20).subEn, '80 m to go');
});
