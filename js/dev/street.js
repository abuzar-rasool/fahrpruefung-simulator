import './street.css';
import { audioInit, speak } from '../audio/sound.js';
import { MUTED } from '../audio/uisfx.js';
import { DT, SIM } from '../core/state.js';
import { busOn } from '../core/events.js';
import { mulberry32, setRng } from '../core/util.js';
import { MAP } from '../core/map.js';
import { activitySites } from '../core/activities.js';
import { P, playerReset } from '../sim/player.js';
import { EX } from '../sim/examiner.js';
import {
  TR,
  mkVeh,
  placeOnLane,
  laneClear,
  trafficInit,
  trafficStep,
  updatePlayerNav,
  spawnZebraPed,
} from '../sim/traffic.js';
import { envApply } from '../render/env.js';
import { attractStop } from '../render/attract.js';
import { camera, carGroup, render, scene } from '../render/view.js';
import { frame, startDrive } from '../app/main.js';

const labels = {
  street: ['Stadtfahrt', 'City streets'],
  crossing: ['Zebrastreifen', 'Crosswalk'],
  cycle: ['Radverkehr', 'Cyclists'],
  bus: ['Bushaltestelle', 'Bus stop'],
  signal: ['Ampelkreuzung', 'Traffic lights'],
};
const text = (de, en) => (SIM.opt.lang === 'de' ? de : en);
function populate(site, driving) {
  setRng(mulberry32(MAP.seed));
  updatePlayerNav(P);
  TR.density = 1.25;
  trafficInit(P);
  const e = site?.e ?? P.loc?.e;
  if (!e || e.noAI || e.narrow) return;
  if (site?.tag === 'crossing') {
    TR.pedT = 22;
    spawnZebraPed(e);
  }
  if (site?.tag === 'cycle') {
    const lane = e.blane[site.idx];
    const s = lane.project(P.x, P.z).s + 10;
    if (s < lane.len - 6 && laneClear(e, site.idx, s, 'bike', 12)) {
      const bike = mkVeh('bike');
      placeOnLane(bike, e, site.idx, s);
      bike.v = bike.vb;
      TR.veh.push(bike);
    }
  }
  for (const [idx, lane] of e.lane.entries()) {
    if (!lane) continue;
    const s = lane.project(P.x, P.z).s + (driving && idx !== site?.idx ? -34 : -24);
    if (s < 5 || s > lane.len - 10 || !laneClear(e, idx, s, 'car', 18)) continue;
    const car = mkVeh('car');
    placeOnLane(car, e, idx, s);
    car.v = Math.min(e.limit / 5, 8);
    TR.veh.push(car);
  }
}

function practiceProgress({ tag, e, idx, goal }) {
  const end = idx ? e.na : e.nb;
  let entered = false;
  let finished = false;
  return () => {
    if (EX.crash) return text('Erneut versuchen', 'Try again');
    if (P.jx?.inEdge === e && P.jx.node === end) entered = true;
    const left = goal - e.lane[idx].project(P.x, P.z).s;
    const clear = tag === 'crossing' ? 4.5 : tag === 'bus' ? 8 : 0;
    const passed =
      tag === 'signal'
        ? entered && P.leftJx?.node === end && P.e && P.e !== e && !P.jx
        : P.e === e && P.dir === idx && left <= -clear;
    if (passed || finished) {
      finished = true;
      const n = EX.faults.filter((f) => f.sev > 0).length;
      return text('Ziel erreicht', 'Finished') + ' · ' + n + text(' Fehler', n === 1 ? ' fault' : ' faults');
    }
    if (entered && P.jx) return text('Kreuzung räumen', 'Clear the junction');
    if (P.e !== e || P.dir !== idx) return text('Strecke verlassen', 'Off route');
    const distance = Math.max(0, Math.round(left)) + ' m';
    if (tag === 'crossing' && TR.peds.some((p) => p.e === e && p.zebra && p.state !== 'leave'))
      return text('Fußgänger', 'Pedestrian') + ' · ' + distance;
    if (tag === 'bus' && TR.bus?.e === e && TR.bus.ind < 0) return text('Bus fährt an', 'Bus pulling out');
    if (left <= 0) return text('Weiterfahren', 'Continue');
    return text(...labels[tag]) + ' · ' + distance;
  };
}

