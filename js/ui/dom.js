import { SIM } from '../core/state.js';

export const $ = (id) => document.getElementById(id);
export const $$ = (selector) => [...document.querySelectorAll(selector)];
export const $1 = (selector) => document.querySelector(selector);

export const isEn = () => SIM.opt.lang === 'en';
export const tx = (de, en) => (isEn() ? en : de);
export const bi = (de, en) => '<span class="de">' + de + '</span><span class="en">' + en + '</span>';
export const biPair = ([de, en]) => bi(de, en);
export function pick(text) {
  const i = text.indexOf(' · ');
  if (i < 0) return text;
  return isEn() ? text.slice(i + 3) : text.slice(0, i);
}
export function langFromBrowser() {
  const first = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  return String(first).toLowerCase().startsWith('de') ? 'de' : 'en';
}
