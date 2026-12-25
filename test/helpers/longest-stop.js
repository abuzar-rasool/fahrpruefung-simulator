import { DT } from '../../js/core/state.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';

const STANDING = 0.3;

export function watchStops() {
  const longest = { seconds: 0, at: 0, road: '' };
  let stood = 0;
  return {
    longest,
    step() {
      stood = P.v < STANDING ? stood + DT : 0;
      if (stood <= longest.seconds) return;
      longest.seconds = stood;
      longest.at = EX.t - stood;
      longest.road = P.e?.street || P.e?.id || 'junction';
    },
  };
}

export const stopText = ({ seconds, at, road }) =>
  `longest stop ${Math.round(seconds)} s@${Math.round(at)} ${road}`.trim();
