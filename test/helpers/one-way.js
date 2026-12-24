import { MAP } from '../../js/core/map.js';

const SLOW = 30;

export function openOneWays() {
  for (const e of MAP.edgeList) if (e.oneway && e.limit <= SLOW) e.cf = true;
}
