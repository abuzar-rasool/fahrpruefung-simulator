export const COUNTRY_AUTOBAHN = {
  s0: -700,
  s1: 3700,
  dMed: -700,
  laneE: [-692.375, -696.125],
  laneW: [-707.625, -703.875],
  dAux: -688.75,
  dAuxOuter: -686.3,
  dEdgeE: -690.5,
  dLaneSep: -694.25,
  dMedE: -698,
  dOuterE: -687.6,
  accel: [630, 880],
  decel: [2200, 2400],
  taper: 40,
  joins: [
    [590, 645],
    [2390, 2450],
  ],
  exitCall: 1650,
  backTo: 1700,
  indicateExit: 2110,
  shoulderCheckExit: 2170,
};

export function straightFrame() {
  return {
    straight: true,
    local: (x, z) => ({ s: x, d: z }),
    world: (s, d) => ({ x: s, z: d }),
    worldHeading: (s, h) => h,
    localHeading: (s, h) => h,
  };
}

export const closing = (drop, s) => {
  if (!drop) return 0;
  const t = Math.min(1, Math.max(0, (s - drop[1]) / 40));
  return t * t * (3 - 2 * t);
};

export function polyFrame(poly, dBase, shiftAt = (_s) => 0) {
  return {
    straight: false,
    local(x, z) {
      const pr = poly.project(x, z);
      return { s: pr.s, d: dBase + pr.d - shiftAt(pr.s) };
    },
    world(s, d) {
      const q = poly.at(s);
      const o = d - dBase + shiftAt(s);
      return { x: q.x - q.dz * o, z: q.z + q.dx * o };
    },
    worldHeading: (s, h) => h + poly.heading(s),
    localHeading: (s, h) => h - poly.heading(s),
  };
}

export function makeCarriageway(spec, frame = straightFrame()) {
  return { on: true, accel: null, exits: {}, limitAt: () => Infinity, levelAt: () => 0, ...spec, ...frame };
}

export const CW = makeCarriageway(COUNTRY_AUTOBAHN);

export const entryS = () => (CW.accel ? CW.accel[0] : CW.exits[Object.keys(CW.exits)[0]]);

export function useCarriageway(spec, frame) {
  for (const k of Object.keys(CW)) delete CW[k];
  Object.assign(CW, makeCarriageway(spec, frame));
  return CW;
}

export function noCarriageway() {
  useCarriageway(COUNTRY_AUTOBAHN);
  CW.on = false;
}

export const rightEdge = (s) => CW.dEdgeE - (CW.drop ? CW.dropN * CW.lw * closing(CW.drop, s) : 0);
export const laneClosed = (s) => !!CW.drop && s >= CW.drop[1];
export const laneEnding = (s) => !!CW.drop && s >= CW.drop[0];
