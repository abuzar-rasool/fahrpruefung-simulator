import * as THREE from 'three';
import { worldKey, WORLD_SIZE } from '../core/world-format.js';
import { decodeCover, greenCell } from '../core/cover.js';
import { mapBytes } from '../core/map-file.js';

const SIZE = 1024;
const REFILL = 260;
const JUMP = 700;
const ROWS = 32;

export async function loadCover(base, info) {
  if (!info) return null;
  try {
    const res = await fetch(base + info.file);
    if (!res.ok) throw new Error(String(res.status));
    return coverWindow(decodeCover(await mapBytes(res)));
  } catch (err) {
    console.warn('Ground cover unavailable', err);
    return null;
  }
}

export function worldCover(meta, current) {
  const { x0, z0, cell } = meta;
  const fillRow = (dst, offset, i, j, count) => {
    const z = z0 + j * cell;
    const cells = current().cells;
    const end = i + count;
    while (i < end) {
      const x = x0 + i * cell;
      const block = cells.get(worldKey(x, z))?.local.cover;
      const until = Math.min(
        end,
        Math.max(i + 1, Math.ceil(((Math.floor(x / WORLD_SIZE) + 1) * WORLD_SIZE - x0) / cell)),
      );
      if (!block) {
        dst.fill(255, offset, offset + until - i);
        offset += until - i;
        i = until;
      } else {
        for (; i < until; i++) dst[offset++] = greenCell(block, i - block.i0, j - block.j0) * 255;
      }
    }
  };
  return coverWindow({ ...meta, fillRow, current });
}

export function coverWindow(cover) {
  let spare = new Uint8Array(SIZE * SIZE);
  const map = new THREE.DataTexture(new Uint8Array(SIZE * SIZE).fill(255), SIZE, SIZE, THREE.RedFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  const at = { value: new THREE.Vector4(0, 0, 1 / (SIZE * cover.cell), 1) };
  const whole = !cover.current && Math.max(cover.w, cover.h) <= SIZE - 2;
  let centre = null;
  let next = null;
  const away = (from, x, z) => Math.max(Math.abs(from.x - x), Math.abs(from.z - z));

  function fill(rows, busy) {
    const end = Math.min(SIZE, next.row + rows);
    for (; next.row < end; next.row++)
      if (cover.fillRow) cover.fillRow(spare, next.row * SIZE, next.i0, next.j0 + next.row, SIZE);
      else
        for (let i = 0; i < SIZE; i++)
          spare[next.row * SIZE + i] = greenCell(cover, next.i0 + i, next.j0 + next.row) * 255;
    if (next.row < SIZE || busy) return false;
    [map.image.data, spare] = [spare, whole ? null : map.image.data];
    map.needsUpdate = true;
    at.value.x = cover.x0 + next.i0 * cover.cell;
    at.value.y = cover.z0 + next.j0 * cover.cell;
    centre = next;
    next = null;
    return true;
  }

  function follow(x, z, busy = false) {
    if (whole && centre) return false;
    const far = !centre || away(centre, x, z) > JUMP;
    const cells = cover.current?.().cells;
    if (!next || next.cells !== cells || (far && away(next, x, z) > REFILL)) {
      if (centre && centre.cells === cells && away(centre, x, z) < REFILL) return false;
      const i0 = whole ? (cover.w - SIZE) >> 1 : Math.round((x - cover.x0) / cover.cell) - SIZE / 2;
      const j0 = whole ? (cover.h - SIZE) >> 1 : Math.round((z - cover.z0) / cover.cell) - SIZE / 2;
      next = { x, z, i0, j0, row: 0, cells };
    }
    return fill(far ? SIZE : ROWS, busy && !far);
  }
  return { cover, map, at, follow };
}

export function coverGround(material, view, paving, renderer = null) {
  const gpu = renderer?.gpuSurfaces;
  const plain = !!renderer?.userData?.lowEnd;
  if (gpu) {
    paving.ready.then(() => {
      if (paving.enabled.value) gpu.cover(material, view, paving.map.value, plain);
    });
    return;
  }
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      coverMap: { value: view.map },
      coverAt: view.at,
      coverPavers: paving.map,
      coverReady: paving.enabled,
    });
    sh.vertexShader =
      'varying vec2 coverPoint;\n' +
      sh.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\ncoverPoint = (modelMatrix * vec4(transformed, 1.)).xz;',
      );
    sh.fragmentShader =
      'varying vec2 coverPoint; uniform sampler2D coverMap, coverPavers; uniform vec4 coverAt; uniform float coverReady;\n' +
      sh.fragmentShader.replace(
        '#include <map_fragment>',
        `
        vec3 ground = diffuse;
        #include <map_fragment>
        if (coverReady > 0.) {
          float ragged = (diffuseColor.g / max(ground.g, .001) - .3) * .5;
          float lawn = smoothstep(.36, .58, texture2D(coverMap, (coverPoint - coverAt.xy) * coverAt.z).r + ragged);
          vec2 paverDx = dFdx(coverPoint), paverDy = dFdy(coverPoint);
          float worn = ${plain ? '.35' : 'textureGrad(coverPavers, coverPoint * .017, paverDx * .017, paverDy * .017).g'};
          vec2 patchy = coverPoint * .11 + sin(coverPoint.yx * vec2(.07, .05)) * 1.9;
          float dry = sin(patchy.x) * sin(patchy.y * 1.2) * .35 + sin(patchy.x * 3.7 + patchy.y * 2.9) * .15 + .5;
          diffuseColor.rgb *= mix(vec3(.72, .84, .72), vec3(1.16, 1.08, .94), dry);
          if (lawn < .99) {
            float slab = dot(textureGrad(coverPavers, coverPoint * .31, paverDx * .31, paverDy * .31).rgb, vec3(.3, .59, .11));
            diffuseColor.rgb = mix(vec3(.86, .84, .79) * slab * (.72 + worn * .8), diffuseColor.rgb, lawn);
          }
        }
      `,
      );
  };
  material.customProgramCacheKey = () => 'ground-cover' + plain;
}
