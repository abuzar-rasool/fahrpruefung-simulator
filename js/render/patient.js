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
export function wholeShaders(nodes) {
  nodes.getForRenderAsync = async (renderObject) => nodes.getForRender(renderObject);
}
export const impatient = { draw: (picture) => picture() };
