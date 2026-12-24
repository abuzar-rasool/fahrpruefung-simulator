(() => {
  const SLOW_MS = 12000;
  const GPU_WAIT_MS = 2000;
  const BLOCKED_RETRY_MS = 5000;
  const ISSUES = 'https://github.com/abuzar-rasool/fahrpruefung-simulator/issues';
  const root = document.documentElement;
  const q = location.search;
  const phone =
    matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600 && !/[?&]phone\b/.test(q);
  const startPage = new URL('./' + q, location.href).href;
  const sentByStartPage = document.referrer === startPage;
  if (phone && !sentByStartPage) {
    root.classList.add('boot-away');
    location.replace(startPage + location.hash);
    return;
  }
  let opt = {};
  try {
    opt = JSON.parse(localStorage.getItem('fahrsim') || '{}') || {};
  } catch (e) {}
  const nav = String((navigator.languages && navigator.languages[0]) || navigator.language || 'en').toLowerCase();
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
    muenchen: 'München',
    paderborn: 'Paderborn',
    bamberg: 'Bamberg',
  };
  const ids = Object.keys(STYLES);
  const seed = Number((q.match(/[?&]seed=(\d+)/) || [])[1] || 0);
  const saved = opt.city && REAL[opt.town] ? opt.town : 'offenbach';
  const real = (q.match(/[?&]town=([a-z0-9-]+)/) || [])[1] || (seed && !/[?&]world=/.test(q) ? '' : saved);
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
  const graphics = async () => {
    const canvas = document.createElement('canvas');
    let refusal = '';
    canvas.addEventListener('webglcontextcreationerror', (ev) => (refusal = ev.statusMessage || ''));
    if (canvas.getContext('webgl2')) return 'ready';
    if (/blocked/i.test(refusal)) return 'blocked';
    if (!navigator.gpu) return 'none';
    const tooLate = new Promise((ok) => setTimeout(ok, GPU_WAIT_MS, null));
    return (await Promise.race([navigator.gpu.requestAdapter().catch(() => null), tooLate])) ? 'ready' : 'none';
  };
  let reason = '';
  const explain = async (waited) => {
    const state = await graphics();
    root.classList.add('boot-fail');
    if (state === 'blocked') {
      if (!waited)
        say(
          'Nach einem Grafikfehler sperrt dein Browser die 3D-Grafik für etwa zwei Minuten. Lade die Seite mit der Neu-laden-Taste deines Browsers oder warte hier. Hilft beides nicht, starte den Browser neu.',
          'After a graphics error, your browser blocks 3D graphics for about two minutes. Reload the page with your browser’s own reload button or wait here. If neither helps, restart the browser.',
        );
      setTimeout(explain, BLOCKED_RETRY_MS, true);
      return;
    }
    if (state === 'ready' && waited)
      say('Die 3D-Grafik ist wieder freigegeben. Lade jetzt neu.', '3D graphics are allowed again. Reload now.');
    else if (state === 'ready' && reason === 'game')
      say(
        'Das Spiel konnte nicht starten. An deiner Verbindung liegt es nicht. Lade neu. Hilft das nicht, nimm einen anderen Browser oder <a href="' +
          ISSUES +
          '">sag uns Bescheid</a>.',
        'The game could not start. Your connection is not the problem. Reload. If that does not help, try another browser or <a href="' +
          ISSUES +
          '">let us know</a>.',
      );
    else if (state === 'ready' && !reason.startsWith('graphics'))
      say(
        'Die Stadt konnte nicht geladen werden. Prüfe deine Verbindung.',
        'The city could not be loaded. Check your connection.',
      );
    else
      say(
        'Dein Browser kann gerade keine 3D-Grafik anzeigen. Starte ihn neu. Hilft das nicht, schalte die Hardwarebeschleunigung ein oder nimm einen anderen Browser.',
        'Your browser cannot show 3D graphics right now. Restart it. If that does not help, turn on hardware acceleration or try another browser.',
      );
    if (!el('bootRetry')) return;
    el('bootRetry').hidden = false;
    el('bBootReload').focus();
  };
  const fail = (ev) => {
    if (over) return;
    over = true;
    reason = ev?.detail?.reason || reason;
    explain(false);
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
    const title = document.querySelector('title');
    const mark = () => {
      title.textContent = title.dataset[root.dataset.lang];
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
