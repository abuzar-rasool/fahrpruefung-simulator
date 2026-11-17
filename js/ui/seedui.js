'use strict';
// Town and route number (seed): shown in the menu and the report so a drive can be repeated.
// By default every new drive after the first gets a new town; the page reloads with ?seed=N&go=mode.
(function seedUi() {
  const q = (k) => (location.search.match(new RegExp('[?&]' + k + '=(\\w+)')) || [])[1];
  const keep = () => { try { return localStorage.getItem('fahrsimKeepSeed') === '1'; } catch (e) { return false; } };
  const url = (seed, go) => location.pathname + '?seed=' + seed + (go ? '&go=' + go : '') + (/[?&]nointro/.test(location.search) ? '&nointro' : '');
  let drives = 0;
  const start0 = startDrive;
  startDrive = function (mode) {
    // tests (webdriver) drive the town they loaded; people get a fresh town for every drive unless they pinned the number
    if (drives > 0 && !keep() && !navigator.webdriver) { location.href = url(1 + Math.floor(Math.random() * 99998), mode); return; }
    drives++; start0(mode);
  };
  const report0 = showReport;
  showReport = function () {
    report0();
    const r = document.getElementById('report'); if (!r) return; let el = document.getElementById('seedRep');
    if (!el) { el = document.createElement('p'); el.id = 'seedRep'; el.style.cssText = 'opacity:.75;font-size:13px;margin:10px 0 0;text-align:center'; (r.querySelector('.card') || r.firstElementChild || r).appendChild(el); }
    const i = MAP.info.route || {};
    el.textContent = 'Strecke Nr. ' + MAP.seed + ' (' + (i.km || '?') + ' km) – mit dieser Nummer im Menü wiederholbar · Route no. ' + MAP.seed + ' – enter this number in the menu to drive it again';
  };
  window.addEventListener('DOMContentLoaded', () => {
    const menu = document.getElementById('menu'); if (!menu) return;
    const box = document.createElement('div'); box.id = 'seedBox';
    box.style.cssText = 'margin:12px auto 0;display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;font-size:14px;opacity:.92';
    box.innerHTML = '<label for="seedIn"><span class="bi"><span class="de">Stadt und Strecke Nr.</span><span class="en">Town and route no.</span></span></label><input id="seedIn" inputmode="numeric" size="6" style="width:84px;padding:5px 8px;border-radius:8px;border:1px solid #8884;background:#0002;color:inherit;font:inherit;text-align:center"><button id="seedGo" type="button" style="padding:5px 12px;border-radius:8px;border:1px solid #8884;background:#0002;color:inherit;font:inherit;cursor:pointer"><span class="bi"><span class="de">Laden</span><span class="en">Load</span></span></button><button id="seedNew" type="button" style="padding:5px 12px;border-radius:8px;border:1px solid #8884;background:#0002;color:inherit;font:inherit;cursor:pointer"><span class="bi"><span class="de">Neue Stadt</span><span class="en">New town</span></span></button><label style="display:flex;gap:6px;align-items:center"><input id="seedKeep" type="checkbox"><span class="bi"><span class="de">gleiche Strecke wiederholen</span><span class="en">repeat this route</span></span></label>';
    const modes = menu.querySelector('.mode'); if (modes) modes.parentElement.insertAdjacentElement('afterend', box); else menu.appendChild(box);
    const inp = document.getElementById('seedIn'), kp = document.getElementById('seedKeep'); inp.value = MAP.seed; kp.checked = keep();
    const load = () => { const v = parseInt(inp.value, 10); if (v > 0) location.href = url(v); };
    document.getElementById('seedGo').onclick = load; inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') load(); });
    document.getElementById('seedNew').onclick = () => { location.href = url(1 + Math.floor(Math.random() * 99998)); };
    kp.onchange = () => { try { localStorage.setItem('fahrsimKeepSeed', kp.checked ? '1' : '0'); } catch (e) { /* private mode */ } };
    // continue straight into the drive after a reload for a new town
    const go = q('go'); if (go) { const t = setInterval(() => { if (typeof scene !== 'undefined' && scene && typeof renderer !== 'undefined' && renderer) { clearInterval(t); setTimeout(() => { drives = 0; startDrive(go); }, 300); } }, 200); }
  });
})();
