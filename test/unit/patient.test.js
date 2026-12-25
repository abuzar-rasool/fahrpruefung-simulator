import test from 'node:test';
import assert from 'node:assert/strict';
import { drawnInShares, inSteps, measuring, patientPipelines, wholeShaders } from '../../js/render/patient.js';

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

test('a long shader may pause while the picture of the place covers the town', async () => {
  const pauses = [];
  const nodes = {
    getForRender: () => 'at once',
    getForRenderAsync: async (object, pause) => {
      await pause();
      const end = performance.now() + 30;
      while (performance.now() < end);
      await pause();
      return 'in steps';
    },
  };
  let covered = true;
  wholeShaders(nodes, () => covered);
  const pause = async () => pauses.push('pause');
  assert.equal(await nodes.getForRenderAsync('road', pause), 'in steps');
  covered = false;
  assert.equal(await nodes.getForRenderAsync('road', pause), 'at once');
  assert.deepEqual(pauses, ['pause']);
});

test('all shares together draw every object one time, and then pictures are whole again', () => {
  const drawn = [];
  const renderer = { renderObject: (object, how) => drawn.push(`${object.id} ${how}`) };
  const objects = Array.from({ length: 7 }, (_, id) => ({ id }));
  const picture = (how) => () => objects.forEach((object) => renderer.renderObject(object, how));
  const drawShare = drawnInShares(renderer);
  const sizes = [0, 1, 2].map((share) => {
    const before = drawn.length;
    drawShare(share, 3, picture('share'));
    return drawn.length - before;
  });
  assert.deepEqual(sizes, [3, 2, 2]);
  assert.deepEqual(
    drawn.toSorted(),
    objects.map(({ id }) => `${id} share`),
  );
  assert.throws(() =>
    drawShare(0, 3, () => {
      throw new Error('picture');
    }),
  );
  drawn.length = 0;
  picture('whole')();
  assert.equal(drawn.length, 7);
});

test('many shapes are measured in small steps, each one time', async () => {
  let made = 0;
  const shape = (known = null) => ({
    attributes: { position: {} },
    boundingSphere: known,
    computeBoundingSphere() {
      const end = performance.now() + 5;
      while (performance.now() < end);
      made++;
      this.boundingSphere = {};
    },
  });
  const shapes = Array.from({ length: 6 }, () => shape());
  const objects = [...shapes, shapes[0], shape({}), undefined].map((geometry) => ({ geometry }));
  const steps = [];
  await inSteps(measuring({ traverse: (visit) => objects.forEach(visit) }), async () => steps.push(made));
  assert.equal(made, 6);
  assert.ok(steps.length >= 3, `${steps.length} pauses`);
});
