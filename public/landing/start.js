(() => {
  const root = document.documentElement;
  const GAME_ADDRESS =
    /[?&](town|world|seed|city|go|lesson|onboard|phone|street|district|time|weather|nointro|debug|live|webgpu)\b/;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const phone = coarse && Math.min(screen.width, screen.height) < 600 && !/[?&]phone\b/.test(location.search);
  if (root.dataset.game && GAME_ADDRESS.test(location.search)) {
    const drive = root.dataset.game + location.search + location.hash;
    if (!phone) {
      location.replace(drive);
      return;
    }
    root.dataset.drive = drive;
  }
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('fahrsim') || '{}') || {};
    if (localStorage.getItem('fahrsimLearn')) root.classList.add('returning');
  } catch (e) {}
  const nav = String((navigator.languages && navigator.languages[0]) || navigator.language || 'en').toLowerCase();
  const lang = saved.lang === 'de' || saved.lang === 'en' ? saved.lang : nav.startsWith('de') ? 'de' : 'en';
  root.dataset.lang = lang;
  root.lang = lang;
  if (phone) root.classList.add('phone');
  root.classList.add('js');
})();
