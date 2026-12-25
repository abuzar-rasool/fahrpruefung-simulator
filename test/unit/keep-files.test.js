import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const CODE = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'public', 'sw.js'), 'utf8');
const SITE = 'https://glowlane.test/game/';
const at = (name) => SITE + 'assets/' + name;

function worker({ files, stores = new Map(), keep = true, broken = {}, online = true }) {
  const listeners = {};
  const asked = [];
  const calls = [];
  const store = (name) => ({
    match: async (url) => {
      if (broken.match) throw new Error('broken storage');
      return stores.get(name).get(url);
    },
    put: async (url, response) => {
      if (broken.put) throw new Error('QuotaExceededError');
      stores.get(name).set(url, response);
    },
    add: async ({ url }) => {
      if (broken.put) throw new Error('QuotaExceededError');
      stores.get(name).set(url, 'kept ' + url);
    },
    keys: async () => [...stores.get(name).keys()].map((url) => ({ url })),
    delete: async (url) => stores.get(name).delete(url),
  });
  const caches = {
    open: (name) => {
      if (broken.open === 'hangs') return new Promise(() => {});
      if (broken.open) return Promise.reject(new Error('SecurityError'));
      if (!stores.has(name)) stores.set(name, new Map());
      return Promise.resolve(store(name));
    },
    delete: async (name) => stores.delete(name),
  };
  const self = {
    location: new URL(SITE + 'sw.js'),
    clients: { claim: async () => calls.push('claim') },
    registration: { unregister: async () => calls.push('unregister') },
    skipWaiting: () => calls.push('skipWaiting'),
    addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
  };
  const fetch = async ({ url }) => {
    asked.push(url);
    if (!online) throw new TypeError('Failed to fetch');
    return { status: 200, from: 'server', url, clone: () => 'kept ' + url };
  };
  class Request {
    constructor(url, options) {
      Object.assign(this, { url }, options);
    }
  }
  const code = CODE.replace('__FILES__', files.join(',')).replace('const KEEP = true', 'const KEEP = ' + keep);
  vm.runInNewContext(code, { self, caches, fetch, URL, Request, setTimeout: (run) => setTimeout(run, 5) });
  const run = async (type, event = {}) => {
    const waits = [];
    let answer = null;
    for (const listener of listeners[type] ?? [])
      listener({ ...event, waitUntil: (p) => waits.push(p), respondWith: (p) => (answer = p) });
    const response = await answer;
    await Promise.all(waits);
    return response;
  };
  const get = (url, more = {}) => run('fetch', { request: { method: 'GET', headers: new Headers(), url, ...more } });
  return { asked, calls, stores, listeners, run, get };
}
const kept = ({ stores }) => [...(stores.get('glowlane-files')?.keys() ?? [])];

test('a listed file is downloaded one time and then comes from the browser', async () => {
  const w = worker({ files: ['models-a1.bin'] });
  assert.equal((await w.get(at('models-a1.bin'))).from, 'server');
  assert.equal(await w.get(at('models-a1.bin')), 'kept ' + at('models-a1.bin'));
  assert.equal(w.asked.length, 1);
});

test('pages, maps, voices, statistics and requests with a body are never kept', async () => {
  const w = worker({ files: ['models-a1.bin', 'drive.html', 'array.js'] });
  for (const url of [SITE, SITE + 'drive.html?town=offenbach', SITE + 'sw.js', SITE + 'towns/offenbach/v1/graph.json'])
    assert.equal(await w.get(url), null, url);
  for (const url of ['https://eu.i.posthog.com/e/', 'https://eu-assets.i.posthog.com/assets/array.js'])
    assert.equal(await w.get(url), null, url);
  assert.equal(await w.get(at('models-a1.bin'), { method: 'POST' }), null);
  assert.equal(await w.get(at('models-a1.bin'), { headers: new Headers({ range: 'bytes=0-9' }) }), null);
  await w.get(at('not-listed.js'));
  await w.run('message', { data: ['https://eu.i.posthog.com/assets/models-a1.bin', at('models-a1.bin')] });
  assert.deepEqual(kept(w), [at('models-a1.bin')]);
});

