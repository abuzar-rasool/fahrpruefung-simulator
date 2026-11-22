import { lightingTest } from '../helpers/lighting.js';

lightingTest('physical lighting renders rain and fog without changing mirror fog', [
  ['tag', 'regen'],
  ['tag', 'nebel'],
]);
