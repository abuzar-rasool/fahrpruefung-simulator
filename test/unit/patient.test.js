import test from 'node:test';
import assert from 'node:assert/strict';
import { patientPipelines, wholeShaders } from '../../js/render/patient.js';

const graphicsCard = () => {
  const made = [];
  return {
    made,
    createRenderPipeline(object, promises) {
      const entry = { object, blocking: promises === null };
      made.push(entry);
      if (promises) promises.push(new Promise((done) => (entry.finish = done)));
    },
  };
};

test('a picture that needs a new shader does not wait for it', () => {
  const card = graphicsCard();
  const pipelines = patientPipelines(card);
  pipelines.draw(() => card.createRenderPipeline('bus shelter'));
  card.createRenderPipeline('reflection');
  assert.deepEqual(
    card.made.map(({ object, blocking }) => [object, blocking]),
    [
      ['bus shelter', false],
      ['reflection', true],
    ],
  );
});

test('a picture that fails leaves later work waiting as before', () => {
  const card = graphicsCard();
  const pipelines = patientPipelines(card);
  assert.throws(() =>
    pipelines.draw(() => {
      throw new Error('lost');
    }),
  );
  card.createRenderPipeline('sky');
  assert.equal(card.made[0].blocking, true);
});

test('loading ends only when every shader of the first picture is there', async () => {
  const card = graphicsCard();
  const pipelines = patientPipelines(card);
  const wanted = ['road', 'cars'];
  let ready = null;
  const loading = pipelines
    .drawUntilReady(() => wanted.splice(0, 1).forEach((object) => card.createRenderPipeline(object)))
    .then((complete) => (ready = complete));
  for (const object of ['road', 'cars']) {
    await new Promise(setImmediate);
    assert.equal(ready, null);
    const entry = card.made.find((made) => made.object === object);
    entry.finish();
  }
  await loading;
  assert.equal(ready, true);
});

test('loading does not go on forever when every picture asks for one more shader', async () => {
  const card = graphicsCard();
  const pipelines = patientPipelines(card);
  let drawn = 0;
  const complete = await pipelines.drawUntilReady(() => {
    card.createRenderPipeline(`${++drawn}`);
    card.made.at(-1).finish();
  }, 3);
  assert.equal(complete, false);
  assert.equal(drawn, 3);
});

test('a shader made in the background is finished before anything else gets a turn', async () => {
  const turns = [];
  const nodes = {
    getForRender(object, pause = null) {
      turns.push(`${object} starts`);
      if (pause) return pause().then(() => turns.push(`${object} ends`));
      turns.push(`${object} ends`);
      return `${object} shader`;
    },
    getForRenderAsync: (object, pause) => Promise.resolve(nodes.getForRender(object, pause)),
  };
  wholeShaders(nodes);
  const nextPicture = async () => turns.push('picture');
  assert.equal(await nodes.getForRenderAsync('bench', nextPicture), 'bench shader');
  assert.deepEqual(turns, ['bench starts', 'bench ends']);
});
