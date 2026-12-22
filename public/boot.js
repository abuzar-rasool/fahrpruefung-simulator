(() => {
  const SLOW_MS = 12000;
  const GPU_WAIT_MS = 2000;
  const root = document.documentElement;
  const q = location.search;
  let opt = {};
  try {
    opt = JSON.parse(localStorage.getItem('fahrsim') || '{}') || {};
  } catch (e) {}
  const nav = String((navigator.languages && navigator.languages[0]) || navigator.language || 'de').toLowerCase();
  const lang = opt.lang === 'de' || opt.lang === 'en' ? opt.lang : nav.startsWith('de') ? 'de' : 'en';
  root.dataset.lang = lang;
  root.lang = lang;
  if (navigator.webdriver || /[?&]nointro/.test(q)) root.classList.add('boot-skip');
  else if (/[?&]go=/.test(q)) root.classList.add('boot-quick');
  root.classList.add('booting');
  const STYLES = {
    klein: ['Kleinstadt', 'Small town'],
    alt: ['Altstadt', 'Old town'],
    dorf: ['Dorf', 'Village'],
    vorstadt: ['Vorstadt', 'Suburb'],
  };
  const REAL = {
    offenbach: 'Offenbach am Main',
    frankfurt: 'Frankfurt am Main',
    'frankfurt-kalbach': 'Frankfurt am Main',
    'frankfurt-rebstock': 'Frankfurt am Main',
    hanau: 'Hanau',
  };
  const ids = Object.keys(STYLES);
  const seed = Number((q.match(/[?&]seed=(\d+)/) || [])[1] || 0);
  const saved = opt.city && REAL[opt.town] ? opt.town : 'offenbach';
  const real = (q.match(/[?&]town=([a-z0-9-]+)/) || [])[1] || (seed ? '' : saved);
  const style = STYLES[opt.townStyle] ? opt.townStyle : ids[(Math.imul(seed | 0, 2654435761) >>> 0) % ids.length];
  const place = REAL[real] ? real : style;
  const nameNow = () => REAL[place] || STYLES[place][root.dataset.lang === 'en' ? 1 : 0];

  if (!root.classList.contains('boot-skip')) {
    const picture = new Image();
    picture.fetchPriority = 'high';
    picture.onload = () => root.classList.add('boot-pic');
    picture.src = new URL('./brand/place-' + place + '.webp', location.href).href;
    root.style.setProperty('--place-pic', 'url("' + picture.src + '")');
  }

  const el = (id) => document.getElementById(id);
  let shown = 0;
  let over = false;
  const paint = (f) => {
    shown = Math.max(shown, Math.min(1, f));
    if (el('bootFill')) el('bootFill').style.transform = 'scaleX(' + shown.toFixed(4) + ')';
  };
  const say = (de, en) => {
    if (el('bootSay')) el('bootSay').innerHTML = '<span class="de">' + de + '</span><span class="en">' + en + '</span>';
  };
  const canDraw = async () => {
    if (document.createElement('canvas').getContext('webgl2')) return true;
    if (!navigator.gpu) return false;
    const tooLate = new Promise((ok) => setTimeout(ok, GPU_WAIT_MS, null));
    return !!(await Promise.race([navigator.gpu.requestAdapter().catch(() => null), tooLate]));
  };
  const fail = async () => {
    if (over) return;
    over = true;
    if (await canDraw())
      say(
        'Die Stadt konnte nicht geladen werden. Prüfe deine Verbindung.',
        'The city could not be loaded. Check your connection.',
      );
    else
      say(
        'Dein Browser kann keine 3D-Grafik anzeigen. Schalte die Hardwarebeschleunigung ein oder nimm einen anderen Browser.',
        'Your browser cannot show 3D graphics. Turn on hardware acceleration or try another browser.',
      );
    root.classList.add('boot-fail');
    if (!el('bootRetry')) return;
    el('bootRetry').hidden = false;
    el('bBootReload').focus();
  };
  window.addEventListener('glowlane:load', (ev) => paint(Number(ev.detail?.fraction) || 0));
  window.addEventListener('glowlane:ready', () => {
    over = true;
    root.classList.add('boot-ready');
    say('Geladen', 'Loaded');
    paint(1);
  });
  window.addEventListener('glowlane:fail', fail);
  window.addEventListener('error', (ev) => ev.target instanceof HTMLScriptElement && fail(), true);
  setTimeout(() => {
    if (!over) root.classList.add('boot-slow');
  }, SLOW_MS);

  const ready = (fn) => {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  };
  ready(() => {
    const boot = el('boot');
    if (!boot) return;
    const langs = boot.querySelectorAll('[data-lang-pick]');
    const mark = () => {
      el('bootName').textContent = nameNow();
      for (let i = 0; i < langs.length; i++)
        langs[i].setAttribute('aria-pressed', String(langs[i].dataset.langPick === root.dataset.lang));
    };
    for (let i = 0; i < langs.length; i++)
      langs[i].addEventListener('click', (ev) => {
        const v = ev.currentTarget.dataset.langPick;
        root.dataset.lang = v;
        root.lang = v;
        mark();
        window.dispatchEvent(new CustomEvent('glowlane:lang', { detail: v }));
        try {
          const o = JSON.parse(localStorage.getItem('fahrsim') || '{}') || {};
          o.lang = v;
          localStorage.setItem('fahrsim', JSON.stringify(o));
        } catch (e) {}
      });
    mark();
    el('bBootReload').addEventListener('click', () => location.reload());
    if (over) {
      over = false;
      fail();
    } else if (!root.classList.contains('boot-skip')) boot.focus();
  });
})();
