import crypto from 'node:crypto';
import globals from 'globals';
import { parseAst } from 'vite';

const short = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const GLOBAL_NAMES = new Set(
  Object.keys({ ...globals.builtin, ...globals.browser, ...globals.worker, ...globals.node }),
);
const FILE = '(file)';

const childrenOf = (node) =>
  Object.values(node)
    .flat()
    .filter((value) => typeof value?.type === 'string')
    .sort((a, b) => a.start - b.start);

function isPlainValue(node) {
  if (!node) return false;
  if (node.type === 'Literal') return true;
  if (node.type === 'TemplateLiteral') return node.expressions.length === 0;
  if (node.type === 'UnaryExpression') return isPlainValue(node.argument);
  if (node.type === 'BinaryExpression') return isPlainValue(node.left) && isPlainValue(node.right);
  if (node.type === 'ArrayExpression') return node.elements.every(isPlainValue);
  if (node.type === 'ObjectExpression')
    return node.properties.every((p) => p.type === 'Property' && !p.computed && !p.method && isPlainValue(p.value));
  const collection = node.type === 'NewExpression' && ['Set', 'Map'].includes(node.callee.name);
  return collection && node.arguments.every(isPlainValue);
}

function onlyNamedImports(statement) {
  if (statement.type !== 'ImportDeclaration' || statement.attributes?.length) return null;
  return statement.specifiers.every(({ type }) => type === 'ImportSpecifier') ? statement : null;
}

function constantOrFunction(statement) {
  const inner = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
  if (inner?.type === 'FunctionDeclaration') return { name: inner.id.name, node: inner };
  if (
    inner?.type !== 'VariableDeclaration' ||
    !['const', 'let'].includes(inner.kind) ||
    inner.declarations.length !== 1
  )
    return null;
  const [{ id, init }] = inner.declarations;
  if (id.type !== 'Identifier') return null;
  if (isPlainValue(init)) return { name: id.name, value: init, constant: true };
  return inner.kind === 'const' && FUNCTIONS.has(init?.type) ? { name: id.name, node: init, constant: true } : null;
}

export function functionsIn(source) {
  const functions = [];
  const named = [];
  const imports = [];
  const add = (id, label, node, value, parent) => {
    const own = { id, label, start: node.start, end: node.end, body: value.body.start, parent, inside: [] };
    functions.push(own);
    collect(node === value ? childrenOf(value) : [...(node.computed ? [node.key] : []), ...childrenOf(value)], own);
    return own;
  };
  const collect = (nodes, owner) => {
    for (const node of nodes) {
      const method =
        node.type === 'MethodDefinition' || (node.type === 'Property' && (node.method || node.kind !== 'init'));
      const value = method ? node.value : node;
      if (!FUNCTIONS.has(value.type)) {
        collect(childrenOf(node), owner);
        continue;
      }
      const label = method ? source.slice(node.start, value.start) : (value.id?.name ?? '');
      owner.inside.push(add(`${owner.id}/${owner.inside.length}`, label, node, value, owner));
    }
  };
  const file = { id: FILE, start: 0, end: source.length, parent: null, inside: [] };
  for (const statement of parseAst(source).body) {
    if (onlyNamedImports(statement)) {
      imports.push(statement);
      continue;
    }
    const found = constantOrFunction(statement);
    if (!found) {
      collect([statement], file);
      continue;
    }
    if (found.node) add(found.name, '', found.node, found.node, file);
    named.push({
      ...found,
      start: statement.start,
      end: statement.end,
      exported: statement.type.startsWith('Export'),
    });
  }
  return { file, functions, named, imports };
}

function textBetween(source, start, end, holes) {
  let text = '';
  let at = start;
  for (const hole of holes) {
    if (hole.start < start || hole.end > end) continue;
    text += source.slice(at, hole.start) + hole.text;
    at = hole.end;
  }
  return text + source.slice(at, end);
}

export function partsOf(source) {
  const { file, functions, named, imports } = functionsIn(source);
  const hidden = ({ inside }) => inside.map(({ start, end, label }) => ({ start, end, text: `§${label}` }));
  const outside = [
    ...hidden(file),
    ...named.map(({ start, end }) => ({ start, end, text: '' })),
    ...imports.map(({ start, end, source: from }) => ({ start, end, text: `import ${from.value}` })),
  ].sort((a, b) => a.start - b.start);
  const plain = (end) =>
    textBetween(source, 0, end, outside)
      .replace(/\s*\n\s*/g, '\n')
      .trim();
  const imported = imports.flatMap(({ specifiers, source: from }) =>
    specifiers.map(({ local, start, end }) => ({
      name: local.name,
      id: `import ${source.slice(start, end)} from ${from.value}`,
    })),
  );
  const covered = [...named, ...imported].filter(({ name }) => GLOBAL_NAMES.has(name)).map(({ name }) => name);
  const parts = { [FILE]: short(plain(source.length) + covered) };
  for (const { id } of imported) parts[id] = '1';
  for (const { name, value, constant, exported, start } of named) {
    if (value) parts[`value of ${name}`] = short(source.slice(value.start, value.end));
    if (exported) parts[`export ${name}`] = '1';
    if (constant) parts[`place of ${name}`] = short(plain(start));
  }
  for (const fn of functions) parts[fn.id] = short(textBetween(source, fn.start, fn.end, hidden(fn)));
  return parts;
}

export function neverRan(functions, ranges) {
  const idle = new Set();
  const byEnd = new Map();
  for (const fn of functions) byEnd.set(fn.end, [...(byEnd.get(fn.end) ?? []), fn]);
  for (const [start, end] of ranges) {
    const fn = byEnd.get(end)?.find((f) => f.start <= start && start < f.body);
    if (fn) idle.add(fn);
  }
  for (const fn of functions) if (idle.has(fn.parent)) idle.add(fn);
  return idle;
}

export function changedPart(before, after, idle) {
  for (const [id, value] of Object.entries(before)) {
    if (after[id] === value) continue;
    if (!idle.has(id)) return id;
    if (!(id in after) && !id.includes('/')) return `${id} is gone`;
  }
  return null;
}
