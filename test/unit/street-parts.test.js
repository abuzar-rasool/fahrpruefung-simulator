import test from 'node:test';
import assert from 'node:assert/strict';
import { LONGEST_SILENCE, streetParts } from '../../js/render/street-parts.js';

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const slowLoads = () => {
  const open = [];
  const load = () => new Promise((ok, failed) => open.push({ ok, failed }));
  return { open, load };
};

test('nothing loads before the first picture is there, then at most four parts at once', async () => {
  const { open, load } = slowLoads();
  const street = streetParts(() => {});
  for (let i = 0; i < 6; i++) street.later(load);
  await settle();
  assert.equal(open.length, 0);
  street.start();
  await settle();
  assert.equal(open.length, 4);
  open[0].ok();
  await settle();
  assert.equal(open.length, 5);
});

test('a drive can start when the view of the driver is ready, and only then the other parts load', async () => {
  const { open, load } = slowLoads();
  const heard = [];
  const street = streetParts((done, total) => heard.push(`${done}/${total}`));
  street.later(load);
  let ready;
  street.driverView((tell) => {
    tell(1, 4);
    return new Promise((ok) => (ready = ok));
  });
  const complete = street.finish();
  await settle();
  assert.deepEqual([open.length, street.state.drivable], [0, false]);
  assert.equal(heard.at(-1), '1/4', 'the bar shows the view of the driver, not the other parts');
  ready();
  await settle();
  assert.deepEqual([open.length, street.state.drivable, street.state.whole], [1, true, false]);
  assert.equal(heard.at(-1), '4/4');
  open[0].ok();
  await complete;
  assert.equal(street.state.whole, true);
});

test('a view that fails does not stop the drive', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const street = streetParts(() => {});
  street.driverView(() => Promise.reject(new Error('lost')));
  await street.finish();
  assert.deepEqual([street.state.drivable, street.state.whole], [true, true]);
});

test('a drive waits until every part is there and prepared, and hears real progress', async () => {
  const { open, load } = slowLoads();
  const heard = [];
  const street = streetParts((done, total) => heard.push(`${done}/${total}`));
  street.later(load);
  street.later(load);
  let prepared = false;
  const complete = street.finish(async () => {
    assert.deepEqual([street.state.drivable, street.state.whole], [false, false]);
    prepared = true;
  });
  await settle();
  open[0].ok();
  await settle();
  assert.equal(street.state.whole, false);
  open[1].ok();
  await complete;
  assert.ok(prepared && street.state.whole);
  assert.deepEqual(heard, ['0/3', '1/3', '2/3', '3/3']);
});

test('a part that fails does not stop the drive', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const street = streetParts(() => {});
  street.later(() => Promise.reject(new Error('offline')));
  await street.finish(() => {
    throw new Error('no graphics');
  });
  assert.equal(street.state.whole, true);
});

test('a part that never arrives does not hold the drive for ever', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { open, load } = slowLoads();
  const street = streetParts(() => {});
  street.later(load);
  street.later(load);
  const complete = street.finish();
  await settle();
  open[0].ok();
  await settle();
  t.mock.timers.tick(LONGEST_SILENCE);
  await settle();
  assert.equal(street.state.whole, false);
  t.mock.timers.tick(LONGEST_SILENCE);
  await complete;
  assert.equal(street.state.whole, true);
});

test('a large part tells its steps, so the bar goes on while it loads', async () => {
  const heard = [];
  const street = streetParts((done, total) => heard.push(`${done}/${total}`));
  street.later(async (step) => {
    for (let i = 0; i < 5; i++) step();
  }, 3);
  await street.finish();
  assert.deepEqual(heard, ['0/4', '1/4', '2/4', '3/4', '4/4']);
});
