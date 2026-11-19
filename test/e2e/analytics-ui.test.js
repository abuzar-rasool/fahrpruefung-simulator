import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsSuite, calls, named, keys, ONE_TEST } from '../helpers/analytics.js';
import { POLL } from '../helpers/browser.js';

const { game } = analyticsSuite();

test('analytics: pause, instructions, tips, report, intro, settings and town style events', ONE_TEST, async () => {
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
    SIM.introOpen();
  });
  await g.page.click('#bIntroNext');
  await g.page.click('#bIntroSkip');
  await g.page.evaluate(() => {
    const sel = document.getElementById('oTrans');
    sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
    sel.dispatchEvent(new Event('change'));
  });
  await g.page.evaluate(() => busEmit('townStyleChanged', 'altstadt'));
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
  const intro = pick('intro_viewed')[0];
  assert.equal(intro.page, 2);
  assert.equal(intro.skipped, true);
  const set = pick('setting_changed')[0];
  assert.equal(set.setting, 'trans');
  assert.equal(typeof set.value, 'string');
  assert.deepEqual(pick('town_style_changed'), [{ value: 'altstadt' }]);
  assert.equal(c.find((x) => x.e === 'town_style_changed').o.send_instantly, true);
  assert.equal(await g.page.evaluate(() => window.posthog.props.town_style_choice), 'altstadt');
  await g.page.context().close();
});

test('analytics: WebGL context loss is reported', ONE_TEST, async () => {
  const g = await game('yes');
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
