import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsSuite, named, ONE_TEST } from '../helpers/analytics.js';

const { game } = analyticsSuite();
const CITY = '?nointro&mute&town=offenbach-city&route=exam';
const text = (g, id) => g.page.locator(id).innerText();

async function searchFor(g, name, purpose = 'roam') {
  await g.page.evaluate((why) => APP.openStart(why), purpose);
  await g.page.waitForFunction(() => document.querySelector('.gLand.drawn'));
  await g.page.evaluate((query) => {
    const field = document.getElementById('startQ');
    field.value = query;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }, name);
}

test(
  'after "yes" a click asks for the missing city, sends its name once and offers the nearest one',
  ONE_TEST,
  async () => {
    const g = await game('yes', CITY);
    const requested = async () => (await named(g, 'city_requested')).map((c) => c.p);
    await searchFor(g, 'hambur');
    assert.equal(await text(g, '#bStartGo'), 'Hamburg anfragen');
    assert.equal(await text(g, '#startNote'), 'Gesendet wird „Hamburg“ mit deiner anonymen Statistik.');
    assert.equal(await text(g, '#bStartAside'), 'Solange in Paderborn fahren');
    assert.deepEqual(await requested(), [], 'typing and choosing send nothing');
    await g.page.locator('#startQ').focus();
    await g.page.keyboard.press('Enter');
    assert.deepEqual(await requested(), [], 'Enter in the search only leads to the button');
    await g.page.keyboard.press('Enter');
    assert.deepEqual(await requested(), [{ city: 'Hamburg' }], 'only the name');
    assert.equal(await text(g, '#startT'), 'Danke, wir haben Hamburg notiert.');
    assert.equal(await text(g, '#bStartGo'), 'Solange in Paderborn fahren');
    assert.equal(await text(g, '#bStartAside'), 'Andere Stadt wählen');
    assert.equal(await g.page.locator('.gWay').getAttribute('hidden'), null, 'a line leads to the nearest city');
    await g.page.keyboard.press('Enter');
    assert.equal(await g.page.evaluate(() => SIM.state), 'menu', 'the same key pressed twice does not start a drive');

    await g.page.click('#bStartAside');
    assert.equal(await text(g, '#startT'), 'Wo möchtest du fahren?');
    assert.equal(await g.page.locator('#startQ').inputValue(), '');
    await searchFor(g, 'Hamburg');
    assert.equal(await text(g, '#startNote'), 'Danke, wir haben Hamburg notiert.');
    assert.equal(await text(g, '#bStartGo'), 'Solange in Paderborn fahren');
    await g.page.click('#bStartGo');
    assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.mode]), ['drive', 'free']);
    assert.equal((await requested()).length, 1, 'once for each town and tab');
    assert.deepEqual(g.errors, []);
  },
);

test('the city button of the menu also asks for a missing city and offers the nearest one', ONE_TEST, async () => {
  const g = await game('yes', CITY);
  await searchFor(g, 'Hamburg', 'city');
  assert.deepEqual(
    [await text(g, '#bStartGo'), await text(g, '#bStartAside')],
    ['Hamburg anfragen', 'Solange Paderborn wählen'],
  );
  await g.page.click('#bStartGo');
  assert.equal(await text(g, '#startT'), 'Danke, wir haben Hamburg notiert.');
  await g.page.click('#bStartGo');
  assert.deepEqual([await text(g, '#bTown'), await g.page.evaluate(() => SIM.state)], ['Paderborn', 'menu']);
  assert.deepEqual(g.errors, []);
});

for (const [answer, says] of [
  ['no', '"no"'],
  [null, 'no answer yet'],
])
  test(`with ${says} the missing city cannot be asked for and nothing is sent`, ONE_TEST, async () => {
    const g = await game(answer, CITY);
    await searchFor(g, 'Hamburg');
    assert.equal(
      await g.page.locator('#bStartGo').textContent(),
      'Solange in Paderborn fahrenDrive in Paderborn for now',
    );
    assert.equal(await g.page.locator('#startNote').isHidden(), true);
    assert.equal(await g.page.evaluate(() => APP.requestCity('Hamburg')), false);
    assert.equal(await g.page.evaluate(() => sessionStorage.getItem('fahrsimRequests')), null);
    const events = await g.page.evaluate(() => (window.posthog?.calls || []).map((c) => c.e));
    assert.deepEqual(events, answer ? ['consent_decided', '$pageview'] : []);
    if (!answer) assert.equal(g.requests.filter((url) => /posthog/.test(url)).length, 0);
    assert.deepEqual(g.errors, []);
  });
