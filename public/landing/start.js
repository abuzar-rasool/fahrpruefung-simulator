(() => {
  const root = document.documentElement;
  const GAME_ADDRESS =
    /[?&](town|seed|city|go|lesson|onboard|phone|street|district|time|weather|nointro|debug|live|webgpu)\b/;
  if (root.dataset.game && GAME_ADDRESS.test(location.search)) {
    location.replace(root.dataset.game + location.search + location.hash);
    return;
  }
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('fahrsim') || '{}') || {};
    if (localStorage.getItem('fahrsimLearn')) root.classList.add('returning');
  } catch (e) {}
  const nav = String((navigator.languages && navigator.languages[0]) || navigator.language || 'de').toLowerCase();
  const lang = saved.lang === 'de' || saved.lang === 'en' ? saved.lang : nav.startsWith('de') ? 'de' : 'en';
  root.dataset.lang = lang;
  root.lang = lang;
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse && Math.min(screen.width, screen.height) < 600) root.classList.add('phone');
  root.classList.add('js');
})();
