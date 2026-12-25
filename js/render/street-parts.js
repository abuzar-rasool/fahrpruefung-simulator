import { busEmit } from '../core/events.js';

const AT_ONCE = 4;
export const LONGEST_SILENCE = 30000;

export function streetParts(onChange) {
  const waiting = [];
  let open = false;
  let running = 0;
  let sealed = false;
  let whole = null;
  const state = { done: 0, total: 1, whole: false };

  function tell() {
    onChange(state.done, state.total);
    if (sealed && state.done === state.total - 1) whole?.();
  }

  function next() {
    while (open && running < AT_ONCE && waiting.length) {
      running++;
      const { load, steps, ok } = waiting.shift();
      let told = 0;
      const step = () => {
        if (told >= steps - 1) return;
        told++;
        state.done++;
        tell();
      };
      Promise.resolve()
        .then(() => load(step))
        .catch((error) => console.warn('Part of the street not loaded', error))
        .then((result) => {
          running--;
          state.done += steps - told;
          told = steps;
          ok(result);
          next();
          tell();
        });
    }
  }

  return {
    state,
    later(load, steps = 1) {
      state.total += steps;
      return new Promise((ok) => {
        waiting.push({ load, steps, ok });
        next();
      });
    },
    first(load, steps = 1) {
      state.total += steps;
      waiting.unshift({ load, steps, ok: () => {} });
      next();
    },
    start() {
      performance.mark('street-parts');
      open = true;
      next();
    },
    async finish(prepare) {
      open = sealed = true;
      next();
      await new Promise((ok) => {
        let before = -1;
        let timer;
        whole = () => {
          clearTimeout(timer);
          ok(null);
        };
        const watch = () => {
          if (state.done === before) return whole();
          before = state.done;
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
      state.whole = true;
      onChange(state.done, state.total);
    },
  };
}

export const STREET = streetParts((done, total) => busEmit('streetPart', done, total));