test('files of an old version stay until a page of the new version is complete, then they go', async () => {
  const old = worker({ files: ['main-a1.js', 'models-a1.bin'] });
  await old.run('message', { data: [at('main-a1.js'), at('models-a1.bin')] });
  const next = worker({ files: ['main-b2.js', 'models-a1.bin'], stores: old.stores });
  await next.run('install');
  await next.run('activate');
  assert.deepEqual(next.calls, ['skipWaiting', 'claim']);
  assert.equal(await next.get(at('main-a1.js')), 'kept ' + at('main-a1.js'), 'a page that is still open goes on');
  assert.equal((await next.get(at('main-b2.js'))).from, 'server');
  await next.run('message', { data: [at('main-b2.js'), at('models-a1.bin')] });
  assert.deepEqual(kept(next).sort(), [at('main-b2.js'), at('models-a1.bin')]);
});

test('blocked, hanging, broken or full storage never stops a download', async () => {
  for (const broken of [{ open: true }, { open: 'hangs' }, { match: true }, { put: true }]) {
    const w = worker({ files: ['models-a1.bin'], broken });
    if (broken.open !== 'hangs') {
      assert.equal((await w.get(at('models-a1.bin'))).from, 'server', JSON.stringify(broken));
      await w.run('message', { data: [at('models-a1.bin')] });
      continue;
    }
    const request = { method: 'GET', headers: new Headers(), url: at('models-a1.bin') };
    const response = await new Promise((ok) => w.listeners.fetch[0]({ request, waitUntil() {}, respondWith: ok }));
    assert.equal(response.from, 'server');
  }
});

test('without a connection a missing file fails as it does without the store', async () => {
  const w = worker({ files: ['models-a1.bin'], online: false });
  await assert.rejects(w.get(at('models-a1.bin')), /Failed to fetch/);
});

test('one changed word in a release removes the worker and all kept files, and nothing else is answered', async () => {
  const stores = new Map([['glowlane-files', new Map([[at('main-a1.js'), 'kept']])]]);
  const w = worker({ files: ['main-a1.js'], stores, keep: false });
  await w.run('install');
  await w.run('activate');
  assert.equal(stores.size, 0);
  assert.deepEqual(w.calls, ['skipWaiting', 'unregister']);
  await w.run('message', { data: [at('main-a1.js')] });
  assert.deepEqual(w.calls.slice(2), ['skipWaiting', 'unregister'], 'a page that registered it again removes it again');
  assert.equal(stores.size, 0);
  assert.equal(w.listeners.fetch, undefined);
});

async function complete({ installing = null, waiting = null, found = null, seconds = 60 }) {
  const told = [];
  const thread = (name) => ({ postMessage: (urls) => told.push([name, [...urls]]) });
  const code = fs
    .readFileSync(path.join(import.meta.dirname, '..', '..', 'js', 'app', 'keep-files.js'), 'utf8')
    .replace('export ', '')
    .replace('import.meta.env?.PROD', 'true');
  const registration = { installing: installing && thread(installing), waiting: waiting && thread(waiting) };
  const serviceWorker = {
    controller: thread('old'),
    addEventListener: (type, listener) => (serviceWorker[type] = listener),
    register: async () => registration,
  };
  const everySecond = [];
  const performance = { getEntriesByType: () => [{ name: at('main-b2.js') }, { name: SITE + 'drive.html' }] };
  const location = new URL(SITE + 'drive.html');
  const setInterval = (run) => everySecond.push(run);
  const page = { navigator: { serviceWorker }, performance, location, URL, console, setInterval };
  await vm.runInNewContext(code + 'keepFiles()', page);
  for (let second = 1; second <= seconds; second++) {
    if (second === found) registration.waiting = thread('new');
    for (const run of everySecond) run();
    if (!registration.waiting || told.filter(([, urls]) => !urls.length).length < 3) continue;
    registration.waiting = null;
    serviceWorker.controller = thread('new');
    serviceWorker.controllerchange();
  }
  return told;
}

test('a complete page tells its worker the files, but never wakes the old one when a new one is coming', async () => {
  const files = [at('main-b2.js')];
  assert.deepEqual(await complete({}), [['old', files]]);
  const taken = [...Array(3).fill(['new', []]), ['new', files]];
  assert.deepEqual(await complete({ waiting: 'new' }), taken);
  assert.deepEqual(await complete({ installing: 'new', found: 2 }), taken);
});

test('a new version that a slow computer finds late still takes over', async () => {
  const files = [at('main-b2.js')];
  const taken = [...Array(3).fill(['new', []]), ['new', files]];
  assert.deepEqual(await complete({ found: 40 }), [['old', files], ...taken]);
});

test('a worker that is asked again wants to take over again', async () => {
  const w = worker({ files: ['main-b2.js'] });
  await w.run('install');
  await w.run('message', { data: [] });
  assert.deepEqual(w.calls, ['skipWaiting', 'skipWaiting']);
  assert.equal(w.stores.size, 0);
});
