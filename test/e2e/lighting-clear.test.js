import { lightingTest } from '../helpers/lighting.js';

lightingTest('physical lighting renders clear day, dusk and night without changing mirror fog', [
  ['tag', 'klar'],
  ['daemmerung', 'klar'],
  ['nacht', 'klar'],
]);
