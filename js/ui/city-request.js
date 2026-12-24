import { APP } from './actions.js';
import { officialName } from './city-search.js';

const KEY = 'fahrsimRequests';
const sentHere = new Set();

function sentBefore() {
  try {
    const names = JSON.parse(sessionStorage.getItem(KEY) || '[]');
    return Array.isArray(names) ? names : [];
  } catch (e) {
    return [];
  }
}

function remember(name) {
  sentHere.add(name);
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...new Set([...sentBefore(), name])]));
  } catch (e) {}
}

export const wasRequested = (town) => {
  const name = officialName(town);
  return sentHere.has(name) || sentBefore().includes(name);
};

export const canRequest = (town) => wasRequested(town) || APP.takesRequests();

export function requestTown(town) {
  if (wasRequested(town)) return true;
  if (!APP.requestCity(officialName(town))) return false;
  remember(officialName(town));
  return true;
}
