const STEP_MS = 8;
const SHADER_STEP_MS = 24;

export function patientPipelines(backend) {
  const create = backend.createRenderPipeline;
  const waiting = new Set();
  let patient = false;
  backend.createRenderPipeline = function (renderObject, promises = null) {
    if (promises || !patient) return create.call(this, renderObject, promises);
    const compiling = [];
    create.call(this, renderObject, compiling);
    for (const done of compiling) {
      waiting.add(done);
      done.then(() => waiting.delete(done));
    }
  };
  return {
    draw(picture) {
      patient = true;
      try {
        picture();
      } finally {
        patient = false;
      }
    },
    async drawUntilReady(picture, most = 6) {
      for (let round = 0; round < most; round++) {
        this.draw(picture);
        if (!waiting.size) return true;
        await Promise.all(waiting);
      }
      return false;
    },
  };
}
export function wholeShaders(nodes, mayPause = () => false) {
  const inSteps = nodes.getForRenderAsync;
  nodes.getForRenderAsync = async (renderObject, pause) => {
    if (!mayPause()) return nodes.getForRender(renderObject);
    let from = performance.now();
    return inSteps.call(nodes, renderObject, async () => {
      if (performance.now() - from < SHADER_STEP_MS) return;
      await pause();
      from = performance.now();
    });
  };
}
export function drawnInShares(renderer) {
  const whole = renderer.renderObject;
  return (share, shares, picture) => {
    renderer.renderObject = function (object, ...how) {
      if (object.id % shares === share) whole.call(this, object, ...how);
    };
    try {
      picture();
    } finally {
      renderer.renderObject = whole;
    }
  };
}
export const rest = () => new Promise((ok) => setTimeout(ok, 0));
export async function inSteps(steps, pause = rest) {
  let from = performance.now();
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
    if (performance.now() - from < STEP_MS) continue;
    await pause();
    from = performance.now();
  }
}
export function* measuring(scene) {
  const geometries = new Set();
  scene.traverse(({ geometry }) => geometry?.attributes?.position && geometries.add(geometry));
  for (const geometry of geometries) {
    if (geometry.boundingSphere) continue;
    geometry.computeBoundingSphere();
    yield;
  }
}
export const impatient = { draw: (picture) => picture() };
