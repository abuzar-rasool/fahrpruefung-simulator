import fs from 'node:fs';
import path from 'node:path';

const FOLDER = process.env.GLOWLANE_TEST_INPUTS;

const STOP_BEFORE_LEAVING = "addEventListener('beforeunload', () => { debugger; })";

function scriptNotes() {
  const scripts = new Map();
  const uncertain = new Set();
  return {
    uncertain,
    add(page, result) {
      for (const { scriptId, url, functions } of result) {
        if (!/^https?:/.test(url)) continue;
        const key = `${page} ${scriptId} ${url}`;
        if (!scripts.has(key)) scripts.set(key, { file: new URL(url).pathname, idle: new Set(), ran: new Set() });
        const { idle, ran } = scripts.get(key);
        for (const { ranges } of functions) {
          const [{ startOffset, endOffset, count }] = ranges;
          (count ? ran : idle).add(`${startOffset}-${endOffset}`);
        }
      }
    },
    result: () => ({
      uncertain: [...uncertain],
      scripts: [...scripts.values()].map(({ file, idle, ran }) => ({ file, idle: [...idle.difference(ran)] })),
    }),
  };
}

async function follow(page, number, notes) {
  const session = await page.context().newCDPSession(page);
  const isolate = async () => (await session.send('Runtime.getIsolateId')).id;
  let shown = 0;
  let left = 0;
  let first = null;
  const take = async () => notes.add(number, (await session.send('Profiler.takePreciseCoverage')).result);
  session.on('Debugger.paused', async () => {
    left++;
    await take().catch(() => notes.uncertain.add('a page closed too early'));
    await session.send('Debugger.resume').catch(() => {});
  });
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame() || !frame.url().startsWith('http')) return;
    shown++;
    first ??= isolate().catch(() => null);
  });
  page.on('crash', () => notes.uncertain.add('a page crashed'));
  await session.send('Profiler.enable');
  await session.send('Debugger.enable');
  await session.send('Profiler.startPreciseCoverage', { callCount: false, detailed: false });
  return async () => {
    if (!shown) return;
    try {
      await take();
      if ((await first) !== (await isolate())) notes.uncertain.add('a page moved to another process');
      if (left < shown - 1) notes.uncertain.add('a page was left without a note');
    } catch {
      notes.uncertain.add('a page could not be read');
    }
  };
}

export function followPages(br) {
  if (!FOLDER) return br;
  const notes = scriptNotes();
  const file = path.join(FOLDER, `page-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify({ uncertain: ['a browser was not closed'], scripts: [] }));
  const open = new Set();
  let pages = 0;
  const finish = async (own) => {
    await Promise.all(own.filter((end) => open.delete(end)).map((end) => end()));
  };
  const newContext = br.newContext.bind(br);
  br.newContext = async (options) => {
    const context = await newContext(options);
    const own = [];
    let expected = 0;
    await context.addInitScript({ content: STOP_BEFORE_LEAVING });
    context.on('page', () => {
      if (expected) expected--;
      else notes.uncertain.add('opens a window that is not followed');
    });
    const newPage = context.newPage.bind(context);
    context.newPage = async () => {
      expected++;
      const page = await newPage();
      const end = await follow(page, ++pages, notes);
      own.push(end);
      open.add(end);
      const closePage = page.close.bind(page);
      page.close = async (how) => {
        await finish([end]);
        return closePage(how);
      };
      return page;
    };
    const close = context.close.bind(context);
    context.close = async (how) => {
      await finish(own);
      return close(how);
    };
    return context;
  };
  const closeBrowser = br.close.bind(br);
  br.close = async (how) => {
    await finish([...open]);
    fs.writeFileSync(file, JSON.stringify(notes.result()));
    return closeBrowser(how);
  };
  return br;
}
