'use strict';
// Shared simulation and app state: the fixed simulation step and SIM (app state machine, drive mode, the
// user's settings in SIM.opt, weather/time in SIM.env). Plain data, no logic: every layer may read it.

const DT = 1 / 60;
const SIM = { state: 'menu', mode: 'exam', acc: 0, last: 0, speed: 1, frame: 0, opt: { lang: 'both', fb: 'subtle', exFb: true, seatH: 0, seatX: 0, fov: 62, htGain: 4, steerSens: 1, isa: true, htCal: null, htMode: 'direct', steer: 'keys', dens: '1', voice: true, feed: true, hint: true, sound: true, cam: false, camView: true, keys: null }, lookFlash: { mirror: -9, shL: -9, shR: -9 }, abIndT: null };
