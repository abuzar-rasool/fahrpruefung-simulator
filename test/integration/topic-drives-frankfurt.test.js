import test from 'node:test';
import { MAP, START } from '../../js/core/map.js';
import { enoughPlaces } from '../../js/core/topic-round.js';
import { TOPICS } from '../../js/data/topics.js';
import { placesFor } from '../../js/sim/topic-places.js';
import { useTown } from '../helpers/district.js';
import { drivesWell, sampleOf } from '../helpers/topic-drive.js';

for (const town of ['frankfurt', 'frankfurt-kalbach', 'frankfurt-rebstock'])
  test(`each kind of place that ${town} offers can be driven without a serious fault`, () => {
    useTown(town, 1);
    const offered = TOPICS.map(({ id }) => placesFor(MAP, id, START)).filter(enoughPlaces);
    for (const places of offered) sampleOf(places).forEach(drivesWell);
  });
