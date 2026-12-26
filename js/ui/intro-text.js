import { roundDistance } from './direction.js';

const card = (icon, de, en) => ({ icon, de, en, stays: true });
const follow = (icon) => card(icon, 'Der leuchtenden Linie folgen', 'Follow the glowing line');
const CARDS = {
  gas: card('speed', 'Losfahren, bis Tempo 20', 'Drive off, up to 20 km/h'),
  left: card('dir-left', 'Kurz nach links lenken', 'Steer left for a moment'),
  right: card('dir-right', 'Und kurz nach rechts', 'And right for a moment'),
  lane: follow('dir-straight'),
  stop: card('stop', 'Bis zum Stillstand bremsen', 'Brake to a full stop'),
  indL: card('ind-l', 'Vor dem Losfahren: links blinken', 'Before you go: signal left'),
  mirror: card('mirror', 'In den Spiegel schauen', 'Look in the mirror'),
  offL: card('ind-l', 'Blinker wieder ausschalten', 'Signal off again'),
  indR: card('ind-r', 'Nach rechts blinken', 'Signal right'),
  offR: card('ind-r', 'Blinker wieder ausschalten', 'Signal off again'),
  shL: card('shoulder-l', 'Über die linke Schulter schauen', 'Look over your left shoulder'),
  shR: card('shoulder-r', 'Über die rechte Schulter schauen', 'Look over your right shoulder'),
};
const TURN = {
  count: card('ind-l', 'Drei Sekunden lang blinken', 'Signal for three seconds'),
  ahead: { ...card('', 'Links abbiegen', 'Turn left'), arrow: 'left' },
  now: follow('dir-left'),
  indL: card('ind-l', 'Erst links blinken', 'Signal left first'),
  shL: card('shoulder-l', 'Erst der Schulterblick', 'Shoulder check first'),
  cancelL: CARDS.offL,
  cancelR: { ...CARDS.offL, icon: 'ind-r' },
};
const AGAIN = {
  signal: card('ind-l', 'Nochmal: Blinker, Schulterblick', 'Again: signal, shoulder check'),
  helped: card('good', 'Nochmal, mit Lenkhilfe', 'Again, with steering help'),
  calm: card('good', 'Nochmal, ganz in Ruhe', 'Again, take your time'),
  room: card('good', 'Hier geht es weiter', 'Carry on from here'),
};
const DONE = card('good', 'Geschafft', 'Done');

const prompt = (action, icon, de, en) => ({ keys: action ? [action] : [], icon, de, en, lesson: true });
const PROMPTS = {
  gas: prompt('gas', 'speed', 'Gas geben', 'Press the gas'),
  left: prompt('left', 'dir-left', 'Sanft lenken', 'Steer gently'),
  right: prompt('right', 'dir-right', 'Sanft lenken', 'Steer gently'),
  moreL: prompt('left', 'dir-left', 'Etwas nach links', 'A little left'),
  moreR: prompt('right', 'dir-right', 'Etwas nach rechts', 'A little right'),
  steer: prompt('left', 'dir-left', 'Links lenken', 'Steer left'),
  stop: prompt('brake', 'stop', 'Sanft bremsen', 'Brake gently'),
  slow: prompt('brake', 'speed', 'Auf 10 abbremsen', 'Slow to 10'),
  mirror: prompt(null, 'mirror', 'Spiegel prüfen', 'Check mirror'),
  indL: prompt('indL', 'ind-l', 'Links blinken', 'Signal left'),
  offL: prompt('indL', 'ind-l', 'Nochmal drücken', 'Press again'),
  cancelL: prompt('indL', 'ind-l', 'Blinker aus', 'Signal off'),
  cancelR: prompt('indR', 'ind-r', 'Blinker aus', 'Signal off'),
  indR: prompt('indR', 'ind-r', 'Rechts blinken', 'Signal right'),
  offR: prompt('indR', 'ind-r', 'Nochmal drücken', 'Press again'),
  shL: prompt('shL', 'shoulder-l', 'Schulterblick links', 'Look left'),
  shR: prompt('shR', 'shoulder-r', 'Schulterblick rechts', 'Look right'),
};
const TAP = { de: 'Kurz antippen', en: 'Tap briefly' };

function stepText({ task, step, steps, held, laneLeft }) {
  if (held) return { subDe: 'Das Auto wartet auf dich', subEn: 'The car waits for you' };
  const de = `Schritt ${step} von ${steps}`;
  const en = `Step ${step} of ${steps}`;
  if (task !== 'lane') return { subDe: de, subEn: en };
  const left = Math.ceil(laneLeft / 10) * 10 + ' m';
  return { subDe: `${de} · noch ${left}`, subEn: `${en} · ${left} to go` };
}

function goalNow(I) {
  if (I.again?.why === 'steer') return I.keys ? AGAIN.helped : AGAIN.calm;
  if (AGAIN[I.again?.why]) return AGAIN[I.again.why];
  if (I.task !== 'turn') return CARDS[I.task];
  if (I.held) return TURN[I.cue] || TURN.count;
  return I.room > 0 ? { ...TURN.ahead, metres: roundDistance(I.room) } : TURN.now;
}

export const introCard = (I) => (I.done ? { ...DONE, subDe: '', subEn: '' } : { ...goalNow(I), ...stepText(I) });

export function introAction({ cue, keys, task }) {
  if (!cue) return null;
  const words = keys && (cue === 'left' || cue === 'right') ? TAP : null;
  return { ...PROMPTS[cue], ...words, id: 'lesson-' + cue, task };
}
