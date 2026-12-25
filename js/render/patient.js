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
export function wholeShaders(nodes, nothingIsDrawn = () => false) {
  const inSteps = nodes.getForRenderAsync;
  nodes.getForRenderAsync = async (renderObject, pause) =>
    nothingIsDrawn() ? inSteps.call(nodes, renderObject, pause) : nodes.getForRender(renderObject);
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
export const impatient = { draw: (picture) => picture() };
