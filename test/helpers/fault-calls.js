import fs from 'node:fs';
import path from 'node:path';

const SIM_DIR = path.join(import.meta.dirname, '..', '..', 'js', 'sim');

function closingParen(src, open) {
  let depth = 0;
  let quote = '';
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return src.length;
}

function argumentsOf(call) {
  const args = [];
  let depth = 0;
  let quote = '';
  let from = 0;
  for (let i = 0; i < call.length; i++) {
    const c = call[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) {
      args.push(call.slice(from, i).trim());
      from = i + 1;
    }
  }
  return [...args, call.slice(from).trim()];
}

export function faultCalls() {
  const calls = [];
  for (const file of fs.readdirSync(SIM_DIR).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(SIM_DIR, file), 'utf8');
    for (const m of src.matchAll(/\b(exFault|exPraise|exCrash)\(/g)) {
      if (/function\s+$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue;
      const open = m.index + m[0].length - 1;
      const call = src.slice(open + 1, closingParen(src, open));
      const [code, severity] = argumentsOf(call);
      const praise = m[1] === 'exPraise' || (m[1] === 'exFault' && severity === '0');
      const codes = [...code.matchAll(/'([^']+)'/g)].map((q) => q[1]);
      const texts = [...call.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((q) => q[1]);
      calls.push({ file, codes, texts, praise });
    }
  }
  return calls;
}
