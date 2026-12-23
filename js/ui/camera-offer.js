import { SIM } from '../core/state.js';
import { CAM_FREE, camAsked, camOffered } from './camrules.js';
import { deviceType } from './device.js';

const CAMERA = { there: false, search: null };

export async function hasCamera(media) {
  if (!media?.getUserMedia) return false;
  try {
    const devices = await media.enumerateDevices();
    return devices.some(({ kind }) => kind === 'videoinput');
  } catch (e) {
    return true;
  }
}

export function lookForCamera() {
  CAMERA.search = hasCamera(navigator.mediaDevices).then((there) => {
    CAMERA.there = there;
  });
  return CAMERA.search;
}

export const cameraKnown = () => CAMERA.search || lookForCamera();

export const cameraOffered = () =>
  camOffered({ camFree: CAM_FREE, device: deviceType(), there: CAMERA.there, opt: SIM.opt });

export const cameraAsked = () => camAsked({ offered: cameraOffered(), opt: SIM.opt, search: location.search });
