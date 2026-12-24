import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsSuite, calls, named, keys, ONE_TEST } from '../helpers/analytics.js';
import { POLL } from '../helpers/browser.js';

const { game } = analyticsSuite();

test('analytics: pause, instructions, tips, report, settings and town style events', ONE_TEST, async () => {
  const g = await game('yes');
  await g.page.evaluate(() => {
    startDrive('exam');
    exSay('Bitte geradeaus.', 'Go straight on.', '↑');
    repeatInstruction();
    repeatInstruction();
    togglePause();
    togglePause();
    tipOpen({ code: 'speed1', sev: 1, cat: 'GA', de: 'x', en: 'y' });
    tipClose();
  });
  await g.page.evaluate(() => {
    showReport();
    toMenu();
  });
  await g.page.evaluate(() => {
    const sel = document.getElementById('oTrans');
    sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
    sel.dispatchEvent(new Event('change'));
  });
  const c = await calls(g);
  const pick = (e) => c.filter((x) => x.e === e).map((x) => x.p);
  assert.deepEqual(pick('drive_paused').map(keys), [['minutes', 'mode']]);
  assert.equal(pick('drive_resumed').length, 1);
  assert.deepEqual(pick('instruction_repeated'), [{ mode: 'exam' }, { mode: 'exam' }]);
  assert.equal(pick('drive_ended')[0].instructions_repeated, 2);
  assert.deepEqual(pick('tip_opened'), [{ code: 'speed1', mode: 'exam' }]);
  assert.deepEqual(keys(pick('report_viewed')[0]), [
    'ended_early',
    'minor_faults',
    'mode',
    'serious_faults',
    'verdict',
  ]);
  const set = pick('setting_changed')[0];
  assert.equal(set.setting, 'trans');
  assert.equal(typeof set.value, 'string');
  await g.page.context().close();
});

test(
  'analytics: the first drive counts its start, its first finish and a skip, and nothing else',
  ONE_TEST,
  async () => {
    const g = await game('yes');
    const actions = async () => (await named(g, 'first_drive')).map((c) => c.p);
    await g.page.click('#bContinue');
    await g.page.evaluate(() => showReport({ lessonCompleted: true }));
    assert.deepEqual(await actions(), [{ action: 'started' }, { action: 'finished' }]);
    await g.page.evaluate(() => {
      APP.startLesson('first-drive');
      showReport({ lessonCompleted: true });
    });
    assert.equal((await actions()).length, 2, 'a repeat is not a first drive');
    await g.page.evaluate(() => {
      toMenu();
      localStorage.removeItem('fahrsimLearn');
      busEmit('menu');
    });
    await g.page.click('#bSkipOnboard');
    assert.deepEqual((await actions()).at(-1), { action: 'skipped' });
    await g.page.context().close();
  },
);

test('analytics: WebGL context loss is reported', ONE_TEST, async () => {
  const g = await game('yes', '?nointro&seed=7&webgpu=0');
  await g.page.evaluate(() => {
    startDrive('exam');
    const ext = renderer.getContext().getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    else busEmit('webglLost');
  });
  await g.page.waitForFunction(() => window.posthog.calls.some((c) => c.e === 'webgl_context_lost'), null, POLL);
  assert.deepEqual((await named(g, 'webgl_context_lost'))[0].p, { mode: 'exam' });
  await g.page.context().close();
});
