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
    await serviceWorker.register(new URL('./sw.js', location.href));
    tell();
  } catch (error) {
    console.warn('Files are not kept for the next visit', error);
  }
}
