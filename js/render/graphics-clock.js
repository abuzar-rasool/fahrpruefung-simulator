const SAMPLE_EVERY = 4;
const LONGEST = 1000;
const IN_FLIGHT = 3;
const SETTLING = 8;

function queueClock(queue) {
  let waiting = 0;
  let doneAt = 0;
  let latest = null;
  let round = 0;
  let settling = 0;
  let skipped = false;
  return {
    restart() {
      round++;
      latest = null;
      settling = SETTLING;
    },
    begin() {},
    end() {
      skipped = waiting >= IN_FLIGHT;
      if (skipped) return;
      const sentAt = performance.now();
      const own = round;
      waiting++;
      queue.onSubmittedWorkDone().then(
        () => {
          const now = performance.now();
          waiting--;
          if (own === round) {
            if (!settling) latest = now - Math.max(sentAt, doneAt);
            else settling = waiting || skipped ? settling - 1 : 0;
          }
          doneAt = now;
        },
        () => waiting--,
      );
    },
    read() {
      const ms = latest;
      latest = null;
      return ms;
    },
  };
}

function queryClock(gl, timer) {
  const query = gl.createQuery();
  let state = 'idle';
  let frame = 0;
  let stale = false;
  return {
    restart() {
      stale = state === 'waiting';
    },
    begin() {
      if (state !== 'idle' || frame++ % SAMPLE_EVERY) return;
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      state = 'open';
    },
    end() {
      if (state !== 'open') return;
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      state = 'waiting';
    },
    read() {
      if (state !== 'waiting' || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return null;
      state = 'idle';
      if (stale) {
        stale = false;
        return null;
      }
      const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      return gl.getParameter(timer.GPU_DISJOINT_EXT) || !(ms > 0 && ms < LONGEST) ? null : ms;
    },
  };
}

export function graphicsClock(renderer) {
  const queue = renderer.isWebGPURenderer && renderer.backend?.device?.queue;
  if (queue?.onSubmittedWorkDone) return queueClock(queue);
  const gl = renderer.isWebGLRenderer && renderer.getContext();
  const timer = gl && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (timer) return queryClock(gl, timer);
  return { restart() {}, begin() {}, end() {}, read: () => null };
}

export function pictureWork(clock) {
  let side = null;
  let script = null;
  return {
    of(next) {
      if (next !== side) {
        side = next;
        script = null;
        clock.restart();
      }
      return { script, graphics: clock.read() };
    },
    measure(draw, startedAt) {
      clock.begin();
      try {
        draw();
      } finally {
        clock.end();
      }
      script = performance.now() - startedAt;
    },
  };
}
