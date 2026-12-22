import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, LESSON_BY_ID } from '../../js/data/lessons.js';
import { ICONS } from '../../js/ui/icons.js';
import { LESSON_RUN, lessonAction, lessonCard } from '../../js/ui/lesson-run.js';

const run = (id, more = {}) => ({ ...LESSON_RUN, lesson: LESSON_BY_ID[id], phase: 'start', done: false, ...more });

test('every lesson has a short goal in both languages', () => {
  for (const l of LESSONS) {
    const card = lessonCard(run(l.id));
    for (const t of [card.de, card.en]) assert.ok(t && t.length <= 32, l.id + ': ' + t);
  }
});

test('the first lesson counts its steps and names one action at a time', () => {
  assert.equal(lessonCard(run('first-drive')).subDe, 'Schritt 1 von 5');
  assert.equal(lessonCard(run('first-drive', { phase: 'ind' })).subEn, 'Step 3 of 5');
  assert.equal(lessonAction(run('first-drive')).de, 'Gas geben');
  assert.equal(lessonAction(run('first-drive', { phase: 'steer' })).de, 'Links lenken');
  assert.equal(lessonAction(run('first-drive', { phase: 'steer', steerL: true })).de, 'Rechts lenken');
  assert.equal(lessonAction(run('first-drive', { phase: 'ind', indL: true })).en, 'Signal right');
  assert.equal(lessonAction(run('first-drive', { phase: 'brake' })).keys[0], 'brake');
  assert.equal(lessonAction(run('first-drive', { done: true })), null);
});

test('every lesson action has at most three words and a known icon', () => {
  for (const phase of ['start', 'steer', 'ind', 'look', 'brake']) {
    const p = lessonAction(run('first-drive', { phase }));
    for (const t of [p.de, p.en]) assert.ok(t.split(' ').length <= 3, t);
    assert.ok(ICONS[p.icon], p.icon);
  }
});

test('pulling out has three steps, then the metres that are left', () => {
  assert.equal(lessonCard(run('pull-out')).subDe, 'Schritt 1 von 3');
  assert.equal(lessonCard(run('pull-out', { sawInd: true })).subDe, 'Schritt 2 von 3');
  assert.equal(lessonCard(run('pull-out', { sawInd: true, sawLook: true })).subDe, 'Schritt 3 von 3');
  const away = run('pull-out', { sawInd: true, sawLook: true, moved: true });
  assert.equal(lessonCard(away, 20).subEn, '80 m to go');
});
