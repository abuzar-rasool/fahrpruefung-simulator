const SAMPLE_EVERY = 4;
const LONGEST = 1000;

function queueClock(queue) {
  let waiting = 0;
  let doneAt = 0;
  let latest = null;
  return {
    begin() {},
    end() {
      if (waiting >= 3) return;
      const sentAt = performance.now();
      waiting++;
      queue.onSubmittedWorkDone().then(
        () => {
          const now = performance.now();
          latest = now - Math.max(sentAt, doneAt);
          doneAt = now;
          waiting--;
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
  return {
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
  return { begin() {}, end() {}, read: () => null };
}
