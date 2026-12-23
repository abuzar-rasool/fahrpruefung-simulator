import test from 'node:test';
import assert from 'node:assert/strict';
import { hasCamera } from '../../js/ui/camera-offer.js';

const computerWith = (...kinds) => ({
  getUserMedia: () => assert.fail('the browser would ask for permission'),
  enumerateDevices: async () => kinds.map((kind) => ({ kind, label: '', deviceId: '' })),
});

test('the page knows whether there is a camera without asking for permission', async () => {
  assert.equal(await hasCamera(computerWith('audioinput', 'videoinput')), true);
  assert.equal(await hasCamera(computerWith('audioinput', 'audiooutput')), false);
});

test('a browser that gives no camera to pages counts as a computer without one', async () => {
  assert.equal(await hasCamera(undefined), false);
  assert.equal(await hasCamera({}), false);
});

test('a browser that does not tell still gets the offer', async () => {
  const enumerateDevices = () => Promise.reject(new Error('not allowed'));
  assert.equal(await hasCamera({ ...computerWith(), enumerateDevices }), true);
});
