import { furnitureModels } from './furniture.js';
import { PLANTER } from '../data/planter.js';
import * as THREE from 'three';
import { eggCrown, leafyHeart } from './crown.js';
import { MODELS_PROPS } from '../data/models_props.js';
import { hedgeTexture, posterTexture } from './textures.js';

export const LAMP_HEADS = [
  { name: 'lamp_led', hy: 8.05, hd: 1.57, kind: 0 },
  { name: 'lamp_peitsche', hy: 8.5, hd: 2.75, kind: 1 },
  { name: 'lamp_post', hy: 4.7, hd: 0, kind: 2 },
];

const STREET_TREE_TOP = 11.4;
export const PROPS = { geo: {}, ready: false };

function leafNormals(g) {
  g.computeBoundingBox();
  const bb = g.boundingBox;
  const c = new THREE.Vector3();
  const q = new THREE.Vector3();
  const { position } = g.attributes;
  const normals = new Float32Array(position.count * 3);
  bb.getCenter(c);
  c.y = bb.min.y + (bb.max.y - bb.min.y) * 0.45;
  for (let i = 0; i < position.count; i++) {
    q.fromBufferAttribute(position, i).sub(c);
    q.y *= 0.8;
    q.normalize();
    q.y += 0.35;
    q.normalize().toArray(normals, i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

function fillCrown(geo, name) {
  const plain = ({ index, attributes: { position, color, uv } }) => ({
    index: index.array,
    position: position.array,
    colour: color.array,
    uv: uv.array,
  });
  const leaf = geo[name + '_leaf'];
  const filled = [geo[name + '_wood'], geo[name + '_wood1']].map((wood) => [
    wood,
    leafyHeart(plain(wood), plain(leaf)),
  ]);
  if (!filled[0][1]) return;
  for (const [wood, { wood: rest }] of filled) wood.setIndex(rest);
  const { index, position, uv, colour } = filled[0][1];
  leaf.setIndex(index);
  leaf.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  leaf.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  leaf.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  leafNormals(leaf);
}

export function propsLoad() {
  if (PROPS.ready) return PROPS.geo;
  PROPS.ready = true;

  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const LUT = new Float32Array(256);
  for (let i = 0; i < 256; i++) LUT[i] = lin(i / 255);
  const sources = { ...MODELS_PROPS, planter: PLANTER };
  for (const key in sources) {
    try {
      const s = atob(sources[key]);
      const u = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
      const dv = new DataView(u.buffer);
      const jl = dv.getUint32(12, true);
      const J = JSON.parse(new TextDecoder().decode(u.subarray(20, 20 + jl)));
      const bo = 20 + jl + 8;
      const read = (ai) => {
        const a = J.accessors[ai];
        const v = J.bufferViews[a.bufferView];
        const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
        const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5122: Int16Array, 5121: Uint8Array }[
          a.componentType
        ];
        const es = T.BYTES_PER_ELEMENT;
        const st = (v.byteStride || es * n) / es;
        const src = new T(u.buffer, bo + (v.byteOffset || 0) + (a.byteOffset || 0), (a.count - 1) * st + n);
        return { src, st, n, count: a.count, norm: !!a.normalized, ct: a.componentType };
      };
      for (const nd of J.nodes) {
        if (nd.mesh == null) continue;
        const me = J.meshes[nd.mesh];
        const pr = me.primitives[0];
        const at = pr.attributes;
        const sc = nd.scale ? nd.scale[0] : 1;
        const g = new THREE.BufferGeometry();
        const P = read(at.POSITION);
        const pos = new Float32Array(P.count * 3);
        for (let i = 0; i < P.count; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = P.src[i * P.st + k] * sc;
        if (me.name.startsWith('saeule0_')) eggCrown(pos, STREET_TREE_TOP);
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        if (at.COLOR_0 != null) {
          const C = read(at.COLOR_0);
          const col = new Float32Array(C.count * 3);
          for (let i = 0; i < C.count; i++)
            for (let k = 0; k < 3; k++)
              col[i * 3 + k] =
                C.ct === 5121 ? LUT[C.src[i * C.st + k]] : C.src[i * C.st + k] / (C.ct === 5123 ? 65535 : 1);
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        if (at.TEXCOORD_0 != null) {
          const U = read(at.TEXCOORD_0);
          const uv = new Float32Array(U.count * 2);
          const d = U.norm ? 65535 : 1;
          for (let i = 0; i < U.count; i++) {
            uv[i * 2] = U.src[i * U.st] / d;
            uv[i * 2 + 1] = 1 - U.src[i * U.st + 1] / d;
          }
          g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        }
        const I = read(pr.indices);
        g.setIndex(new THREE.BufferAttribute(I.ct === 5125 ? new Uint32Array(I.src) : new Uint16Array(I.src), 1));
        if (/_leaf$/.test(me.name)) leafNormals(g);
        else g.computeVertexNormals();
        g.computeBoundingBox();
        g.computeBoundingSphere();
        PROPS.geo[me.name] = g;
      }
      for (const { name } of J.meshes) if (/_leaf$/.test(name)) fillCrown(PROPS.geo, name.slice(0, -5));
    } catch (e) {
      console.warn('props: could not read ' + key, e);
    }
  }
  Object.assign(PROPS.geo, furnitureModels());
  return PROPS.geo;
}

export function propMaterials() {
  const base = new THREE.MeshLambertMaterial({ vertexColors: true });
  const lampM = new THREE.MeshLambertMaterial({ vertexColors: true });
  lampM.userData.envGlow = 1;
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.34 });
  return {
    base,
    bikerack: metal,
    bin: metal,
    bollard: metal,
    bicycle: metal,
    haltestelle: metal,
    planter: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    lamp_led: lampM,
    lamp_peitsche: lampM,
    lamp_post: lampM,
    hedge: new THREE.MeshLambertMaterial({ vertexColors: true, map: hedgeTexture() }),
    shelter_glass: new THREE.MeshLambertMaterial({
      color: 0xb6d0da,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    shelter_lit: new THREE.MeshBasicMaterial({ map: posterTexture(1, 256, 512, 7), side: THREE.DoubleSide }),
    litfass_poster: new THREE.MeshLambertMaterial({ vertexColors: true, map: posterTexture(6, 1024, 256, 3) }),
    fence_metal: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    satdish: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  };
}
