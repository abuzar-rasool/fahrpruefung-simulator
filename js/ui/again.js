import { recordTopicRound, topicSkill } from '../core/learning.js';
import { placesToRetry, retrySpot } from '../core/retry.js';
import { TOPIC_BY_ID, goalOf } from '../data/topics.js';
import { faultTitle } from './faulttitles.js';

const ROUND = { topic: null, places: [], at: 0, results: [], before: null };

function begin(topic, places) {
  Object.assign(ROUND, { topic, places, at: 0, results: places.map(() => null), before: null });
  return places.length;
}

export const openRound = (ranked) => begin(null, placesToRetry(ranked));
export const openTopicRound = (topic, places) => begin(topic, places);

export const roundState = () => ({
  topic: ROUND.topic,
  at: ROUND.at,
  of: ROUND.places.length,
  results: ROUND.places.map((place, i) => ({ state: 'open', ...ROUND.results[i], place })),
});

export function noteResult(result) {
  ROUND.results[ROUND.at] = result;
}

export function recordRound(progress) {
  const id = topicSkill(ROUND.topic);
  ROUND.before ??= { record: progress.skills?.[id] };
  const skills = { ...progress.skills, [id]: ROUND.before.record };
  return recordTopicRound({ ...progress, skills }, ROUND.topic, roundState().results);
}

const countName = (at, of) =>
  of > 1 ? [`Stelle ${at + 1} von ${of}`, `Place ${at + 1} of ${of}`] : ['Diese Stelle', 'This place'];

function roundLesson(at, of, about) {
  const [de, en] = countName(at, of);
  return {
    again: true,
    mode: 'free',
    hud: 'city',
    minutes: 1,
    needStop: false,
    needInd: false,
    needLook: false,
    icon: '↺',
    de,
    en,
    shortDe: de,
    shortEn: en,
    ...about,
  };
}

export function againLesson(place, at, of) {
  const { de, en } = faultTitle(place.fault);
  const spot = retrySpot(place.back);
  return roundLesson(at, of, {
    id: 'again',
    code: place.code,
    minDist: spot.goal,
    goalDe: `Hier war es: ${de}. Gleiche Stelle, gleicher Weg.`,
    goalEn: `This is where it happened: ${en}. Same place, same way.`,
    aboutDe: de,
    aboutEn: en,
    spot,
  });
}

export function topicLesson(topicId, place, at, of) {
  const [[taskDe, tipDe], [taskEn, tipEn]] = goalOf(TOPIC_BY_ID[topicId], place.kind);
  const [aboutDe, aboutEn] = place.name;
  return roundLesson(at, of, {
    id: 'topic',
    topic: topicId,
    place,
    minDist: place.metres,
    task: { taskDe, taskEn, tipDe, tipEn },
    goalDe: `${taskDe}. ${tipDe}`,
    goalEn: `${taskEn}. ${tipEn}`,
    aboutDe,
    aboutEn,
    spot: { ...place.spot, stage: place.stage },
  });
}

export function lessonAgain(at) {
  const place = ROUND.places[at];
  if (!place) return null;
  ROUND.at = at;
  return ROUND.topic
    ? topicLesson(ROUND.topic, place, at, ROUND.places.length)
    : againLesson(place, at, ROUND.places.length);
}
