'use strict';
// Shared application state: the frame step, the app state machine with the user's settings (SIM),
// a DOM shortcut and the 3D handles. Loaded before every other app/ui file.

const DT = 1 / 60;
const SIM = { state: 'menu', mode: 'exam', acc: 0, last: 0, speed: 1, frame: 0, opt: { lang: 'both', fb: 'subtle', exFb: true, seatH: 0, seatX: 0, fov: 62, htGain: 4, steerSens: 1, isa: true, htCal: null, htMode: 'direct', steer: 'keys', dens: '1', voice: true, feed: true, hint: true, sound: true, cam: false, camView: true, keys: null }, lookFlash: { mirror: -9, shL: -9, shR: -9 }, abIndT: null };
const $ = (id) => document.getElementById(id);
let renderer, scene, camera, carGroup, cockpit, keyLayout = null;
