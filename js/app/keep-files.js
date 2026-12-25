const BETWEEN_ASKS = 1000;

export async function keepFiles() {
  const { serviceWorker } = navigator;
  if (!import.meta.env?.PROD || !serviceWorker) return;
  const folder = new URL('./assets/', location.href).href;
  const tell = () => {
    const urls = performance.getEntriesByType('resource').map(({ name }) => name);
    serviceWorker.controller?.postMessage([...new Set(urls)].filter((url) => url.startsWith(folder)));
  };
  serviceWorker.addEventListener('controllerchange', tell);
  try {
    const registration = await serviceWorker.register(new URL('./sw.js', location.href));
    if (!registration.installing && !registration.waiting) tell();
    setInterval(() => registration.waiting?.postMessage([]), BETWEEN_ASKS);
  } catch (error) {
    console.warn('Files are not kept for the next visit', error);
  }
}
