import * as THREE from 'three';
import { busOn } from '../core/events.js';
import { clamp, hyp, smooth01 } from '../core/util.js';
import { touching } from '../sim/impact.js';
import { PROP_FIELDS } from './stream-detail.js';
import { STREAM_TILE } from './stream-mesh.js';
import { STREAM } from './stream.js';
import { meshPosts } from './visibility.js';
import { W3 } from './world.js';

const REACH = 26;
const POST = 0.12;
const PLATE = 0.85;
const LEAST = 0.5;
const KINDS = {
  bollard: { lean: 0.95, slide: 0 },
  bin: { lean: 1.35, slide: 0.25 },
  wheeliebin: { lean: 1.5, slide: 0.6 },
  bicycle: { lean: 1.35, slide: 0.5 },
  citybike: { lean: 1.35, slide: 0.5 },
  scooter: { lean: 1.45, slide: 0.6 },
  aframe: { lean: 1.45, slide: 0.7 },
  cafe: { lean: 0.5, slide: 0.6 },
  postbox: { lean: 0.9, slide: 0.1 },
  stromkasten: { lean: 0.7, slide: 0.2 },
  treeguard: { lean: 0.5, slide: 0 },
  haltestelle: { lean: 1.1, slide: 0 },
  fence_metal: { lean: 1.2, slide: 0 },
  fence_jaeger: { lean: 1.2, slide: 0 },
  lamp_led: { lean: 0.12, slide: 0 },
  lamp_post: { lean: 0.2, slide: 0 },
  lamp_peitsche: { lean: 0.12, slide: 0 },
};
const SIGN = { lean: 1.25, slide: 0 };

const K = { acc: null, items: [], down: [] };
const axis = new THREE.Vector3();
const turn = new THREE.Matrix4();
const shift = new THREE.Matrix4();
const point = new THREE.Vector3();

function findProps(x, z) {
  const { richLists, geo } = STREAM.props ?? {};
  for (const [name, kind] of Object.entries(KINDS)) {
    const shape = geo?.[name]?.boundingBox;
    for (const arr of (shape && richLists?.[name]) || [])
      for (let o = 0; o < arr.length; o += PROP_FIELDS) {
        if (hyp(arr[o] - x, arr[o + 1] - z) > REACH) continue;
        const [sx, sz] = [arr[o + 4], arr[o + 6]];
        const lamp = name.startsWith('lamp');
        K.items.push({
          kind,
          name,
          arr,
          o,
          x: arr[o],
          y: arr[o + 3],
          z: arr[o + 1],
          h: -arr[o + 2],
          hl: lamp ? POST : Math.max(-shape.min.x, shape.max.x) * sx,
          hw: lamp ? POST : Math.max(-shape.min.z, shape.max.z) * sz,
        });
      }
  }
}

function squaresNear(x, z, reach) {
  const keys = [];
  for (let i = Math.floor((x - reach) / STREAM_TILE); i <= Math.floor((x + reach) / STREAM_TILE); i++)
    for (let j = Math.floor((z - reach) / STREAM_TILE); j <= Math.floor((z + reach) / STREAM_TILE); j++)
      keys.push(i + ',' + j);
  return keys.flatMap((key) => STREAM.statics.get(key)?.roads ?? []);
}

const squarePosts = (x, z, reach) =>
  squaresNear(x, z, reach)
    .filter((mesh) => mesh.name === 'signPoles')
    .flatMap((mesh) => meshPosts(mesh, x, z, reach));

function findSigns(x, z) {
  for (const post of (STREAM.fixed?.[0]?.near ?? W3.posts ?? squarePosts)(x, z, REACH))
    K.items.push({ kind: SIGN, post, x: post.x, y: post.y, z: post.z, h: 0, hl: POST, hw: POST });
}

function fallen(item, angle, slid) {
  const { x, y, z, dir } = item;
  axis.set(dir[1], 0, -dir[0]);
  turn.makeRotationAxis(axis, angle);
  turn.setPosition(x + dir[0] * slid, y, z + dir[1] * slid);
  return turn.multiply(shift.makeTranslation(-x, -y, -z));
}

function moveProp(item, move) {
  const { props } = STREAM;
  const { arr, o, name } = item;
  props.fallen ??= new Map();
  if (!props.fallen.has(arr)) props.fallen.set(arr, new Map());
  const rows = props.fallen.get(arr);
  if (move) rows.set(o, move.clone());
  else rows.delete(o);
  let k = o / PROP_FIELDS;
  for (const list of props.richLists?.[name] ?? []) {
    if (list === arr) break;
    k += list.length / PROP_FIELDS;
  }
  const batch = props.batches?.find((b) => b.mesh.name === 'prop_' + name);
  if (batch && props.richLists?.[name]?.includes(arr)) {
    shift.fromArray(batch.matrices, k * 16);
    item.stood ??= shift.clone();
    shift.copy(item.stood);
    if (move) shift.premultiply(move);
    shift.toArray(batch.matrices, k * 16);
  }
  props.last = null;
  props.rich?.dirty();
}

function platesNear(x, z) {
  const found = [];
  const look = (mesh) => {
    if (!mesh.isMesh || !(mesh.userData.ownMaterial || W3.signMaterials.includes(mesh.material))) return;
    const { position } = mesh.geometry.attributes;
    const rows = [];
    for (let i = 0; i < position.count; i++)
      if (hyp(position.getX(i) - x, position.getZ(i) - z) < PLATE)
        rows.push([i, position.getX(i), position.getY(i), position.getZ(i)]);
    if (rows.length) found.push({ mesh, position, rows });
  };
  if (!W3.signMaterials) return found;
  for (const mesh of STREAM.on ? squaresNear(x, z, PLATE) : (W3.signMeshes ?? [])) look(mesh);
  return found;
}

function moveSign(item, move) {
  item.plates ??= platesNear(item.x, item.z);
  item.post.set(move);
  for (const { mesh, position, rows } of item.plates) {
    for (const [i, x, y, z] of rows) {
      point.set(x, y, z);
      if (move) point.applyMatrix4(move);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    position.needsUpdate = true;
    STREAM.sheets?.moved(mesh);
  }
}

const moveItem = (item, move) => (item.post ? moveSign : moveProp)(item, move);

export function knockFrame(acc, t) {
  if (K.acc !== acc) {
    K.acc = acc;
    K.items = [];
    K.down = [];
    findProps(acc.own.x, acc.own.z);
    findSigns(acc.own.x, acc.own.z);
  }
  for (const item of K.items) {
    if (item.at != null) continue;
    for (const body of acc.bodies) {
      const speed = hyp(body.vx, body.vz);
      if (!body.inv || speed < LEAST || !touching(body, item)) continue;
      item.at = t;
      item.speed = speed;
      item.dir = [body.vx / speed, body.vz / speed];
      K.down.push(item);
      break;
    }
  }
  for (const item of K.down) {
    const age = t - item.at;
    if (item.rest) continue;
    const { lean, slide } = item.kind;
    const time = clamp(1.1 - item.speed * 0.05, 0.35, 1);
    const force = clamp(item.speed / 4, 0.35, 1);
    const share = Math.min(1, age / time);
    const swing = share * share * (1 + 0.12 * Math.sin(Math.PI * share));
    moveItem(item, fallen(item, lean * force * swing, slide * item.speed * 0.45 * smooth01(age / (time * 1.4))));
    item.rest = age > time * 1.4;
  }
}

busOn('accidentOver', () => {
  for (const item of K.down) moveItem(item, null);
  if (STREAM.props) STREAM.props.fallen = null;
  Object.assign(K, { acc: null, items: [], down: [] });
});
