import test from 'node:test';
import assert from 'node:assert/strict';
import { POLL } from '../helpers/browser.js';
import { gameSuite } from '../helpers/suite.js';

const game = gameSuite();
const ANSWERED = () => localStorage.setItem('fahrsimConsent', 'no');
const ONE_TEST = { timeout: 300000 };

function onTheWay() {
  busOn('step', () => {
    TR.veh.length = TR.peds.length = 0;
  });
  startDrive('exam');
  apStart();
  P.hand = false;
  while (EX.t < 40 || P.jx) step(DT);
  AP.on = false;
}
function tooFast() {
  while (EX.phase === 'drive') {
    P.v = P.sv = ms(EX.curLim + 15);
    step(DT);
  }
}
async function intoAWall() {
  OBST.push({ x: P.x, z: P.z, c: Math.cos(P.h), s: Math.sin(P.h), hl: 0.3, hw: 0.3 });
  while (SIM.state === 'drive') await new Promise(requestAnimationFrame);
  OBST.pop();
}
const look = () => {
  const text = (id) =>
    document
      .getElementById(id)
      ?.innerText.replace(/\u00a0/g, ' ')
      .trim() ?? null;
  const learned = JSON.parse(localStorage.getItem('fahrsimLearn'));
  return {
    state: SIM.state,
    phase: EX.phase,
    verdict: document.querySelector('#repH')?.dataset.state,
    note: text('repGoOn'),
    main: text('bAgain'),
    tag: text('keptTag'),
    tagHidden: document.getElementById('keptTag').hidden,
    test: text('repTest'),
    practice: text('repPractice'),
    folds: [...document.querySelectorAll('#repBody .fold')].map((el) => el.id),
    taken: learned?.examsTaken,
    passed: learned?.examsPassed,
    speed: P.v,
  };
};
const inLanguage = (lang) => {
  SIM.opt.lang = lang;
  document.body.className = 'lang-' + lang;
  document.documentElement.dataset.lang = lang;
};

const WORDS = {
  de: {
    button: 'Weiterfahren',
    note: /Rest der Strecke als Übung.*Das Ergebnis bleibt/,
    tag: 'Übung · Nicht bestanden',
    test: /^Probeprüfung/,
    practice: /^Danach als Übung[\s\S]*1 leichter Fehler/,
  },
  en: {
    button: 'Keep driving',
    note: /rest of the route as practice.*The result stays/,
    tag: 'Practice · Not passed',
    test: /^Mock test/,
    practice: /^Then as practice[\s\S]*1 minor fault/,
  },
};

for (const lang of ['de', 'en'])
  test(
    `after a stop for speed the learner drives on as practice, and the test counts once (${lang})`,
    ONE_TEST,
    async () => {
      const words = WORDS[lang];
      const { page, errors } = await game('?nointro&seed=7&mute', ANSWERED);
      await page.evaluate(inLanguage, lang);
      await page.evaluate(onTheWay);
      await page.evaluate(tooFast);
      await page.waitForFunction(() => SIM.state === 'report', null, POLL);
      const result = await page.evaluate(look);
      assert.deepEqual([result.verdict, result.main, result.taken, result.passed], ['fail', words.button, 1, 0]);
      assert.match(result.note, words.note);
      await page.click('#bAgain');
      await page.locator('#keptTag').waitFor({ state: 'visible' });
      const drive = await page.evaluate(look);
      assert.deepEqual([drive.state, drive.phase, drive.tagHidden, drive.tag], ['drive', 'drive', false, words.tag]);
      assert.ok(drive.speed < 0.5);
      await page.evaluate(() => {
        exFault('ind', 1, 'KO', 'Nicht geblinkt', 'No indicator', 1);
        exFinish();
      });
      await page.waitForFunction(() => SIM.state === 'report', null, POLL);
      const end = await page.evaluate(look);
      assert.deepEqual([end.verdict, end.taken, end.passed, end.note], ['fail', 1, 0, null]);
      assert.notEqual(end.main, words.button);
      assert.match(end.test, words.test);
      assert.match(end.practice, words.practice);
      assert.deepEqual(
        end.folds.filter((id) => /Faults/.test(id)),
        ['repTestFaults', 'repFaults'],
      );
      await page.evaluate(() => startDrive('exam'));
      assert.equal((await page.evaluate(look)).tagHidden, true, 'a new test is a real one');
      assert.deepEqual(errors, []);
    },
  );

test(
  'the crash window of a mock test lets the learner drive on, and the failed test counts once',
  ONE_TEST,
  async () => {
    const { page, errors } = await game('?nointro&seed=7&mute', ANSWERED);
    await page.evaluate(onTheWay);
    await page.evaluate(intoAWall);
    await page.waitForFunction(() => SIM.state === 'crash', null, POLL);
    const shown = await page.evaluate(() => [document.getElementById('speed').textContent, P.v]);
    assert.deepEqual(shown, ['0', 0], 'the speed on the screen is the speed of the car, which stands now');
    assert.equal(await page.locator('#crashGoOn').isVisible(), true);
    await page.click('#bRecover');
    const drive = await page.evaluate(look);
    assert.deepEqual([drive.state, drive.phase, drive.tagHidden, drive.taken], ['drive', 'drive', false, 1]);
    await page.waitForTimeout(1500);
    assert.equal((await page.evaluate(look)).state, 'drive', 'no second crash at the start');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#bEndNote').isVisible(), false);
    assert.equal(await page.locator('#bPauseRestart').isVisible(), false);
    await page.click('#bEnd');
    const end = await page.evaluate(look);
    assert.deepEqual([end.state, end.verdict, end.taken, end.passed], ['report', 'fail', 1, 0]);
    assert.deepEqual(errors, []);
  },
);
