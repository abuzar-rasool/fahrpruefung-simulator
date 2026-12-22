import test from 'node:test';
import assert from 'node:assert/strict';
import { EX, exSummary } from '../../js/sim/examiner.js';
import { exam } from '../helpers/game.js';

const verdict = (minor, serious = 0, fatal = 0, good = 0) => {
  exam();
  const add = (n, sev) => {
    for (let i = 0; i < n; i++) EX.faults.push({ code: 'x' + sev, sev, cat: 'VB', de: '', en: '' });
  };
  add(minor, 1);
  add(serious, 2);
  add(fatal, 3);
  add(good, 0);
  return exSummary();
};

test('up to six minor faults pass and the seventh fails', () => {
  assert.equal(verdict(0).verdict, 'pass');
  assert.equal(verdict(6).verdict, 'pass');
  assert.equal(verdict(7).verdict, 'fail');
});

test('one serious fault is borderline with up to three minor ones and a fail with four', () => {
  assert.equal(verdict(3, 1).verdict, 'border');
  assert.equal(verdict(4, 1).verdict, 'fail');
});

test('two serious faults, or one that ends the test, fail', () => {
  assert.equal(verdict(0, 2).verdict, 'fail');
  assert.equal(verdict(0, 0, 1).verdict, 'fail');
});

test('good entries are counted on their own and never change the verdict', () => {
  const s = verdict(2, 1, 0, 5);
  assert.deepEqual([s.good, s.light, s.severe, s.fatal, s.verdict], [5, 2, 1, 0, 'border']);
});
