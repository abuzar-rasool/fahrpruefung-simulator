export const FACADE_CODE = `
mat4 facade(vec2 at, vec2 span, vec3 eye, vec4 window, vec4 trim, vec4 relief, vec4 room, vec4 build, vec3 paint, float height, float along) {
  vec2 cell = vec2(floor(at.x), max(floor(at.y), 0.0));
  vec2 p = vec2(at.x - cell.x - 0.5, at.y - cell.y);
  float seed = build.y;
  float flags = floor(build.x / 64.0);
  float floors = build.x - flags * 64.0;
  float gable = step(0.5, flags - 2.0 * floor(flags * 0.5));
  float attic = step(1.5, flags);
  float column = facadeHash(vec2(cell.x, floor(seed * 911.0)));
  float chance = facadeHash(cell * vec2(1.0, 3.7) + floor(seed * 677.0) * 0.37);
  float habit = facadeHash(cell * vec2(7.1, 1.3) + floor(seed * 419.0) * 0.53);
  float under = 1.0 - step(floors, cell.y);
  float middle = 1.0 - step(0.6, abs(cell.x + 0.5 - build.z * 0.5));
  float roofed = (1.0 - under) * attic * middle * (1.0 - step(floors + 1.0, cell.y));
  float present = max(under, roofed) * step(room.w, column) * step(0.001, window.x) * step(0.5, build.z);
  float narrow = step(column, 0.34) * step(0.001, relief.y) * step(1.5, build.z);
  float hw = window.x * mix(1.0, 1.0 - relief.y, narrow) * mix(1.0, 0.72, roofed);
  float low = window.y;
  float arch = facadeIs(relief.z, 5.0);
  float top = window.z - arch * 0.09 * min(p.x * p.x / (hw * hw + 0.0001), 1.6);
  float panes = max(1.0, trim.y - narrow);
  float wy = span.y * 3.0;
  float period = facadeIs(relief.z, 2.0);
  float seen = step(1.5, build.w);
  float code = floor(build.w + 0.5) - 1.5;
  float red = floor(code / 144.0);
  float green = floor(code / 12.0) - red * 12.0;
  float blue = floor(code - (red * 12.0 + green) * 12.0);
  vec3 seenTrim = pow(max(vec3(red, green, blue) / 11.0, vec3(0.0, 0.0, 0.0)), vec3(2.2, 2.2, 2.2));
  float stone = step(0.7, seed) * max(period, facadeIs(relief.z, 1.0)) * (1.0 - seen);
  vec3 bright = mix(paint, vec3(0.68, 0.65, 0.58), 0.62);
  vec3 sandstone = mix(vec3(0.42, 0.31, 0.19), vec3(0.27, 0.115, 0.08), step(0.85, seed));
  vec3 trimming = mix(mix(bright, sandstone, stone), seenTrim, seen);

  vec3 wall = paint;
  float seams = facadeIs(relief.z, 1.0);
  float course = fract(at.y * 7.0);
  wall *= 1.0 - 0.3 * seams * step(0.0, at.y) * facadeBox(course, 0.0, 0.1, span.y * 7.0);
  float plate = facadeIs(relief.z, 3.0) * step(0.0, at.y);
  float edge = facadeBox(abs(p.x), 0.492, 0.51, span.x) + facadeBox(p.y, -0.01, 0.012, span.y) + facadeBox(p.y, 0.988, 1.01, span.y);
  wall *= 1.0 - 0.45 * plate * min(edge, 1.0);
  float metal = step(2.5, relief.w);
  float rib = facadeBox(fract(along * 3.2), 0.0, 0.32, span.x * 9.3);
  wall *= 1.0 - metal * (0.26 * rib - 0.05);
  float spandrel = facadeIs(relief.z, 4.0) * under * step(0.0, at.y);
  float panel = facadeBox(p.x, -0.499, 0.499, span.x) * (1.0 - facadeBox(p.y, low - 0.03, top + 0.03, span.y));
  vec3 accent = mix(mix(paint * 0.55, vec3(0.06, 0.075, 0.085), step(0.5, seed)), seenTrim, seen);
  wall = mix(wall, accent, spandrel * panel * max(seen, step(0.35, fract(seed * 7.3))) * step(cell.y + 0.5, floors) * 0.85);

  float ledge = facadeBox(at.y, 0.985, 1.04, span.y) * period;
  float ledgeShade = facadeBox(at.y, 0.935, 0.985, span.y) * max(period, seams);
  wall = mix(wall, trimming, ledge * step(1.5, floors));
  wall *= 1.0 - 0.38 * ledgeShade * step(1.5, floors);
  float hem = facadeBox(at.y, floors - 0.13, floors, span.y) * period * (1.0 - gable);
  wall = mix(wall, trimming, hem);
  float eaves = (1.0 - gable) * smoothstep(0.34, 0.0, floors - at.y) * step(at.y, floors);
  wall *= 1.0 - 0.3 * eaves * eaves;

  float splash = 1.0 - smoothstep(0.3, 1.7, height);
  wall *= 1.0 - 0.12 * splash;
  float footing = mix(0.46, 0.86, max(seams, stone));
  float plinth = facadeBox(height, -2.0, footing, wy) * (1.0 - step(0.5, cell.y));
  float solid = step(2.5, room.x);
  vec3 base = mix(paint * 0.4 + vec3(0.03, 0.03, 0.028), min(sandstone * 0.85, paint * 0.7), max(seams, stone) * step(0.45, seed));
  base = mix(base, seenTrim * 0.75, seen);
  float opened = facadeBox(p.x, 0.0 - hw, hw, span.x) * present * step(low, 0.05);
  wall = mix(wall, base, plinth * (1.0 - opened));
  wall += 0.05 * facadeBox(height, footing - 0.05, footing, wy) * (1.0 - opened) * (1.0 - step(1.0, at.y));

  float hood = facadeBox(p.x, 0.0 - hw - trim.x - 0.03, hw + trim.x + 0.03, span.x) * period * present * under;
  float lintel = top + trim.x * 0.9;
  wall = mix(wall, trimming, hood * facadeBox(p.y, lintel + 0.012, lintel + 0.05, span.y));
  wall *= 1.0 - 0.34 * hood * facadeBox(p.y, lintel - 0.004, lintel + 0.012, span.y);
  float frameX = facadeBox(p.x, 0.0 - hw - trim.x, hw + trim.x, span.x);
  float surround = frameX * facadeBox(p.y, low - trim.x * 0.7, top + trim.x * 0.9, span.y) * present * step(0.004, trim.x);
  wall = mix(wall, trimming, surround * 0.92);

  float raised = step(0.1, low) * present;
  float sillX = facadeBox(p.x, 0.0 - hw - 0.022, hw + 0.022, span.x) * raised;
  float drip = max(facadeBox(p.x, 0.0 - hw - 0.022, 0.016 - hw, span.x), facadeBox(p.x, hw - 0.016, hw + 0.022, span.x));
  float below = max(low - 0.035 - p.y, 0.0);
  wall *= 1.0 - (0.13 * drip + 0.05 * sillX) * raised * step(0.0001, below) * exp(0.0 - below * 11.0);
  wall *= 1.0 - 0.4 * sillX * facadeBox(p.y, low - 0.062, low - 0.032, span.y);
  wall = mix(wall, mix(vec3(0.5, 0.49, 0.46), trimming, max(period, seen)), sillX * facadeBox(p.y, low - 0.032, low + 0.002, span.y));

  float leafW = hw * 0.98;
  float leaves = facadeBox(abs(p.x), hw + 0.012, hw + 0.012 + leafW, span.x) * facadeBox(p.y, low, top, span.y);
  vec3 leaf = mix(vec3(0.045, 0.11, 0.07), vec3(0.17, 0.075, 0.035), step(0.35, seed));
  leaf = mix(leaf, vec3(0.13, 0.17, 0.2), step(0.62, seed));
  leaf = mix(leaf, vec3(0.42, 0.4, 0.36), step(0.84, seed));
  float slat = facadeBox(fract(p.y * 24.0), 0.0, 0.35, span.y * 24.0);
  float stile = facadeBox(abs(abs(p.x) - hw - 0.012 - leafW * 0.5), leafW * 0.4, leafW * 0.5, span.x);
  wall = mix(wall, leaf * (1.0 - 0.42 * slat * (1.0 - stile)), leaves * relief.x * present);

  vec2 slope = clamp(eye.xy / max(eye.z, 0.2), vec2(-3.0, -3.0), vec2(3.0, 3.0));
  vec2 q = p - slope * window.w * vec2(0.345, 0.333);
  float hole = facadeBox(p.x, 0.0 - hw, hw, span.x) * facadeBox(p.y, low, top, span.y) * present;
  float back = facadeBox(q.x, 0.0 - hw, hw, span.x) * facadeBox(q.y, low, top, span.y);
  vec3 reveal = mix(paint, bright, 0.35) * mix(mix(0.62, 0.3, step(top, q.y)), 0.9, step(q.y, low));
  float shade = 0.5 + 0.5 * smoothstep(0.0, 0.1, top - q.y) * (0.72 + 0.28 * smoothstep(0.0, 0.05, hw - abs(q.x)));

  float drawn = step(habit, room.y) * step(0.3, facadeHash(cell + 5.3 + seed));
  float shut = top - (top - low) * mix(0.18, 1.0, step(0.75, chance) + (1.0 - step(0.75, chance)) * chance) * drawn;
  float roller = facadeBox(q.y, shut, top + 1.0, span.y) * drawn;
  float lath = facadeBox(fract(q.y * 58.0), 0.0, 0.3, span.y * 58.0);
  vec3 laths = vec3(0.5, 0.49, 0.46) * (0.94 - 0.24 * lath);

  float fine = span.x * panes / (2.0 * hw + 0.0001);
  float across = fract((q.x + hw) / (2.0 * hw + 0.0001) * panes);
  float bar = 0.021 * panes / (2.0 * hw + 0.0001);
  float lights = mix(facadeBox(across, bar, 1.0 - bar, fine), 1.0 - 2.0 * bar, smoothstep(0.35, 0.8, fine));
  lights *= facadeBox(q.y, low + 0.024, top - 0.024, span.y);
  lights *= 1.0 - step(0.001, trim.z) * facadeBox(q.y, top - trim.z - 0.016, top - trim.z, span.y);
  float woody = step(1.5, trim.w) * step(0.55, fract(seed * 13.7));
  float darkish = facadeIs(trim.w, 1.0);
  vec3 frame = mix(vec3(0.66, 0.65, 0.62), vec3(0.15, 0.07, 0.035), woody);
  frame = mix(frame, vec3(0.045, 0.052, 0.058), darkish);

  vec3 surface = mix(wall, reveal, hole);
  surface = mix(surface, frame * shade, hole * back);
  surface = mix(surface, laths * shade, hole * back * roller);

  float leafline = facadeBox(fract(q.y * 7.5), 0.0, 0.09, span.y * 7.5);
  vec3 gate = mix(vec3(0.52, 0.52, 0.5), vec3(0.23, 0.27, 0.3), step(0.4, seed));
  gate = mix(gate, vec3(0.2, 0.1, 0.055), step(0.75, seed));
  surface = mix(surface, gate * (1.0 - 0.45 * leafline) * shade, hole * back * solid);

  float glass = hole * back * lights * (1.0 - roller) * (1.0 - solid);
  float work = facadeIs(room.x, 1.0);
  float shop = facadeIs(room.x, 2.0);
  float kind = step(0.12, chance) + step(0.34, chance) + step(0.46, chance);
  kind = mix(kind, 3.0 - 2.0 * step(chance, 0.3), max(work, shop));
  float fold = 0.86 + 0.14 * sin(q.x * 88.0) * (1.0 - smoothstep(0.02, 0.05, span.x));
  float side = smoothstep(0.55, 0.85, abs(q.x) / (hw + 0.0001)) * step(0.55, habit) * (1.0 - max(work, shop));
  vec3 inside = vec3(0.34, 0.32, 0.28) * fold;
  inside = mix(inside, vec3(0.27, 0.285, 0.3) * fold, step(0.5, kind));
  float blind = facadeBox(fract(q.y * 34.0), 0.0, 0.45, span.y * 34.0);
  inside = mix(inside, vec3(0.17, 0.175, 0.17) * (1.0 - 0.5 * blind), step(1.5, kind) * (1.0 - work) + work * step(kind, 1.5) * (1.0 - arch));
  float deep = 0.6 + 0.8 * smoothstep(low, top, q.y);
  inside = mix(inside, mix(vec3(0.026, 0.028, 0.031), vec3(0.2, 0.19, 0.17) * fold, side) * deep, step(2.5, kind));
  inside = mix(inside, vec3(0.03, 0.032, 0.036), arch) * shade;

  float far = smoothstep(0.4, 1.0, max(span.x, span.y * 0.8));
  float share = 2.0 * hw * (window.z - low) * present * 0.72 * (1.0 - solid);
  surface = mix(surface, paint * 0.94, far);
  glass = mix(glass, share, far);

  vec2 view = vec2(q.x / (2.0 * hw + 0.0001), (q.y - low) / (top - low + 0.0001));
  view = vec2(0.5 + (view.x - slope.x * 0.06) * 0.8, 0.06 + (view.y - slope.y * 0.04) * 0.86);
  float dressed = max(ledge * step(1.5, floors), max(hem, hood * step(lintel, p.y) * step(p.y, lintel + 0.05)));
  float covered = max(max(hole, dressed), max(surround, max(leaves * relief.x * present, plinth)));
  float evening = 1.0 - (1.0 - facadeHash(cell * vec2(2.3, 5.9) + floor(seed * 331.0) * 0.71)) * (1.0 - 0.45 * work);
  float glow = mix(0.8 * fold, 0.35 + 0.65 * view.y, step(2.5, kind)) * shade;
  return mat4(vec4(surface, glass), vec4(inside, glow), vec4(clamp(view, vec2(0.03, 0.03), vec2(0.97, 0.97)), kind, evening), vec4(covered, seams, stone, far));
}
float facadeBox(float x, float a, float b, float w) {
  float r = max(w, 0.0002) * 0.5;
  return clamp((min(x + r, b) - max(x - r, a)) / (2.0 * r), 0.0, 1.0);
}
vec3 facadeReflection(vec3 ray, float tilt) {
  float turn = ray.x / (abs(ray.x) + abs(ray.z) + 0.001) * 9.0 + step(0.0, ray.z) * 40.0;
  float roofline = 0.13 + 0.17 * facadeHash(vec2(floor(turn), 3.0));
  float open = smoothstep(roofline - 0.02, roofline + 0.02, ray.y + (tilt - 0.5) * 0.22);
  vec3 sky = mix(vec3(0.62, 0.7, 0.78), vec3(0.27, 0.41, 0.6), smoothstep(0.1, 0.75, ray.y));
  vec3 houses = mix(vec3(0.1, 0.105, 0.11), vec3(0.21, 0.195, 0.17), facadeHash(vec2(floor(turn), 8.0)));
  return mix(houses, sky, open);
}
float facadeIs(float value, float kind) {
  return 1.0 - step(0.5, abs(value - kind));
}
float facadeHash(vec2 p) {
  vec2 k = fract(p * vec2(0.1031, 0.1137) + vec2(0.31, 0.17));
  k = k + dot(k, k.yx + 33.33);
  return fract((k.x + k.y) * k.x);
}
`;

const WGSL = { float: 'f32', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f', mat4: 'mat4x4f' };

export function toWgsl(code) {
  return code
    .replace(
      /^(float|vec[234]|mat4) (\w+)\(([^)]*)\) \{/gm,
      (all, type, name, args) =>
        'fn ' +
        name +
        '(' +
        args.replace(/(float|vec[234]|mat4) (\w+)/g, (arg, kind, id) => id + ': ' + WGSL[kind]) +
        ') -> ' +
        WGSL[type] +
        ' {',
    )
    .replace(/\b(?:float|vec[234]|mat4) (\w+) = /g, 'var $1 = ')
    .replace(/\b(vec[234]|mat4)\(/g, (all, type) => WGSL[type] + '(');
}

export function toGlsl(code) {
  const heads = [...code.matchAll(/^((?:float|vec[234]|mat4) \w+\([^)]*\)) \{/gm)].map((m) => m[1] + ';');
  return heads.join('\n') + code;
}
