import { SIM } from '../../js/core/state.js';

export const cameraOn = (on = true) => Object.assign(SIM.opt, { cam: on, htSetup: on ? 'done' : 'skip' });
