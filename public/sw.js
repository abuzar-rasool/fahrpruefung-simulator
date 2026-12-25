const KEEP = true;
const STORE = 'glowlane-files';
const LISTED = new Set('__FILES__'.split(','));
const PATIENCE_MS = 2000;
const nameOf = (url) => new URL(url).pathname.split('/').pop();
const isListed = (url) => new URL(url).origin === self.location.origin && LISTED.has(nameOf(url));

const find = (url) =>
  Promise.race([
    caches.open(STORE).then((store) => store.match(url)),
    new Promise((ok) => setTimeout(ok, PATIENCE_MS)),
  ]).catch(() => undefined);

async function put(url, response) {
  const store = await caches.open(STORE);
  await store.put(url, response);
}

async function answer(event) {
  const { url } = event.request;
  const kept = await find(url);
  if (kept) return kept;
  const fresh = await fetch(event.request);
  if (isListed(url) && fresh.status === 200) event.waitUntil(put(url, fresh.clone()).catch(() => {}));
  return fresh;
}

async function complete(urls) {
  if (!urls.some(isListed)) return;
  const store = await caches.open(STORE);
  for (const { url } of await store.keys()) if (!isListed(url)) await store.delete(url);
  for (const url of urls)
    if (isListed(url) && !(await store.match(url))) await store.add(new Request(url, { cache: 'force-cache' }));
}

for (const type of ['install', 'message']) self.addEventListener(type, () => self.skipWaiting());
if (KEEP) {
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
  self.addEventListener('message', (event) => event.waitUntil(complete(event.data).catch(() => {})));
  self.addEventListener('fetch', (event) => {
    const { method, url, headers } = event.request;
    const { origin, pathname } = new URL(url);
    if (method !== 'GET' || headers.has('range') || origin !== self.location.origin) return;
    if (pathname.includes('/assets/')) event.respondWith(answer(event));
  });
} else {
  const leave = (event) => event.waitUntil(caches.delete(STORE).finally(() => self.registration.unregister()));
  self.addEventListener('activate', leave);
  self.addEventListener('message', leave);
}
