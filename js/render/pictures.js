import * as THREE from 'three';

const decodesAhead = () => typeof createImageBitmap === 'function' && 'gpu' in navigator;

async function decoded(href) {
  const answer = await fetch(href);
  if (!answer.ok) throw new Error(`${href}: ${answer.status}`);
  return createImageBitmap(await answer.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
}

export async function fillPicture(texture, href) {
  const bitmap = decodesAhead() ? await decoded(href).catch(() => null) : null;
  if (bitmap) {
    texture.image = bitmap;
    texture.flipY = false;
    texture.onUpdate = () => {
      texture.onUpdate = null;
      bitmap.close();
    };
  } else texture.image = await new THREE.ImageLoader().loadAsync(href);
  texture.needsUpdate = true;
  return texture;
}

export function pictureTexture(href) {
  const texture = new THREE.Texture();
  return { texture, ready: fillPicture(texture, href) };
}
