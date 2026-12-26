import { busEmit } from '../core/events.js';

const AT_ONCE = 4;
export const LONGEST_SILENCE = 30000;

export function streetParts(onChange) {
  const waiting = [];
  let open = false;
  let running = 0;
  let viewFirst = false;
  let sealed = false;
  let ended = null;
  let heard = 0;
  const state = { done: 0, total: 1, drivable: false, whole: false };

  function tell() {
    heard++;
    onChange(state.done, state.total);
    if (sealed && !running && !waiting.length) ended?.();
  }

  function next() {
    while (open && running < AT_ONCE && waiting.length) {
      running++;
      const { load, steps } = waiting.shift();
      let told = 0;
      const step = () => {
        if (told >= steps - 1) return;
        told++;
        if (!viewFirst) state.done++;
        tell();
      };
      Promise.resolve()
        .then(() => load(step))
        .catch((error) => console.warn('Part of the street not loaded', error))
        .then(() => {
          running--;
          if (!viewFirst) state.done += steps - told;
          told = steps;
          next();
          tell();
        });
    }
  }

  return {
    state,
    later(load, steps = 1) {
      if (!viewFirst) state.total += steps;
      waiting.push({ load, steps });
      next();
    },
    async driverView(prepare) {
      viewFirst = true;
      running++;
      Object.assign(state, { done: 0, total: 1 });
      try {
        await prepare((done, total) => {
          Object.assign(state, { done, total });
          tell();
        });
      } catch (error) {
        console.warn('View of the driver not prepared', error);
      }
      running--;
      state.done = state.total;
      state.drivable = open = true;
      next();
      tell();
    },
    start() {
      performance.mark('street-parts');
      open = true;
      next();
    },
    async finish(prepare) {
      sealed = true;
      if (!viewFirst) open = true;
      next();
      await new Promise((ok) => {
        let before = -1;
        let timer;
        ended = () => {
          clearTimeout(timer);
          ok(null);
        };
        const watch = () => {
          if (heard === before) return ended();
          before = heard;
          timer = setTimeout(watch, LONGEST_SILENCE);
        };
        watch();
        tell();
      });
      try {
        await prepare?.();
      } catch (error) {
        console.warn('Street not prepared', error);
      }
      state.done = state.total;
      state.drivable = state.whole = true;
      onChange(state.done, state.total);
    },
  };
}

export const STREET = streetParts((done, total) => busEmit('streetPart', done, total));
