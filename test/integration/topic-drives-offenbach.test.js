import test from 'node:test';
import { MAP, START } from '../../js/core/map.js';
import { TOPICS } from '../../js/data/topics.js';
import { placesFor } from '../../js/sim/topic-places.js';
import { useCity } from '../helpers/fingerprint.js';
import { drivesWell, sampleOf } from '../helpers/topic-drive.js';

test('the demo driver joins and leaves the A 3 at every place without a serious fault', () => {
  useCity(1, 'exam');
  for (const place of placesFor(MAP, 'autobahn', START)) drivesWell(place);
});

test('each kind of place of every other topic in Offenbach can be driven without a serious fault', () => {
  useCity(1, 'exam');
  for (const { id } of TOPICS) if (id !== 'autobahn') sampleOf(placesFor(MAP, id, START)).forEach(drivesWell);
});
