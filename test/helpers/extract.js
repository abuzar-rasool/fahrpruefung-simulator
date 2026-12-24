import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const varint = (value) => {
  const out = [];
  for (let v = value; ; v = Math.floor(v / 128)) {
    if (v < 128) return Buffer.from([...out, v]);
    out.push((v % 128) + 128);
  }
};
const zigzag = (v) => (v < 0 ? -2 * v - 1 : 2 * v);
const number = (id, v) => Buffer.concat([varint(id * 8), varint(v)]);
const bytes = (id, body) => Buffer.concat([varint(id * 8 + 2), varint(body.length), body]);
const list = (id, values) => bytes(id, Buffer.concat(values.map(varint)));
const steps = (values) => values.map((v, i) => zigzag(v - (values[i - 1] || 0)));

export function writeExtract(t, { nodes, ways, relations }) {
  const strings = [''];
  const text = (s) => (strings.includes(s) ? strings.indexOf(s) : strings.push(s) - 1);
  const tags = (o = {}) => [Object.keys(o).map(text), Object.values(o).map(text)];
  const dense = Buffer.concat([
    list(1, steps(nodes.map((n) => n[0]))),
    list(8, steps(nodes.map((n) => Math.round(n[1] * 1e7)))),
    list(9, steps(nodes.map((n) => Math.round(n[2] * 1e7)))),
    list(
      10,
      nodes.flatMap(([, , , o = {}]) => [...Object.entries(o).flatMap((pair) => pair.map(text)), 0]),
    ),
  ]);
  const way = ([id, refs, o]) => {
    const [k, v] = tags(o);
    return bytes(3, Buffer.concat([number(1, id), list(2, k), list(3, v), list(8, steps(refs))]));
  };
  const relation = ([id, members, o]) => {
    const [k, v] = tags(o);
    const roles = members.map((m) => text(m[2]));
    const parts = [number(1, id), list(2, k), list(3, v), list(8, roles)];
    parts.push(list(9, steps(members.map((m) => m[1]))));
    parts.push(
      list(
        10,
        members.map((m) => ['node', 'way', 'relation'].indexOf(m[0])),
      ),
    );
    return bytes(4, Buffer.concat(parts));
  };
  const groups = [bytes(2, dense), Buffer.concat(ways.map(way)), Buffer.concat(relations.map(relation))];
  const table = () => bytes(1, Buffer.concat(strings.map((s) => bytes(1, Buffer.from(s)))));
  const blob = (type, raw) => {
    const body = Buffer.concat([number(2, raw.length), bytes(3, zlib.deflateSync(raw))]);
    const head = Buffer.concat([bytes(1, Buffer.from(type)), number(3, body.length)]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(head.length);
    return Buffer.concat([size, head, body]);
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-pbf-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'town.osm.pbf');
  const blocks = groups.map((g) => blob('OSMData', Buffer.concat([table(), bytes(2, g)])));
  fs.writeFileSync(file, Buffer.concat([blob('OSMHeader', number(32, 1790000000)), ...blocks]));
  return file;
}
