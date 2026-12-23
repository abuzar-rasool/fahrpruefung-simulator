import { faultTitle } from './faulttitles.js';
import { practiceJunctions } from './hotspots.js';

const WIDE_HOURS = 10;
const ENOUGH = 4;

const WHO = {
  crossingBike: ['mit einem Rad von der Seite', 'with a bike from the side'],
  crossingLight: ['mit jemandem von der Seite', 'with somebody from the side'],
  crossing: ['mit jemandem von der Seite', 'with somebody from the side'],
  turningBike: ['beim Abbiegen mit einem Rad', 'while turning, with a bike'],
  turningFoot: ['beim Abbiegen mit jemandem zu Fuß', 'while turning, with somebody on foot'],
  turning: ['beim Abbiegen', 'while turning'],
  following: ['beim Fahren hinter- oder nebeneinander', 'while driving behind or beside each other'],
  pedestrian: ['mit jemandem zu Fuß', 'with somebody on foot'],
};

const BIKE = {
  met: ['Du hast das Rad gesehen und vorgelassen.', 'You saw the bike and let it go first.'],
  missed: ['Du hast das Rad nicht vorgelassen.', 'You did not let the bike go first.'],
};
const CAR = {
  met: ['Du hast das andere Auto gesehen und vorgelassen.', 'You saw the other car and let it go first.'],
  missed: ['Du hast das andere Auto nicht vorgelassen.', 'You did not let the other car go first.'],
};
const FOOT = {
  met: ['Du hast die Menschen zu Fuß über die Straße gelassen.', 'You let the people on foot cross the street.'],
  missed: [
    'Du hast die Menschen zu Fuß nicht über die Straße gelassen.',
    'You did not let the people on foot cross the street.',
  ],
};
const PERSON = {
  met: ['Du hast auf den Menschen auf der Straße geachtet.', 'You watched out for the person on the street.'],
  missed: ['Du bist zu knapp an einem Menschen vorbeigefahren.', 'You drove past a person too closely.'],
};
const LEAD = {
  met: [
    'Das Auto vor dir hat gebremst. Dein Abstand war groß genug.',
    'The car in front braked. Your distance was enough.',
  ],
  missed: ['Du warst zu dicht am Auto vor dir.', 'You were too close to the car in front.'],
};
const CALM = ['Diesmal kam niemand. Schau trotzdem jedes Mal.', 'Nobody came this time. Look every time anyway.'];
const APART = [
  'Ihr seid euch diesmal nicht begegnet. Fahr nochmal hin.',
  'You did not meet this time. Drive there again.',
];
const EARLY = ['Fahr bis hinter die Kreuzung, dann zählt es.', 'Drive past the junction, then it counts.'];

const partnerOf = ({ hint, other }) => {
  if (hint === 'following') return LEAD;
  if (other === 'crossing') return FOOT;
  if (hint === 'pedestrian') return PERSON;
  return /Bike$/.test(hint) ? BIKE : CAR;
};

function hoursText({ count, from, to, workdays }) {
  if (from < 0 || to - from > WIDE_HOURS) return ['', ''];
  const week = count >= ENOUGH && workdays * 5 >= count * 4;
  return [
    `, meist ${week ? 'werktags ' : ''}von ${from} bis ${to} Uhr`,
    `, mostly ${week ? 'on weekdays ' : ''}from ${from}:00 to ${to}:00`,
  ];
}

export function factsLine({ count, scene }, hint) {
  const total = [`${count} Unfälle mit Verletzten`, `${count} accidents with injuries`];
  if (!scene?.count) return total.map((text) => text + '.');
  const all = scene.count === count;
  const who = WHO[hint];
  const hours = hoursText(scene);
  return [
    `${total[0]}, ${all ? 'alle' : 'davon ' + scene.count} ${who[0]}${hours[0]}.`,
    `${total[1]}, ${all ? 'all' : scene.count + ' of them'} ${who[1]}${hours[1]}.`,
  ];
}

function lessonOfJunction(spot) {
  return {
    id: spot.id,
    junction: true,
    mode: 'free',
    hud: 'city',
    minutes: 1,
    minDist: 0,
    needStop: false,
    needInd: false,
    needLook: false,
    icon: 'eye',
    de: spot.de,
    en: spot.en,
    shortDe: spot.de,
    shortEn: spot.en,
    goalDe: spot.tipDe,
    goalEn: spot.tipEn,
    spot,
  };
}

export function junctionLesson(id) {
  const spot = practiceJunctions().find((s) => s.id === id);
  return spot ? lessonOfJunction(spot) : null;
}

export function junctionVerdict(scene, summary) {
  const early = { state: 'early', title: ['Vorzeitig beendet', 'Ended early'], reason: EARLY };
  if (!scene) return early;
  if (scene.state === 'missed') {
    const name = scene.fault && faultTitle(scene.fault);
    const crash = scene.fault?.sev === 3 && name;
    if (name && scene.elsewhere)
      return { state: 'nearly', title: ['Noch nicht', 'Not yet'], reason: [name.de + '.', name.en + '.'] };
    return {
      state: 'nearly',
      title: ['Noch nicht', 'Not yet'],
      reason: crash
        ? [name.de + '. ' + partnerOf(scene).missed[0], name.en + '. ' + partnerOf(scene).missed[1]]
        : partnerOf(scene).missed,
    };
  }
  if (scene.state === 'apart') return { state: 'nearly', title: ['Noch einmal', 'Once more'], reason: APART };
  const reason = scene.state === 'met' ? partnerOf(scene).met : CALM;
  if (summary.severe + summary.fatal) return { state: 'nearly', title: ['Fast geschafft', 'Nearly there'], reason };
  return { state: 'done', title: ['Geschafft', 'Done'], reason };
}
