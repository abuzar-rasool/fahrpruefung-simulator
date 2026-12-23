import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { enoughPlaces } from '../../js/core/topic-round.js';
import { TOPICS } from '../../js/data/topics.js';
import { placesFor } from '../../js/sim/topic-places.js';
import { useTown } from '../helpers/district.js';
import { drivePlace, drivesWell, sampleOf } from '../helpers/topic-drive.js';

for (const town of ['frankfurt', 'frankfurt-kalbach', 'frankfurt-rebstock'])
  test(`each kind of place that ${town} offers can be driven without a serious fault`, () => {
    useTown(town, 1);
    const offered = TOPICS.map(({ id }) => placesFor(MAP, id, START)).filter(enoughPlaces);
    for (const places of offered) sampleOf(places).forEach(drivesWell);
  });

const FAIR = [
  ['frankfurt', 'left', 'Baseler Straße', 'braking to a stop at the line while oncoming cars pass close to it'],
  ['frankfurt-kalbach', 'zebra', 'Berner Straße', 'keeping to the middle of a lane that a kerb corner reaches into'],
];
for (const [town, topic, street, what] of FAIR)
  test(`${what} is no fault`, () => {
    useTown(town, 1);
    const place = placesFor(MAP, topic, START).find(({ name }) => name[0].startsWith(street));
    assert.deepEqual(
      drivePlace(place).faults.filter((code) => /^(row|kerb)/.test(code)),
      [],
    );
  });
