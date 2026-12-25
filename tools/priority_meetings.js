import { MAP } from '../js/core/map.js';
import { useTown } from '../test/helpers/district.js';
import { PLACES, arrivals, calmly, drivesOn, late, meeting, placesInTown } from '../test/helpers/meetings.js';
import { useSceneTown } from '../test/helpers/scene-town.js';

const USAGE = `node tools/priority_meetings.js [town, e.g. offenbach] [places of each kind] [every how many arrival times]
  Another car has priority and meets a learner. How often does it brake, how hard, and does it still brake when
  the learner drives into its way? Without a town: the test town. "test 1 2 narrow" shows only rows with "narrow".`;

const { light, priorityRoad, rightBeforeLeft, fromTheSide, fromTheRight, intoOurStreet, intoOurQuietStreet, narrow } =
  PLACES;
const LEFT_TURNS = { light, 'priority road': priorityRoad, 'right before left': rightBeforeLeft };
const CROSSED = { 'from the side': fromTheSide, 'from the right': fromTheRight };
const INTO = { 'into our street': intoOurStreet, 'into our quiet street': intoOurQuietStreet };
const LOST = 3;

const rows = (places, learners) =>
  Object.entries(places).flatMap(([where, place]) =>
    Object.entries(learners).map(([what, list]) => [`${where}: ${what}`, place, list]),
  );
const TEST_TOWN = {
  'The learner can still stop': [
    ...rows(LEFT_TURNS, {
      '1 stops 4 m past the line': calmly({ pastLine: 4 }),
      '1 stops with 1 m of room': calmly({ room: 1 }),
      '2/3 brakes late, 2 m past the line': late({ pastLine: 2 }),
      '2/3 brakes late, 3 m past the line': late({ pastLine: 3 }),
    }),
    ...rows(CROSSED, { 'brakes late, 2 m past the line': late({ pastLine: 2 }) }),
    ...rows(INTO, {
      '4 brakes late, at the line': late({ pastLine: -0.3 }),
      '4 brakes late, 0.5 m past the line': late({ pastLine: 0.5 }),
    }),
    ...rows(
      { 'parked cars': narrow },
      Object.fromEntries(
        [8, 4, 1].map((metres) => [
          `5 waits ${metres} m before them`,
          calmly({ beforeCars: metres, besideKerb: true }),
        ]),
      ),
    ),
  ],
  'The learner takes the way': [
    ...rows(
      { ...LEFT_TURNS, ...CROSSED, ...INTO },
      {
        'drives on at 15 km/h': drivesOn(15),
        'drives on at 25 km/h': drivesOn(25),
        'stops too late': calmly({ room: -0.3 }),
        'stops 1 m inside': calmly({ room: -1 }),
      },
    ),
    ...rows(
      { 'parked cars': narrow },
      {
        'drives on at 15 km/h': drivesOn(15),
        'drives on at 25 km/h': drivesOn(25),
        'stops beside them': calmly({ beforeCars: -6 }),
      },
    ),
  ],
};
const KINDS = [
  ['light', 'oncoming'],
  ['prio', 'oncoming'],
  ['rvl', 'oncoming'],
  ['prio', 'intoOurStreet'],
  ['rvl', 'intoOurStreet'],
];
function inTown(most) {
  const found = KINDS.map(([type, meets]) => {
    const places = placesInTown(type, meets, most);
    return { meets, places: { [`${type}, ${meets} (${places.length})`]: places } };
  });
  const all = (good) =>
    found.flatMap(({ meets, places }) => rows(places, good === 'stops' ? STOPS[meets] : TAKES_THE_WAY));
  return { 'The learner can still stop': all('stops'), 'The learner takes the way': all('takes') };
}
const STOPS = {
  oncoming: {
    '1 stops with 1 m of room': calmly({ room: 1 }),
    '2/3 brakes late, 2 m past the line': late({ pastLine: 2 }),
  },
  intoOurStreet: { '4 brakes late, at the line': late({ pastLine: -0.3 }) },
};
const TAKES_THE_WAY = { 'drives on at 20 km/h': drivesOn(20), 'stops 1 m inside': calmly({ room: -1 }) };

const about = (list) => (list.length ? `${Math.min(...list).toFixed(0)}-${Math.max(...list).toFixed(0)}` : '-');
function row(place, learners, by) {
  const places = [place].flat();
  const all = places.flatMap((at) =>
    learners.flatMap((learner) => arrivals(at, by).map((metres) => meeting(at, learner, metres))),
  );
  const slower = all.filter(({ lost }) => lost > LOST);
  return {
    brakes: `${slower.length} of ${all.length}`,
    'from km/h': slower.length ? Math.max(...slower.map(({ from }) => from)).toFixed(0) : '-',
    'to km/h': about(slower.map(({ lowest }) => lowest)),
    'hardest m/s²': Math.min(0, ...slower.map(({ hardest }) => hardest)).toFixed(1),
    'least room m': Math.min(...all.map(({ room }) => room)).toFixed(1),
    'does not pass': all.filter(({ passed }) => !passed).length,
    mistakes: all.filter(({ blamed }) => blamed.length).length,
    crashes: all.filter(({ crash }) => crash).length,
  };
}

const [town = 'test', most = 2, by = 1, ...words] = process.argv.slice(2);
if (/help/.test(town) || !(+most > 0) || !(+by > 0)) {
  console.log(USAGE);
  process.exit(1);
}
if (town === 'test') useSceneTown();
else useTown(town, 7);
for (const [what, list] of Object.entries(town === 'test' ? TEST_TOWN : inTown(+most))) {
  const shown = list.filter(([name]) => !words.length || words.some((word) => name.includes(word)));
  console.log(`${MAP.town} - ${what}`);
  console.table(Object.fromEntries(shown.map(([name, place, learners]) => [name, row(place, learners, +by)])));
}
