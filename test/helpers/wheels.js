export const WHEELS = {
  'G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)': { clutch: 1, gas: 2, brake: 5 },
  '046d-c29b-G27 Racing Wheel': { clutch: 1, gas: 2, brake: 3 },
  '46d-c299-G25 Racing Wheel': { clutch: 1, gas: 2, brake: 5 },
  'G920 Driving Force Racing Wheel for Xbox One (Vendor: 046d Product: c262)': { gas: 1, brake: 2, clutch: 5 },
  'Thrustmaster T150 (Vendor: 044f Product: b677)': { brake: 1, gas: 5, clutch: 6 },
  '044f-b696-Thrustmaster T248': { brake: 1, gas: 2, clutch: 3 },
};

export function wheelPad(id, pedals, { index = 0, rest = 1, hat = 1.2857 } = {}) {
  const axes = Array(10).fill(0);
  axes[9] = hat;
  for (const axis of Object.values(pedals)) axes[axis] = rest;
  const buttons = Array.from({ length: 25 }, () => ({ pressed: false, value: 0 }));
  return { id, index, connected: true, mapping: '', axes, buttons };
}
