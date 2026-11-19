import { CAR } from '../sim/player.js';
import { cityClip } from './city-clips.js';

const ranges = { church: 400, bus: 65, tram: 150, shops: 32, birds: 58, school: 55 };

export function townSoundSites(map, shops) {
  const sites = { shops, birds: [], school: [], church: [] };
  for (const edge of map.edgeList) {
    if (!edge.school && edge.kind !== 'zone' && edge.kind !== 'land') continue;
    const point = edge.poly.at(edge.school ? edge.zebra : edge.len / 2);
    const offset = edge.hw + edge.sw + 2;
    sites[edge.school ? 'school' : 'birds'].push({ x: point.x - point.dz * offset, z: point.z + point.dx * offset });
  }
  for (const park of map.parks) {
    if (park.kind === 'park') sites.birds.push({ x: park.x0 + 5, z: (park.z0 + park.z1) / 2 });
  }
  const lot = map.parks.find((p) => p.kind === 'square') || map.parks.find((p) => p.kind === 'park');
  if (lot) sites.church.push({ x: lot.x1 - 6, z: lot.z1 - 6 });
  return sites;
}

function nearby(points, listener, range) {
  let closest;
  let best = range * range;
  for (const point of points) {
    const distance = (point.x - listener.x) ** 2 + (point.z - listener.z) ** 2;
    if (distance < best) {
      best = distance;
      closest = point;
    }
  }
  return closest;
}

export function hourStrike(now) {
  const clock = new Date(now);
  const seconds = clock.getSeconds();
  if (clock.getMinutes() || seconds % 2 || seconds / 2 >= (clock.getHours() % 12 || 12)) return null;
  return Math.floor(now / 1000);
}

export function cityAmbience(ctx, master, sites) {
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
  const next = new Map();
  let lastStrike = null;

  function play(kind, point, loop = false) {
    if (!buffers.has(kind)) buffers.set(kind, cityClip(ctx, kind));
    const source = ctx.createBufferSource();
    source.buffer = buffers.get(kind);
    source.loop = loop;
    const pan = ctx.createPanner();
    pan.distanceModel = 'linear';
    pan.refDistance = kind === 'church' ? 45 : 4;
    pan.maxDistance = ranges[kind];
    pan.setPosition(point.x, kind === 'church' ? 18 : kind === 'birds' ? 4 : 1.5, point.z);
    source.connect(pan);
    pan.connect(cabin);
    const voice = { source, pan };
    playing.set(kind, voice);
    source.onended = () => {
      source.disconnect();
      pan.disconnect();
      if (playing.get(kind) === voice) playing.delete(kind);
    };
    source.start();
    return voice;
  }

  function stop(kind) {
    const voice = playing.get(kind);
    if (voice) {
      playing.delete(kind);
      voice.source.stop();
      voice.pan.disconnect();
    }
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

  function phrase(kind, listener, interval) {
    const t = ctx.currentTime;
    if (t < (next.get(kind) || 0)) return;
    const point = nearby(sites[kind], listener, ranges[kind]);
    if (point) play(kind, point);
    next.set(kind, t + (point ? interval + Math.random() * 1.8 : 0.4));
  }

  function update(active, player, traffic, daylight, now = Date.now()) {
    if (!active) {
      for (const kind of playing.keys()) stop(kind);
      next.clear();
      return;
    }
    const heading = player.h - player.lookYaw;
    ctx.listener.setPosition(player.x, CAR.eye[1], player.z);
    ctx.listener.setOrientation(Math.cos(heading), 0, Math.sin(heading), 0, 1, 0);
    const bus = traffic.bus;
    transit('bus', bus?.st !== 'away' && bus, player, 1 + (bus?.v || 0) * 0.08);
    transit('tram', traffic.train.on && traffic.train, player, 1);
    phrase('shops', player, 3.1);
    if (daylight) {
      phrase('birds', player, 2.3);
      phrase('school', player, 3.6);
    }
    const strike = hourStrike(now);
    if (strike !== null && strike !== lastStrike) {
      lastStrike = strike;
      const point = nearby(sites.church, player, ranges.church);
      if (point) {
        stop('church');
        play('church', point);
      }
    }
  }
  update.setSites = (fresh) => {
    for (const kind of playing.keys()) stop(kind);
    next.clear();
    sites = fresh;
  };
  return update;
}
