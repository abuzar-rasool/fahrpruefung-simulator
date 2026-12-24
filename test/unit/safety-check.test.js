import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../../js/core/util.js';
import { SAFETY_QUESTIONS } from '../../js/data/safety-check.js';
import { drawQuestions } from '../../js/ui/safety-check.js';

test('every question of the safety check is complete in German and English', () => {
  assert.ok(SAFETY_QUESTIONS.length >= 8);
  assert.equal(new Set(SAFETY_QUESTIONS.map(({ id }) => id)).size, SAFETY_QUESTIONS.length);
  for (const { id, about, ask, right, wrong, why } of SAFETY_QUESTIONS) {
    assert.equal(wrong.length, 2, id);
    for (const text of [about, ask, right, why, ...wrong]) {
      assert.equal(text.length, 2, id);
      assert.ok(
        text.every((q) => q.trim() === q && q),
        id,
      );
    }
    assert.ok(
      ask.every((q) => q.endsWith('?')),
      id,
    );
    for (const lang of [0, 1]) assert.equal(new Set([right, ...wrong].map((text) => text[lang])).size, 3, id);
  }
});

test('a safety check has two questions about different things, each with one right answer in any place', () => {
  const places = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const questions = drawQuestions(mulberry32(seed));
    assert.equal(questions.length, 2);
    assert.notEqual(questions[0].about[0], questions[1].about[0]);
    for (const { options, right } of questions) {
      assert.deepEqual(
        options.filter((option) => option.right).map(({ text }) => text),
        [right],
      );
      places.add(options.findIndex((option) => option.right));
    }
  }
  assert.deepEqual([...places].sort(), [0, 1, 2]);
});

test('the next safety check asks other questions than the last one', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const last = drawQuestions(mulberry32(seed)).map(({ id }) => id);
    const next = drawQuestions(mulberry32(seed + 100), last).map(({ id }) => id);
    assert.deepEqual(
      next.filter((id) => last.includes(id)),
      [],
    );
  }
});
