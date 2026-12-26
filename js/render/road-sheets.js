import * as THREE from 'three';

const ROOM = 1.4;

export function slots(size) {
  const free = [{ at: 0, n: size }];
  return {
    free,
    take(n) {
      const k = free.findIndex((gap) => gap.n >= n);
      if (k < 0) return -1;
      const gap = free[k];
      const { at } = gap;
      gap.at += n;
      gap.n -= n;
      if (!gap.n) free.splice(k, 1);
      return at;
    },
    give(at, n) {
      let k = free.findIndex((gap) => gap.at > at);
      if (k < 0) k = free.length;
      free.splice(k, 0, { at, n });
      for (const i of [k, k - 1]) {
        const gap = free[i];
        const next = free[i + 1];
        if (!gap || !next || gap.at + gap.n !== next.at) continue;
        gap.n += next.n;
        free.splice(i + 1, 1);
      }
    },
    end() {
      const last = free.at(-1);
      return last && last.at + last.n === size ? last.at : size;
    },
  };
}

const pointsOf = ({ geometry }) => geometry.attributes.position.count;
const cornersOf = ({ geometry }) => geometry.index.count;
const total = (roads, count) => roads.reduce((sum, road) => sum + count(road), 0);

function changed(attribute, start, count) {
  attribute.addUpdateRange(start, count);
  attribute.needsUpdate = true;
}

function roadSheet(name, sample, layer) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), sample.material);
  mesh.name = 'sheet_' + name;
  mesh.receiveShadow = sample.receiveShadow;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.layers.set(layer);
  const places = new Map();
  let points = slots(0);
  let corners = slots(0);

  function empty(roads) {
    const nPoints = Math.ceil(total(roads, pointsOf) * ROOM);
    const nCorners = Math.ceil(total(roads, cornersOf) * ROOM);
    const geometry = new THREE.BufferGeometry();
    for (const [key, { array, itemSize, normalized }] of Object.entries(roads[0].geometry.attributes))
      geometry.setAttribute(
        key,
        new THREE.BufferAttribute(new array.constructor(nPoints * itemSize), itemSize, normalized),
      );
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(nCorners), 1));
    points = slots(nPoints);
    corners = slots(nCorners);
    places.clear();
    release();
    mesh.geometry = geometry;
  }

  function release() {
    mesh.dispatchEvent({ type: 'dispose' });
    mesh.geometry.dispose();
  }

  function add(road) {
    const place = { point: points.take(pointsOf(road)), corner: -1, points: pointsOf(road), corners: cornersOf(road) };
    if (place.point < 0) return false;
    place.corner = corners.take(place.corners);
    if (place.corner < 0) return false;
    const { attributes, index } = mesh.geometry;
    for (const [key, { array, itemSize }] of Object.entries(road.geometry.attributes)) {
      attributes[key].array.set(array, place.point * itemSize);
      changed(attributes[key], place.point * itemSize, array.length);
    }
    const from = road.geometry.index.array;
    for (let i = 0; i < from.length; i++) index.array[place.corner + i] = from[i] + place.point;
    changed(index, place.corner, place.corners);
    places.set(road, place);
    return true;
  }

  function remove(road, place) {
    const { index } = mesh.geometry;
    index.array.fill(0, place.corner, place.corner + place.corners);
    changed(index, place.corner, place.corners);
    points.give(place.point, place.points);
    corners.give(place.corner, place.corners);
    places.delete(road);
  }

  return {
    mesh,
    places,
    release,
    moved(road) {
      const place = places.get(road);
      if (!place) return;
      const { position } = mesh.geometry.attributes;
      const { array } = road.geometry.attributes.position;
      position.array.set(array, place.point * 3);
      changed(position, place.point * 3, array.length);
    },
    show(roads) {
      const wanted = new Set(roads);
      for (const [road, place] of places) if (!wanted.has(road)) remove(road, place);
      if (!roads.every((road) => places.has(road) || add(road))) {
        empty(roads);
        roads.forEach(add);
        const { attributes, index } = mesh.geometry;
        for (const attribute of [index, ...Object.values(attributes)]) attribute.clearUpdateRanges();
      }
      if (roads.length) mesh.material = roads.at(-1).material;
      mesh.geometry.setDrawRange(0, corners.end());
      mesh.visible = roads.length > 0;
    },
  };
}

export function roadSheets(parent, layer) {
  const sheets = new Map();
  return {
    sheets,
    moved: (road) => sheets.get(road.name)?.moved(road),
    show(roads) {
      const kinds = new Map([...sheets.keys()].map((name) => [name, []]));
      for (const road of roads) {
        if (!kinds.has(road.name)) kinds.set(road.name, []);
        kinds.get(road.name).push(road);
      }
      for (const [name, list] of kinds) {
        if (!sheets.has(name)) {
          const sheet = roadSheet(name, list[0], layer);
          sheets.set(name, sheet);
          parent.add(sheet.mesh);
          sheet.mesh.matrixAutoUpdate = false;
          sheet.mesh.updateMatrixWorld(true);
        }
        sheets.get(name).show(list);
      }
    },
    dispose() {
      for (const { mesh, release } of sheets.values()) {
        mesh.removeFromParent();
        release();
      }
      sheets.clear();
    },
  };
}
