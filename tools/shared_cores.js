import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FORGOTTEN_MS = 60000;
const LOOK_AGAIN_MS = 250;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function mayStart(own, others, cores) {
  const busy = others.reduce((sum, r) => sum + r.running, 0) + own.running;
  if (busy >= cores) return false;
  const share = Math.ceil(cores / (others.length + 1));
  return own.running < share || !others.some((r) => r.waiting);
}

const wanted = Number(process.env.TEST_CORES) || os.availableParallelism();

export function sharedCores(folder, cores = wanted) {
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${process.pid}.json`);
  const own = { running: 0, waiting: false };
  const tell = () => fs.writeFileSync(file, JSON.stringify(own));
  const others = () => {
    const list = [];
    for (const name of fs.readdirSync(folder)) {
      const other = path.join(folder, name);
      if (other === file) continue;
      try {
        if (Date.now() - fs.statSync(other).mtimeMs > FORGOTTEN_MS) fs.rmSync(other);
        else list.push(JSON.parse(fs.readFileSync(other, 'utf8')));
      } catch {
        continue;
      }
    }
    return list;
  };
  const beat = setInterval(tell, FORGOTTEN_MS / 10);
  const leave = () => {
    clearInterval(beat);
    fs.rmSync(file, { force: true });
  };
  process.once('exit', leave);
  let queue = Promise.resolve();
  const start = async () => {
    while (!mayStart(own, others(), cores)) {
      own.waiting = true;
      tell();
      await wait(LOOK_AGAIN_MS);
    }
    own.waiting = false;
    own.running++;
    tell();
  };
  return {
    others: () => others().length,
    async run(job) {
      await (queue = queue.then(start));
      try {
        return await job();
      } finally {
        own.running--;
        tell();
      }
    },
    leave,
  };
}
