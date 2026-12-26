const STEP_MS = 8;
const SHADER_STEP_MS = 24;

export function patientPipelines(renderer) {
  const { backend, _nodes: nodes } = renderer;
  const create = backend.createRenderPipeline;
  const drawObject = renderer._renderObjectDirect;
  const waiting = new Set();
  let open = false;
  let patient = false;
  let left = Infinity;
  let made = 0;
  let missing = 0;
  backend.createRenderPipeline = function (renderObject, promises = null) {
    if (promises || !patient) return create.call(this, renderObject, promises);
    const compiling = [];
    create.call(this, renderObject, compiling);
    for (const done of compiling) {
      waiting.add(done);
      done.then(() => {
        waiting.delete(done);
        made++;
      });
    }
  };
  renderer._renderObjectDirect = function (object, material, scene, camera, lights, group, clipping, pass) {
    if (!patient || left === Infinity) return drawObject.apply(this, arguments);
    const wanted = this._objects.get(
      object,
      material,
      scene,
      camera,
      lights,
      this._currentRenderContext,
      clipping,
      pass,
    );
    if (nodes.get(wanted).nodeBuilderState) return drawObject.apply(this, arguments);
    if (left <= 0) {
      missing++;
      return;
    }
    const from = performance.now();
    drawObject.apply(this, arguments);
    left -= performance.now() - from;
  };
  return {
    draw(picture, longest = SHADER_STEP_MS) {
      open = true;
      left = longest;
      missing = 0;
      try {
        picture();
      } finally {
        open = false;
        left = Infinity;
      }
    },
    everyPicture(paint) {
      const before = patient;
      patient = open;
      try {
        paint();
      } finally {
        patient = before;
      }
    },
    async drawUntilReady(picture, longest, tell, most = 6) {
      const before = made;
      for (let round = 0; round < most;) {
        this.draw(picture, longest());
        const all = made - before + waiting.size + missing;
        tell(made - before, all);
        if (missing) await rest();
        else if (waiting.size) {
          round++;
          for (const done of waiting) done.then(() => tell(made - before, all));
          await Promise.all(waiting);
        } else return true;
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
export const impatient = {
  draw: (picture, longest = Infinity) => longest && picture(),
  everyPicture: (paint) => paint(),
};
