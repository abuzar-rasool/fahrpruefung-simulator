import test from 'node:test';
import assert from 'node:assert/strict';
import { inSteps, measuring, patientPipelines, wholeShaders } from '../../js/render/patient.js';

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

const drawOften = (pipelines, paint) => pipelines.draw(() => pipelines.everyPicture(paint));

const rendererOn = (card, drawObject = () => {}) => {
  card.known = new Set();
  return {
    backend: card,
    _nodes: { get: (object) => ({ nodeBuilderState: card.known.has(object) }) },
    _objects: { get: (object) => object },
    _renderObjectDirect: drawObject,
  };
};

test('a picture that needs a new shader does not wait for it', () => {
  const card = graphicsCard();
  const pipelines = patientPipelines(rendererOn(card));
  drawOften(pipelines, () => card.createRenderPipeline('bus shelter'));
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
  const pipelines = patientPipelines(rendererOn(card));
  assert.throws(() =>
    drawOften(pipelines, () => {
      throw new Error('lost');
    }),
  );
  card.createRenderPipeline('sky');
  assert.equal(card.made[0].blocking, true);
});

test('what is painted only once is painted whole, also in a picture that leaves something out', () => {
  const card = graphicsCard();
  const painted = [];
  const renderer = rendererOn(card, (object) => painted.push(object));
  const pipelines = patientPipelines(renderer);
  pipelines.draw(() => {
    renderer._renderObjectDirect('light of the lamps');
    card.createRenderPipeline('light of the lamps');
    pipelines.everyPicture(() => renderer._renderObjectDirect('road'));
  }, 0);
  assert.deepEqual(painted, ['light of the lamps']);
  assert.equal(card.made[0].blocking, true);
});

test('loading ends only when every shader of the first picture is there', async () => {
  const card = graphicsCard();
  const pipelines = patientPipelines(rendererOn(card));
  const wanted = ['road', 'cars'];
  const heard = [];
  let ready = null;
  const loading = pipelines
    .drawUntilReady(
      () => pipelines.everyPicture(() => wanted.splice(0, 1).forEach((object) => card.createRenderPipeline(object))),
      () => 24,
      (done, total) => heard.push(`${done}/${total}`),
    )
    .then((complete) => (ready = complete));
  for (const object of ['road', 'cars']) {
    await new Promise(setImmediate);
    assert.equal(ready, null);
    const entry = card.made.find((made) => made.object === object);
    entry.finish();
  }
  await loading;
  assert.equal(ready, true);
  assert.deepEqual(heard, ['0/1', '1/1', '1/2', '2/2', '2/2']);
});

test('loading does not go on forever when every picture asks for one more shader', async () => {
  const card = graphicsCard();
  const pipelines = patientPipelines(rendererOn(card));
  let drawn = 0;
  const complete = await pipelines.drawUntilReady(
    () => {
      pipelines.everyPicture(() => card.createRenderPipeline(`${++drawn}`));
      card.made.at(-1).finish();
    },
    () => 24,
    () => {},
    3,
  );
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

test('one picture makes only a few new shaders, and the next pictures make the others', async () => {
  const card = graphicsCard();
  const drawn = [];
  const renderer = rendererOn(card, (object) => {
    const end = performance.now() + (card.known.has(object) ? 0 : 30);
    while (performance.now() < end);
    if (!card.known.has(object)) card.known.add(object);
    drawn.push(object);
  });
  const pipelines = patientPipelines(renderer);
  const street = ['road', 'cars', 'people'];
  const picture = () => {
    drawn.length = 0;
    pipelines.everyPicture(() => {
      for (const object of street) renderer._renderObjectDirect(object);
    });
    return drawn.length;
  };
  const seen = [];
  for (let i = 0; i < 4; i++) pipelines.draw(() => seen.push(picture()));
  assert.deepEqual(seen, [1, 2, 3, 3]);
  street.push('bench', 'tree');
  assert.equal(picture(), 5, 'other pictures are complete at once');
  street.push('tram', 'boat');
  await pipelines.drawUntilReady(
    picture,
    () => 24,
    () => {},
  );
  assert.equal(drawn.length, 7, 'loading ends only when nothing is missing');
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
