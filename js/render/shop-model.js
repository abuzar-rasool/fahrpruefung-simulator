const defaultFront = { door: 1.42, frame: 0x363b3c, depth: 0.19 };
const grocery = { door: 2.55, frame: 0x40474c, depth: 0.31, sliding: true, canopy: 1.05, trim: 0x932933 };
const pharmacy = { door: 1.96, frame: 0xc2c7c6, depth: 0.24, sliding: true, cross: true };
const optics = { door: 1.35, frame: 0x202428, depth: 0.21, offset: 0.24, displays: true };
const food = { door: 1.17, frame: 0x35312b, depth: 0.23, offset: -0.22, canopy: 0.6, trim: 0x553735 };
const retail = { door: 2.2, frame: 0x545e68, depth: 0.26, sliding: true, canopy: 0.85, trim: 0x626671 };

export function shopModel(name, kind) {
  if (/apotheke/i.test(name)) return pharmacy;
  if (kind === 4 || /fielmann|optik/i.test(name)) return optics;
  if (/^(REWE|EDEKA|Lidl|ALDI|Penny|Netto|tegut|Kaufland)\b/i.test(name) || kind === 13) return grocery;
  if (/^(dm|Woolworth|TEDi|Rossmann)\b/i.test(name)) return retail;
  if (kind === 11) return retail;
  if ([0, 3, 5, 8, 15].includes(kind) || /Pizza|KFC|döner|Ziyafat/i.test(name)) return food;
  return defaultFront;
}

export function shopPortal(g, point, spec, centre, span, top, clearance) {
  const box = (c, l, r, d0, d1, y0, y1) => g.color(c).box(point, l, r, d0, d1, y0, y1);
  const half = Math.min(span / 2 - 0.18, spec.door / 2);
  const mid = centre + Math.max(half + 0.15 - span / 2, Math.min(span / 2 - half - 0.15, (spec.offset || 0) * span));
  const depth = spec.depth;
  const h = Math.min(top - 0.13, 2.7);
  const left = centre - span / 2 + 0.05;
  const right = centre + span / 2 - 0.05;
  box(spec.frame, mid - half, mid + half, 0.07, depth, 0.14, h);
  const leaves = spec.door > 1.3 ? 2 : 1;
  for (let i = 0; i < leaves; i++) {
    const u = mid - half + (i * 2 * half) / leaves;
    const end = u + (2 * half) / leaves;
    box(0x435361, u + 0.055, end - 0.055, depth, depth + 0.015, 0.24, h - 0.13);
    if (spec.sliding) box(0xb7c4c7, u + 0.055, end - 0.055, depth + 0.015, depth + 0.025, 1.12, 1.19);
    else {
      const grip = i === 0 ? end - 0.15 : u + 0.15;
      box(0xd0cec2, grip - 0.02, grip + 0.02, depth + 0.015, depth + 0.08, 0.86, 1.57);
    }
  }
  if (spec.sliding) box(0x282f34, mid - half, mid + half, depth, depth + 0.07, h - 0.16, h);
  if (spec.displays && mid - half - left > 1.3) {
    box(0xe4ddca, left, mid - half, 0.08, 0.21, 0.19, 0.65);
    for (let i = 1; i <= 3; i++) box(0xcfd4d4, left, mid - half, 0.1, 0.16, 0.66 + i * 0.32, 0.69 + i * 0.32);
  }
  if (spec.canopy && clearance > 0.45) {
    const reach = Math.min(clearance - 0.05, spec.canopy);
    box(0xb5b0a7, left, right, 0.1, reach, top - 0.12, top - 0.035);
    box(spec.trim, left, right, reach, reach + 0.05, top - 0.135, top);
  }
  if (spec.cross && clearance > 1.1 && span > 3.4) {
    const u = left + 0.25;
    box(0x383c3d, u - 0.045, u + 0.045, 0.12, 0.85, top + 0.17, top + 0.24);
    box(0x087341, u - 0.09, u + 0.09, 0.53, 0.81, top - 0.22, top + 0.64);
    box(0x087341, u - 0.09, u + 0.09, 0.26, 1.08, top + 0.07, top + 0.35);
  }
  return mid;
}
