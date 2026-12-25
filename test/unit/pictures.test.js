import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { pictureTexture } from '../../js/render/pictures.js';

function browser(t, { gpu = true, decode } = {}) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (href) => ({ ok: true, status: 200, blob: async () => href }));
  t.mock.method(THREE.ImageLoader.prototype, 'loadAsync', async (href) => ({ plain: href }));
  Object.defineProperty(globalThis, 'navigator', { value: gpu ? { gpu: {} } : {}, configurable: true });
  globalThis.createImageBitmap = async (blob, options) => {
    asked.push(options);
    return decode ? decode() : { width: 4, height: 4, open: true, close: () => asked.push('closed') };
  };
  t.after(() => delete globalThis.createImageBitmap);
  return asked;
}

test('a picture is decoded and turned before the graphics card asks for it', async (t) => {
  const asked = browser(t);
  const { texture, ready } = pictureTexture('wall.webp');
  assert.equal(texture.version, 0);
  await ready;
  assert.deepEqual(asked, [{ imageOrientation: 'flipY', premultiplyAlpha: 'none' }]);
  assert.equal(texture.flipY, false);
  assert.equal(texture.version, 1);
});

test('the decoded picture leaves the memory once it is on the graphics card', async (t) => {
  const asked = browser(t);
  const texture = await pictureTexture('wall.webp').ready;
  texture.onUpdate(texture);
  assert.equal(asked.at(-1), 'closed');
  assert.equal(texture.onUpdate, null);
});

test('a browser without WebGPU, or one that cannot decode the picture, loads it as before', async (t) => {
  for (const options of [
    { gpu: false },
    {
      decode: () => {
        throw new Error('no memory');
      },
    },
  ]) {
    browser(t, options);
    const texture = await pictureTexture('wall.webp').ready;
    assert.deepEqual(texture.image, { plain: 'wall.webp' });
    assert.equal(texture.flipY, true);
    assert.equal(texture.version, 1);
    t.mock.restoreAll();
  }
});
