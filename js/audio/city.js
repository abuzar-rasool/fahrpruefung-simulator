import { CAR } from '../sim/player.js';
import { cityClip } from './city-clips.js';
import { loopClip } from './clips.js';
import { doppler } from './hearing.js';
import { listGrid, listNear } from '../core/grid.js';

const CLIP_LEVEL = { church: 1, bus: 3, tram: 2.4, birds: 0.9 };
const BESIDE_TRAM = 20;
const ranges = { church: 400, bus: 65, tram: 150, birds: 58 };

export function townSoundSites(map) {
  const sites = { birds: [], church: [] };
  for (const edge of map.edgeList) {
    if (edge.school || (edge.kind !== 'zone' && edge.kind !== 'land')) continue;
    const point = edge.poly.at(edge.len / 2);
    const offset = edge.hw + edge.sw + 2;
    sites.birds.push({ x: point.x - point.dz * offset, z: point.z + point.dx * offset });
  }
  for (const park of map.parks) {
    if (park.kind === 'park') sites.birds.push({ x: park.x0 + 5, z: (park.z0 + park.z1) / 2 });
  }
  const lot = map.parks.find((p) => p.kind === 'square') || map.parks.find((p) => p.kind === 'park');
  if (lot) sites.church.push({ x: lot.x1 - 6, z: lot.z1 - 6 });
  return sites;
}

const NEAR = [];
function nearby(points, listener, range) {
  let closest;
  let best = range * range;
  for (const i of listNear(listGrid(points, 64), listener.x, listener.z, range, NEAR)) {
    const point = points[i];
    const distance = (point.x - listener.x) ** 2 + (point.z - listener.z) ** 2;
    if (distance < best) {
      best = distance;
      closest = point;
    }
  }
  return closest;
}

export function nearestMoving(list, listener) {
  let closest = null;
  let best = Infinity;
  for (const m of list || []) {
    const distance = Math.hypot(m.x - listener.x, m.z - listener.z);
    if (m.v < 0.3 || distance >= best) continue;
    best = distance;
    closest = m;
  }
  return closest;
}

export function hourStrike(now) {
  const clock = new Date(now);
  const seconds = clock.getSeconds();
  if (clock.getMinutes() || seconds % 2 || seconds / 2 >= (clock.getHours() % 12 || 12)) return null;
  return Math.floor(now / 1000);
}

export function cityAmbience(ctx, master, sites, clips = new Map()) {
  const cabin = ctx.createBiquadFilter();
  cabin.type = 'lowpass';
  cabin.frequency.value = 1800;
  cabin.Q.value = 0.7;
  const level = ctx.createGain();
  level.gain.value = 0.22;
  cabin.connect(level);
  level.connect(master);
  const buffers = new Map();
  const playing = new Map();
  const live = new Set();
  const next = new Map();
  let lastStrike = null;
  let ownBus = true;
  const track = { of: null, x: 0, z: 0, t: 0, shift: 1 };

  function play(kind, point, loop = false) {
    const recorded = clips.get(kind);
    if (!recorded && !buffers.has(kind)) buffers.set(kind, cityClip(ctx, kind));
    const source = ctx.createBufferSource();
    if (recorded && loop) loopClip(source, kind, recorded);
    else {
      source.buffer = recorded ?? buffers.get(kind);
      source.loop = loop;
    }
    const loudness = ctx.createGain();
    loudness.gain.value = recorded ? CLIP_LEVEL[kind] : 1;
    const pan = ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'linear';
    pan.refDistance = kind === 'church' ? 45 : 4;
    pan.maxDistance = ranges[kind];
    pan.setPosition(point.x, kind === 'church' ? 18 : kind === 'birds' ? 4 : 1.5, point.z);
    source.connect(loudness);
    loudness.connect(pan);
    pan.connect(cabin);
    const voice = { source, pan };
    playing.set(kind, voice);
    live.add(voice);
    source.onended = () => {
      live.delete(voice);
      source.disconnect();
      loudness.disconnect();
      pan.disconnect();
      if (playing.get(kind) === voice) playing.delete(kind);
    };
    source.start();
    return voice;
  }

  function silence(voice) {
    live.delete(voice);
    voice.source.stop();
    voice.pan.disconnect();
  }

  function stop(kind) {
    const voice = playing.get(kind);
    if (voice) {
      playing.delete(kind);
      silence(voice);
    }
  }

  function stopAll() {
    playing.clear();
    for (const voice of [...live]) silence(voice);
  }

  function transit(kind, point, listener, rate) {
    if (!point || Math.hypot(point.x - listener.x, point.z - listener.z) >= ranges[kind]) {
      stop(kind);
      return;
    }
    const voice = playing.get(kind) || play(kind, point, true);
    voice.pan.setPosition(point.x, 1.5, point.z);
    voice.source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.08);
  }

  function railShift(tram, listener) {
    const t = ctx.currentTime;
    const dt = t - track.t;
    if (dt < 0.05) return track.shift;
    const { of, x, z } = track;
    Object.assign(track, { of: tram, x: tram.x, z: tram.z, t });
    if (dt >= 0.5) track.shift = 1;
    else if (of === tram) {
      const { h, sv = 0 } = listener;
      const dx = tram.x - listener.x;
      const dz = tram.z - listener.z;
      const shift = doppler(dx, dz, Math.cos(h) * sv, Math.sin(h) * sv, (tram.x - x) / dt, (tram.z - z) / dt);
      track.shift = 1 + (shift - 1) * Math.min(1, Math.hypot(dx, dz) / BESIDE_TRAM);
    }
    return track.shift;
  }

  function phrase(kind, listener, interval) {
    const t = ctx.currentTime;
    if (t < (next.get(kind) || 0)) return;
    const point = nearby(sites[kind], listener, ranges[kind]);
    if (point) play(kind, point);
    const pause = Math.max(interval, clips.get(kind)?.duration ?? 0);
    next.set(kind, t + (point ? pause + Math.random() * (pause * 0.8) : 0.4));
  }

  function update(active, player, traffic, daylight, now = Date.now()) {
    if (!active) {
      stopAll();
      next.clear();
      return;
    }
    const heading = player.h - player.lookYaw;
    ctx.listener.setPosition(player.x, CAR.eye[1], player.z);
    ctx.listener.setOrientation(Math.cos(heading), 0, Math.sin(heading), 0, 1, 0);
    const bus = traffic.bus;
    transit('bus', ownBus && bus?.st !== 'away' && bus, player, 1 + (bus?.v || 0) * 0.08);
    const tram = nearestMoving(traffic.trams, player) || (traffic.train.on && traffic.train);
    transit('tram', tram, player, tram ? railShift(tram, player) : 1);
    if (daylight) phrase('birds', player, 2.3);
    const strike = hourStrike(now);
    if (strike !== null && strike !== lastStrike) {
      lastStrike = strike;
      const point = nearby(sites.church, player, ranges.church);
      if (point) play('church', point);
    }
  }
  update.setSites = (fresh) => {
    stopAll();
    next.clear();
    sites = fresh;
  };
  update.busHeardElsewhere = () => {
    ownBus = false;
    stop('bus');
  };
  return update;
}
