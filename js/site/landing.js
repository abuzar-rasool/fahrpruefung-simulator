import { countPhoneVisit } from '../app/usage.js';
import { mapOf } from '../core/place-maps.js';
import { PLACES } from '../data/places.js';
import { PRACTICE, SITUATIONS, closing } from './situations.js';

const page = Object(document);
const $ = (id) => page.getElementById(id);
const all = (selector) => [...page.querySelectorAll(selector)];
const root = document.documentElement;
const GAME = root.dataset.game || './drive.html';
const MEDIA = './landing/';
const LOOK_FRAMES = 21;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const onPhone = root.classList.contains('phone');
const both = (text) => `<span class="de">${text[0]}</span><span class="en">${text[1]}</span>`;
const spoken = (text) => text[root.dataset.lang === 'en' ? 1 : 0];
const lookFrame = (index) => MEDIA + 'look/' + String(index).padStart(2, '0') + '.webp';

function rememberLanguage(lang) {
  try {
    const saved = JSON.parse(localStorage.getItem('fahrsim') || '{}') || {};
    localStorage.setItem('fahrsim', JSON.stringify({ ...saved, lang }));
  } catch (e) {}
}

function language() {
  const buttons = all('[data-lang-pick]');
  const [title] = all('title');
  const show = () => {
    title.textContent = title.dataset[root.dataset.lang];
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.langPick === root.dataset.lang));
  };
  for (const b of buttons)
    b.addEventListener('click', () => {
      root.dataset.lang = b.dataset.langPick;
      root.lang = b.dataset.langPick;
      rememberLanguage(b.dataset.langPick);
      show();
      window.dispatchEvent(new Event('site:language'));
    });
  show();
}

function header() {
  const top = document.querySelector('.top');
  const place = () => top.classList.toggle('solid', scrollY > innerHeight * 0.55);
  addEventListener('scroll', place, { passive: true });
  place();
}

function film() {
  const video = $('heroFilm');
  const stop = $('filmStop');
  const saving = Reflect.get(navigator, 'connection')?.saveData;
  if (calm || saving || onPhone) return;
  video.src = video.dataset.src;
  let wanted = true;
  const label = () =>
    (stop.innerHTML = both(wanted ? ['Film anhalten', 'Pause film'] : ['Film abspielen', 'Play film']));
  const play = () => video.play().catch(() => {});
  video.addEventListener('playing', () => (stop.hidden = false), { once: true });
  stop.addEventListener('click', () => {
    wanted = !wanted;
    label();
    if (wanted) play();
    else video.pause();
  });
  new IntersectionObserver(([seen]) => {
    if (seen.isIntersecting && wanted) play();
    else video.pause();
  }).observe(video);
}

function sendLink() {
  const address = new URL(root.dataset.drive || location.pathname, location.href).href;
  const send = async (button) => {
    try {
      if (navigator.share) await navigator.share({ title: 'Glowlane', url: address });
      else {
        await navigator.clipboard.writeText(address);
        button.innerHTML = both(['Link kopiert. Schick ihn dir selbst.', 'Link copied. Send it to yourself.']);
      }
    } catch (e) {
      if (e.name !== 'AbortError') button.textContent = address.replace('https://', '');
    }
  };
  for (const button of all('button.send')) button.addEventListener('click', () => send(button));
}

function keepInView(id) {
  if (onPhone) $(id).scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}

function receiptLine(situation, right) {
  const item = document.createElement('li');
  item.innerHTML = right
    ? `<span>${both(['Fehlerfrei', 'No mistake'])}</span><span>0,00</span>`
    : `<span>${both(situation.line)}</span><span>0,00</span>`;
  return item;
}

