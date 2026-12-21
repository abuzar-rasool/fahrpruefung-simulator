(() => {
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
  const ids = Object.keys(STYLES);
  const seed = Number((q.match(/[?&]seed=(\d+)/) || [])[1] || 0);
  const REAL = {
    offenbach: 'Offenbach am Main',
    frankfurt: 'Frankfurt · Innenstadt',
    'frankfurt-kalbach': 'Frankfurt · TÜV Kalbach',
    'frankfurt-rebstock': 'Frankfurt · TÜV Rebstock',
    hanau: 'Hanau',
  };
  const real = (q.match(/[?&]town=([a-z0-9-]+)/) || [])[1] || (!seed && 'offenbach') || '';
  const style = STYLES[opt.townStyle]
    ? opt.townStyle
    : seed
      ? ids[(Math.imul(seed | 0, 2654435761) >>> 0) % ids.length]
      : '';
  const townName = REAL[real] || (style ? STYLES[style][lang === 'en' ? 1 : 0] : '');

  const el = (id) => document.getElementById(id);
  let shown = 0;
  const paint = (f) => {
    shown = Math.max(shown, Math.min(1, f));
    if (el('bootFill')) el('bootFill').style.transform = 'scaleX(' + shown.toFixed(4) + ')';
    if (el('bootPct')) el('bootPct').textContent = Math.round(shown * 100) + ' %';
  };
  let label;
  const showStage = () => {
    const text = label?.[root.dataset.lang];
    const status = el('bootStage');
    if (status && text && status.textContent !== text) status.textContent = text;
  };
  window.addEventListener('glowlane:load', (ev) => {
    label = ev.detail?.label;
    showStage();
    paint(Number(ev.detail?.fraction) || 0);
  });
  window.addEventListener('glowlane:ready', () => {
    root.classList.add('boot-ready');
    paint(1);
  });

  const ready = (fn) => {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  };
  ready(() => {
    const boot = el('boot');
    if (!boot) return;
    if (townName && el('bootKick')) el('bootKick').textContent = townName;
    const langs = boot.querySelectorAll('[data-lang-pick]');
    const mark = () => {
      for (let i = 0; i < langs.length; i++)
        langs[i].setAttribute('aria-pressed', String(langs[i].dataset.langPick === root.dataset.lang));
    };
    for (let i = 0; i < langs.length; i++)
      langs[i].addEventListener('click', (ev) => {
        const v = ev.currentTarget.dataset.langPick;
        root.dataset.lang = v;
        root.lang = v;
        mark();
        showStage();
        window.dispatchEvent(new CustomEvent('glowlane:lang', { detail: v }));
        try {
          const o = JSON.parse(localStorage.getItem('fahrsim') || '{}') || {};
          o.lang = v;
          localStorage.setItem('fahrsim', JSON.stringify(o));
        } catch (e) {}
      });
    mark();
  });
})();
