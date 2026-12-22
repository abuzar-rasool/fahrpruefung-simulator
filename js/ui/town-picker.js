import { CITY_GROUPS } from '../data/cities.js';
import { uiSfx } from '../audio/uisfx.js';
import { $, $$, bi } from './dom.js';
import { PLACE_GROUPS, PLACE_LINES, placeName, placePic } from './places.js';
import { goToTown, placeHasExam, townChoice } from './seedui.js';

const FADE_MS = 200;
const ONLY_PRACTICE = ['Nur Üben', 'Practice only'];
const MORE = PLACE_GROUPS.find((g) => g.id === 'more');
const PICK = { key: '', busy: false };

const rows = () => $$('#townList .pickRow').filter((row) => row.getClientRects().length > 0);

function rowHtml(key, name) {
  const line = placeHasExam(key) ? PLACE_LINES[key] : ONLY_PRACTICE;
  return (
    '<button class="pickRow" type="button" role="radio" aria-checked="false" data-town="' +
    key +
    '"><span class="ml"><strong>' +
    bi(name[0], name[1]) +
    '</strong><small>' +
    bi(line[0], line[1]) +
    '</small></span></button>'
  );
}

function listHtml() {
  const cities = CITY_GROUPS.map(
    (group) =>
      '<h2>' +
      bi(group.shortDe, group.shortEn) +
      '</h2>' +
      group.areas.map((area) => rowHtml(area.pick, [area.areaDe, area.areaEn])).join(''),
  ).join('');
  const more = MORE.keys.map((key) => rowHtml(key, placeName(key))).join('');
  return (
    cities +
    '<details class="fold" id="townMore"><summary>' +
    bi(MORE.title[0], MORE.title[1]) +
    '</summary>' +
    more +
    '</details>'
  );
}

function showPicture(key) {
  const view = $('townView');
  const src = placePic(key);
  if (view.dataset.pic === src) return;
  view.dataset.pic = src;
  const img = new Image();
  img.alt = '';
  img.src = src;
  img
    .decode()
    .then(() => {
      if (view.dataset.pic !== src) return;
      const old = [...view.children];
      view.append(img);
      setTimeout(() => old.forEach((el) => el.remove()), FADE_MS);
    })
    .catch(() => {});
}

function choose(key) {
  PICK.key = key;
  for (const row of $$('#townList .pickRow')) {
    const on = row.dataset.town === key;
    row.setAttribute('aria-checked', String(on));
    row.tabIndex = on ? 0 : -1;
  }
  showPicture(key);
}

function setBusy(busy) {
  const go = $('bTownGo');
  PICK.busy = busy;
  go.disabled = busy;
  go.setAttribute('aria-busy', String(busy));
  go.innerHTML = busy ? bi('Wird geladen', 'Loading') : bi('Hier fahren', 'Drive here');
}

export function openTownPicker() {
  const key = townChoice();
  setBusy(false);
  const more = $('townMore');
  if (more instanceof HTMLDetailsElement) more.open = MORE.keys.includes(key);
  $('townList').scrollTop = 0;
  choose(key);
}

function confirm(close) {
  if (PICK.busy) return;
  uiSfx('confirm');
  if (goToTown(PICK.key)) setBusy(true);
  else close();
}

function listKey(ev, close) {
  const list = rows();
  const at = list.indexOf(document.activeElement);
  if (at < 0) return;
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[ev.key];
  if (step) {
    ev.preventDefault();
    const row = list[(at + step + list.length) % list.length];
    choose(row.dataset.town);
    row.focus();
    uiSfx('hover');
  } else if (ev.key === 'Enter' && !ev.repeat) {
    ev.preventDefault();
    choose(list[at].dataset.town);
    confirm(close);
  }
}

export function bindTownPicker(close) {
  const list = $('townList');
  list.innerHTML = listHtml();
  list.addEventListener('click', (ev) => {
    const row = ev.target instanceof Element ? ev.target.closest('.pickRow') : null;
    if (!(row instanceof HTMLElement)) return;
    choose(row.dataset.town);
    uiSfx('select');
  });
  list.addEventListener('keydown', (ev) => listKey(ev, close));
  $('townMore').addEventListener('toggle', () => {
    const list = rows();
    if (!list.some((row) => row.tabIndex === 0) && list.length) list[0].tabIndex = 0;
  });
  $('bTownGo').addEventListener('click', () => confirm(close));
}