function situations() {
  let at = 0;
  let mistakes = 0;
  let shows = SITUATIONS[0].alt;
  const picture = $('scenePic');
  const lines = $('rLines');
  const empty = lines.innerHTML;

  const preload = (index) => {
    const next = SITUATIONS[index];
    if (!next) return;
    new Image().src = MEDIA + next.picture;
    if (next.turns) for (let i = next.turns[0]; i <= next.turns[1]; i++) new Image().src = lookFrame(i);
  };

  const describe = (text) => {
    shows = text;
    picture.alt = spoken(text);
  };

  const turnHead = ({ turns: [from, to] }) => {
    if (calm) {
      picture.src = lookFrame(to);
      return;
    }
    let frame = from;
    const turn = setInterval(() => {
      picture.src = lookFrame(++frame);
      if (frame >= to) clearInterval(turn);
    }, 70);
  };

  const answer = (situation, chosen, buttons) => {
    situation.answers.forEach((option, i) => {
      buttons[i].disabled = true;
      if (option.right) buttons[i].classList.add('right');
      else if (option === chosen) buttons[i].classList.add('wrong');
    });
    if (!chosen.right) mistakes++;
    lines.querySelector('.rWait')?.remove();
    lines.append(receiptLine(situation, chosen.right));
    const opening = chosen.right ? ['Richtig.', 'Right.'] : ['Das wäre ein Fehler.', 'That would be a mistake.'];
    $('verdict').innerHTML =
      `<p><strong>${both(opening)}</strong> ${both(situation.why)}</p>` +
      `<a class="quiet" data-play href="${GAME + PRACTICE[situation.practice]}">${both(['Genau das im Auto üben', 'Practise exactly this in the car'])}</a>`;
    if (situation.turns) turnHead(situation);
    if (situation.altAfter) describe(situation.altAfter);
    const last = at === SITUATIONS.length - 1;
    if (last) $('rEnd').innerHTML = both(closing(mistakes));
    $('nextOne').hidden = last;
    $('askEnd').hidden = !last;
    if (!last) $('nextOne').focus({ preventScroll: true });
    keepInView(last ? 'askEnd' : 'nextOne');
    preload(at + 1);
  };

  const show = (focus) => {
    const situation = SITUATIONS[at];
    picture.src = MEDIA + situation.picture;
    describe(situation.alt);
    $('sceneAt').textContent = situation.street;
    $('askT').innerHTML = both(situation.ask);
    $('verdict').textContent = '';
    $('nextOne').hidden = true;
    $('askEnd').hidden = true;
    const buttons = situation.answers.map((option) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = both(option.say);
      button.addEventListener('click', () => answer(situation, option, buttons));
      return button;
    });
    $('answers').replaceChildren(...buttons);
    if (!focus) return;
    $('askT').focus({ preventScroll: true });
    keepInView('scene');
  };

  $('nextOne').innerHTML = both(['Nächste Situation', 'Next situation']);
  $('nextOne').addEventListener('click', () => {
    at++;
    show(true);
  });
  $('askAgain').addEventListener('click', () => {
    at = 0;
    mistakes = 0;
    lines.innerHTML = empty;
    $('rEnd').textContent = '';
    show(true);
  });
  addEventListener('site:language', () => describe(shows));
  show(false);
}

function cars() {
  const car =
    '<svg viewBox="0 0 24 14"><path d="M3 5.5 5.6 1.6C6 1 6.700.7 7.400.7h6.400c.7 0 1.300.3 1.700.800L18.600 5l3 .7c.8.2 1.400.9 1.400 1.700v2.400c0 .7-.6 1.200-1.200 1.200h-1.300a2.600 2.600 0 0 1-5.200 0H8.200a2.600 2.600 0 0 1-5.200 0H2.200C1.500 11 1 10.500 1 9.800V7.500c0-1 .8-1.900 2-2z"/></svg>';
  const failed = new Set();
  for (let i = 0; failed.size < 37; i++) failed.add((i * 61 + 17) % 100);
  $('cars').innerHTML = Array.from({ length: 100 }, (_, i) =>
    failed.has(i) ? car.replace('<svg', '<svg class="out"') : car,
  ).join('');
}

function headTurn() {
  const range = $('lookRange');
  const picture = $('lookPic');
  const found = $('lookFound');
  let loaded = false;
  const load = () => {
    if (loaded) return;
    loaded = true;
    for (let i = 0; i < LOOK_FRAMES; i++) new Image().src = lookFrame(i);
  };
  new IntersectionObserver(
    ([seen], watcher) => {
      if (!seen.isIntersecting) return;
      load();
      watcher.disconnect();
    },
    { rootMargin: '400px' },
  ).observe(range);
  range.addEventListener('input', () => {
    const frame = Number(range.value);
    picture.src = lookFrame(frame);
    if (frame >= 14)
      found.innerHTML = both([
        'Da ist es. Im Spiegel war es nicht zu sehen.',
        'There it is. The mirror did not show it.',
      ]);
    else if (frame <= 3) found.innerHTML = both(['Links ist frei. Und rechts?', 'The left is clear. And the right?']);
    else found.textContent = '';
  });
}

function driveIn(cityId) {
  const place = PLACES.find(({ city, start }) => start && city === cityId);
  const map = mapOf(place);
  return map === place.pack ? '?town=' + map + '&city=1&route=exam' : '?world=' + map + '&place=' + place.id;
}

function towns() {
  const names = {
    offenbach: 'Offenbach am Main',
    frankfurt: 'Frankfurt am Main',
    paderborn: 'Paderborn',
    bamberg: 'Bamberg',
  };
  const buttons = all('[data-town]');
  for (const b of buttons)
    b.addEventListener('click', () => {
      const id = b.dataset.town;
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === b));
      for (const text of all('[data-for]')) text.hidden = text.dataset.for !== id;
      $('townT').textContent = names[id];
      $('townMap').src = MEDIA + 'map-' + id + '.svg';
      $('townMap').alt = spoken(['Straßennetz von ' + names[id], 'Street map of ' + names[id]]);
      $('townGo').href = GAME + driveIn(id);
    });
}

language();
header();
film();
sendLink();
situations();
cars();
headTurn();
towns();
if (onPhone) countPhoneVisit(root.dataset.lang, { driveLink: !!root.dataset.drive });
