const SEAT = { height: 0.01, forward: -0.1 };
const WIDE_WINDOW = 1.77;
const ANGLE = { normal: 64, wide: 72, widest: 120 };
const RADIANS = Math.PI / 180;

const upright = (across, aspect) => (2 * Math.atan(Math.tan((across * RADIANS) / 2) / aspect)) / RADIANS;

function angleFor(aspect) {
  return Math.min(aspect < WIDE_WINDOW ? ANGLE.normal : ANGLE.wide, upright(ANGLE.widest, aspect));
}

export const driverView = ({ seatH, seatX, fov }, aspect) => ({
  seatH: seatH ?? SEAT.height,
  seatX: seatX ?? SEAT.forward,
  fov: fov ?? angleFor(aspect),
});