export let runPreview;
export function streetPreview() {
  const query = new URLSearchParams(location.search);
  const values = query.get('street').split(',').map(Number);
  const fixed = values.length >= 3 && values.every(Number.isFinite) ? values : [278, -10, -0.115, 0.105];
  const sites = activitySites(MAP.edgeList);
  const groups = new Map();
  for (const site of sites) {
    if (!groups.has(site.tag)) groups.set(site.tag, []);
    groups.get(site.tag).push(site);
  }
  const bar = document.createElement('div');
  bar.id = 'street-tools';
  const selector = document.createElement('select');
  selector.setAttribute('aria-label', text('Übung', 'Activity'));
  for (const [tag, names] of Object.entries(labels)) if (groups.has(tag)) selector.add(new Option(text(...names), tag));
  const views = [
    { name: 'Deutsches Ledermuseum', camera: [-219, -1003, 1.19, 0.089] },
    { name: 'Marktplatz', camera: [490, -1165, 1.68, 0.035] },
    { name: 'S-Bahn Ledermuseum', camera: [-409, -1246, -2.14, 0.055] },
  ];
  if (!MAP.district && MAP.info.city && MAP.town === 'offenbach' && groups.has('street')) {
    groups.set('landmarks', views);
    selector.add(new Option(text('Sehenswürdigkeiten', 'Landmarks'), 'landmarks'));
  }
  const title = document.createElement('span');
  const next = document.createElement('button');
  next.textContent = '→';
  next.title = text('Nächster Ort', 'Next location');
  const play = document.createElement('button');
  play.id = 'practice';
  play.textContent = text('Fahren', 'Drive');
  bar.append(selector, title, next, play);
  const credit = document.createElement('a');
  credit.href = 'https://www.openstreetmap.org/copyright';
  credit.target = '_blank';
  credit.rel = 'noopener';
  credit.textContent = MAP.district
    ? MAP.info.attribution + ' · District preview'
    : '© OpenStreetMap contributors · HVBG Hessen · Mapillary';
  credit.style.cssText =
    'position:fixed;right:0;bottom:0;padding:3px 6px;font:10px system-ui;color:#fff;background:#121820a6;text-decoration:none';

  const view = document.getElementById('view');
  SIM.state = 'street';
  if (!MUTED && SIM.opt.sound && SIM.opt.voice) window.speechSynthesis?.getVoices();
  document.getElementById('menu').hidden = true;
  attractStop({ scene, camera, carGroup });
  scene.add(camera);
  let site;
  let index = Math.max(0, Number(query.get('spot')) | 0);
  function show(original = false) {
    const choices = groups.get(selector.value);
    if (!choices?.length) throw new Error('No practice approaches found in this district');
    index %= choices.length;
    next.disabled = choices.length === 1;
    const landmark = selector.value === 'landmarks' ? views[index] : null;
    site = landmark ? groups.get('street')[0] : choices[index];
    original = original || !!landmark;
    let [x, z, h, pitch = 0.105] = landmark ? landmark.camera : fixed;
    if (original) {
      const road = sites.find((s) => s.e.poly.project(x, z).dist < s.e.hw + s.e.sw + 3 && s.tag === 'street');
      if (road) site = road;
    } else {
      const a = site.e.lane[site.idx].at(Math.max(1, site.s - 3));
      x = a.x;
      z = a.z;
      h = Math.atan2(a.dz, a.dx);
      pitch = 0.045;
    }
    playerReset(x, z, h, 0);
    populate(original ? null : site, false);
    if (original && P.e?.lane?.[0]) {
      const e = P.e;
      const idx = e.lane[1] && Math.cos(e.lane[0].heading(0) - h) < 0 ? 1 : 0;
      const lane = e.lane[idx];
      if (!e.noAI && lane.len > 32) {
        const s = Math.max(6, Math.min(lane.len - 18, lane.project(x, z).s));
        site = { e, idx, tag: 'street', p: lane.at(s), s, goal: lane.len - 2 };
      }
    }
    if (site.tag === 'bus' && TR.bus?.e === site.e) {
      const bus = TR.bus;
      const dx = Math.cos(bus.h);
      const dz = Math.sin(bus.h);
      x = bus.x + dx * 9.5 - dz * 3;
      z = bus.z + dz * 9.5 + dx * 3;
      h = bus.h + Math.PI + 0.26;
      pitch = -0.035;
    } else if (site.tag === 'crossing') {
      const a = site.e.lane[site.idx].at(site.goal - 9);
      const c = site.e.poly.at(site.e.zebra);
      x = a.x;
      z = a.z;
      h = Math.atan2(c.z - z, c.x - x);
      pitch = -0.05;
    }
    title.textContent = landmark?.name || site.e.street || MAP.info?.en || MAP.town;
    camera.position.set(x, 1.63, z);
    camera.rotation.set(pitch, -h - Math.PI / 2, 0, 'YXZ');
    camera.fov = 56;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }
  if (groups.has(query.get('activity'))) selector.value = query.get('activity');
  show((!MAP.district || fixed === values) && !query.has('activity'));
  selector.onchange = () => {
    index = 0;
    show();
    selector.blur();
  };
  next.onclick = () => {
    index++;
    show();
    next.blur();
  };
  view.style.cursor = 'grab';
  view.onpointerdown = (e) => view.setPointerCapture(e.pointerId);
  view.onpointermove = (e) => {
    if (!view.hasPointerCapture(e.pointerId)) return;
    camera.rotation.y += e.movementX * 0.003;
    camera.rotation.x = Math.min(1, Math.max(-1, camera.rotation.x + e.movementY * 0.003));
  };
  const presets = [
    ['tag', 'klar'],
    ['abend', 'klar'],
    ['nacht', 'klar'],
    ['abend', 'regen'],
  ];
  window.addEventListener('keydown', (event) => {
    if (SIM.state !== 'street' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.code === 'KeyV') {
      audioInit();
      speak('Bitte biegen Sie an der Ampel nach links ab.', 'At the traffic lights, turn left.');
    }
    const preset = presets[Number(event.key) - 1];
    if (!preset) return;
    [SIM.cond.time, SIM.cond.weather] = preset;
    envApply();
  });
  let driving = false;
  play.onclick = () => {
    if (driving) {
      const url = new URL(location.href);
      url.searchParams.set('activity', selector.value === 'landmarks' ? 'landmarks' : site.tag);
      url.searchParams.set('spot', String(index));
      location.href = url.href;
      return;
    }
    driving = true;
    bar.classList.add('driving');
    document.getElementById('topR').insertBefore(bar, document.getElementById('toasts'));
    play.textContent = text('Orte', 'Locations');
    play.blur();
    selector.hidden = next.hidden = true;
    view.onpointerdown = view.onpointermove = null;
    view.style.cursor = '';
    attractStop({ scene, camera, carGroup });
    const retry = document.createElement('button');
    retry.textContent = text('Neustart', 'Retry');
    bar.insertBefore(retry, play);
    let status;
    retry.onclick = () => {
      retry.blur();
      startDrive('free', true);
      const { p } = site;
      playerReset(p.x, p.z, Math.atan2(p.dz, p.dx), 0);
      P.hand = false;
      populate(site, true);
      P.navEv.length = 0;
      Object.assign(EX, { started: true, inBay: false, wasBay: false });
      status = practiceProgress(site);
      title.textContent = status();
    };
    retry.click();
    busOn('step', () => {
      if (!bar.isConnected || SIM.frame % 6) return;
      const label = status();
      if (label !== title.textContent) title.textContent = label;
    });
    busOn('pause', (paused) => {
      bar.hidden = paused;
    });
    busOn('menu', () => {
      bar.remove();
      credit.remove();
      if (MAP.district) location.reload();
    });
    requestAnimationFrame(frame);
  };
  let last = performance.now();
  let acc = 0;
  function tick(now) {
    if (driving) return;
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= DT) {
      trafficStep(DT);
      acc -= DT;
    }
    render(true);
    requestAnimationFrame(tick);
  }
  runPreview = () => {
    document.body.append(credit, bar);
    last = performance.now();
    requestAnimationFrame(tick);
  };
}
