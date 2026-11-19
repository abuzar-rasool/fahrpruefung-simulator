import { escHtml } from '../core/util.js';
import { SIM } from '../core/state.js';
import { EX, exSummary } from '../sim/examiner.js';
import { tipFor } from './tips.js';
import { speakStop } from '../audio/sound.js';
import { $ } from './dom.js';
import { seedReportNote } from './seedui.js';
import { busEmit } from '../core/events.js';

export function showReport() {
  speakStop();
  SIM.state = 'report';
  EX.phase = 'done';
  $('drive').hidden = true;
  $('crash').hidden = true;
  $('pause').hidden = true;
  $('tip').hidden = true;
  const s = exSummary();
  busEmit('reportViewed', {
    mode: SIM.mode,
    verdict: s.verdict,
    minor_faults: s.light,
    serious_faults: s.severe,
    ended_early: !!s.fatal,
  });
  const mm = Math.floor(s.time / 60);
  const ss = Math.round(s.time % 60);
  const vt = {
    pass: ['Bestanden', 'Passed'],
    border: ['Grenzwertig', 'Borderline'],
    fail: ['Nicht bestanden', 'Not passed'],
  }[s.verdict];
  const catN = {
    VB: ['Verkehrsbeobachtung', 'Observation'],
    FP: ['Fahrzeugpositionierung', 'Positioning'],
    GA: ['Geschwindigkeitsanpassung', 'Speed adaptation'],
    KO: ['Kommunikation', 'Communication (signals)'],
    FB: ['Fahrzeugbedienung / umweltbewusste Fahrweise', 'Vehicle control / eco driving'],
  };
  const esc = escHtml;
  const bad = EX.faults.filter((f) => f.sev > 0);
  const good = new Set(EX.faults.filter((f) => f.sev === 0).map((f) => f.code));
  const env = SIM.env || {};
  const dt = new Date();
  const date =
    String(dt.getDate()).padStart(2, '0') + '.' + String(dt.getMonth() + 1).padStart(2, '0') + '.' + dt.getFullYear();
  let h = '<div class="sheet"><div class="stamp ' + s.verdict + '">' + vt[0] + '<small>' + vt[1] + '</small></div>';
  h +=
    '<h3>Prüfprotokoll · Praktische Fahrerlaubnisprüfung Klasse B</h3><div class="sub">Übungsauswertung nach dem Fahraufgabenkatalog – kein amtliches Dokument · Practice record modelled on the official test sheet</div>';
  h +=
    '<div class="meta"><div><span>Datum · Date</span><b>' +
    date +
    '</b></div><div><span>Fahrzeit · Time</span><b>' +
    mm +
    ':' +
    String(ss).padStart(2, '0') +
    ' min</b></div><div><span>Strecke · Distance</span><b>' +
    (s.dist / 1000).toFixed(1) +
    ' km</b></div><div><span>Getriebe · Gearbox</span><b>' +
    (SIM.opt.trans === 'manual' ? 'Schaltung' : 'Automatik') +
    '</b></div><div><span>Bedingungen · Conditions</span><b>' +
    (env.rain ? 'Regen' : env.wet ? 'nass' : 'trocken') +
    (env.dark ? ', dunkel' : '') +
    '</b></div><div><span>Fahrart · Mode</span><b>' +
    ({ exam: 'Prüfungsfahrt', train: 'Üben mit Hilfen', free: 'Freies Fahren', demo: 'Vorführfahrt' }[SIM.mode] || '') +
    '</b></div></div>';
  h +=
    '<div class="h">Fahrkompetenzbereiche · Competence areas</div><table><tr><th>Bereich · Area</th><th class="n">leicht</th><th class="n">schwer</th><th>Bewertung · Rating</th></tr>';
  for (const c of ['VB', 'FP', 'GA', 'KO', 'FB']) {
    const l = bad.filter((f) => f.cat === c && f.sev === 1).length;
    const sv = bad.filter((f) => f.cat === c && f.sev >= 2).length;
    const gr = sv ? 1 : l > 2 ? 1 : l ? 2 : 3;
    h +=
      '<tr><td>' +
      catN[c][0] +
      '<div class="en">' +
      catN[c][1] +
      '</div></td><td class="n">' +
      (l || '–') +
      '</td><td class="n">' +
      (sv || '–') +
      '</td><td><span class="meter g' +
      gr +
      '"><i></i><i></i><i></i></span> &nbsp;' +
      ['', 'üben · needs work', 'ordentlich · fair', 'gut · good'][gr] +
      '</td></tr>';
  }
  h += '</table>';
  const tasks = [
    ['Anfahren vom Fahrbahnrand', 'Pulling out from the kerb', /^pull(Ind|Sh|Mir|cut)$/, EX.started],
    [
      'Kreuzungen und Einmündungen: Abbiegen, Vorfahrt, Ampel, Stoppschild',
      'Junctions: turning, right of way, lights, stop sign',
      /^(ind|mir|sh|row|rowH|pedturn|rvlfast|yieldfast|stop|stopline|indwrong|red|yellow)$/,
      good.has('turnok') || s.dist > 300,
    ],
    ['Kreisverkehr', 'Roundabout', /^rb/, good.has('rbok')],
    ['Vorbeifahren an Hindernissen, Engstelle', 'Passing obstacles, narrow section', /^narrow/, EX.seen.narrow],
    ['Haltestelle (Bus mit Warnblinklicht)', 'Bus stop', /^bus$/, EX.seen.bus],
    ['Fußgängerüberweg', 'Zebra crossing', /^zebra$/, good.has('zebraok')],
    ['Bahnübergang', 'Level crossing', /^rail$/, EX.seen.rail],
    [
      'Autobahn: Ein- und Ausfädeln, Fahrstreifenwechsel',
      'Autobahn: merging, exiting, lane changes',
      /^(lc|merge|exit|ab|keepR|passR|shoulder)/,
      good.has('mergeok'),
    ],
    [
      'Geradeausfahren: Geschwindigkeit, Abstand, Fahrbahnbenutzung',
      'Driving straight: speed, distance, road position',
      /^(speed|follow|lat|slow|kerb|wrong|bikelane|offroad|wrongway|keepright)/,
      s.dist > 300,
    ],
    ['Radfahrer, Fahrradstraße', 'Cyclists, cycle street', /^bike/, EX.seen.bikeStreet],
    ['Einsatzfahrzeug mit Blaulicht', 'Emergency vehicle', /^siren$/, EX.seen.siren],
    ['Ausparkendes Fahrzeug', 'Car pulling out', /^pullout$/, EX.seen.pullout],
    [
      'Ball / Kind / Fußgänger auf der Fahrbahn',
      'Ball, child or pedestrian on the road',
      /^(ball|pednear|pedhit)$/,
      EX.seen.ball || good.has('ballok'),
    ],
    [
      'Licht, Scheibenwischer, Schalten',
      'Lights, wipers, gear changes',
      /^(lights|wiper|stall|hirev|lorev|coast)$/,
      !!(env.dark || env.wet || SIM.opt.trans === 'manual'),
    ],
    [
      'Grundfahraufgabe: Abbremsen mit höchstmöglicher Verzögerung',
      'Basic task: emergency stop',
      /^gb$/,
      good.has('gbok'),
    ],
    [
      'Grundfahraufgabe: Rückwärtsfahren in eine Parklücke (längs)',
      'Basic task: reverse parallel parking',
      /^park/,
      EX.seen.park,
    ],
    [
      'Grundfahraufgabe: Rückwärtsfahren nach rechts um eine Ecke',
      'Basic task: reversing round a corner to the right',
      /^rev(Bad|Minor|Look|Fast)$/,
      EX.seen.rev,
    ],
    ['Grundfahraufgabe: Umkehren', 'Basic task: turning round', /^(turnBad|turnMoves)$/, EX.seen.turn],
  ];
  h +=
    '<div class="h">Fahraufgaben · Driving tasks</div><table><tr><th>Aufgabe · Task</th><th class="n">leicht</th><th class="n">schwer</th></tr>';
  for (const [de, en, re, seen] of tasks) {
    const fs = bad.filter((f) => re.test(f.code));
    const l = fs.filter((f) => f.sev === 1).length;
    const sv = fs.length - l;
    const cls = fs.length ? 'bad' : seen ? 'ok' : 'na';
    h +=
      '<tr class="' +
      cls +
      '"><td><span class="box">' +
      (fs.length ? '✗' : seen ? '✓' : '') +
      '</span>' +
      de +
      ' <span class="en">· ' +
      en +
      (cls === 'na' ? ' (nicht vorgekommen · not met)' : '') +
      '</span></td><td class="n">' +
      (l || '') +
      '</td><td class="n">' +
      (sv || '') +
      '</td></tr>';
  }
  h += '</table>';
  h += '<div class="h">Fehlerprotokoll · Fault log</div>';
  if (!EX.faults.length) h += '<p style="color:var(--paper-ink)">Keine Fehler notiert. · No faults noted.</p>';
  else {
    h += '<table>';
    for (const f of EX.faults) {
      const t = Math.floor(f.t / 60) + ':' + String(Math.floor(f.t % 60)).padStart(2, '0');
      const lab = ['gut', 'leicht', 'schwer', 'Abbruch'][f.sev];
      const tip = f.sev > 0 ? tipFor(f.code) : null;
      h +=
        '<tr><td class="n" style="width:46px;font-size:13px">' +
        t +
        '</td><td style="width:70px"><span class="pill s' +
        f.sev +
        '">' +
        lab +
        '</span></td><td>' +
        esc(f.de) +
        '<div class="en">' +
        esc(f.en) +
        '</div>' +
        (tip
          ? '<details><summary>So geht es richtig · How to do it right</summary><p>' +
            esc(tip[0]) +
            '</p><p>' +
            esc(tip[1]) +
            '</p></details>'
          : '') +
        '</td></tr>';
    }
    h += '</table>';
  }
  h +=
    '<div class="h">Ergebnis · Result</div><p style="color:var(--paper-ink);margin:2px 0"><b>' +
    vt[0] +
    ' · ' +
    vt[1] +
    '</b> — ' +
    s.light +
    ' leichte, ' +
    s.severe +
    ' schwere Fehler' +
    (s.fatal ? ', ' + s.fatal + ' mit sofortiger Beendigung' : '') +
    ', ' +
    s.good +
    '× gut gemacht.</p>';
  h +=
    '<p style="color:var(--paper-dim);font-size:12px;max-width:none">Maßstab: Ein schwerer Fehler (Gefährdung, Rotlicht, Stoppschild, Vorfahrt) führt zum Nichtbestehen; leichte Fehler nur, wenn sie sich häufen. In der echten Prüfung entscheidet der Prüfer nach dem Gesamteindruck. · One serious fault fails the test; minor faults only when they pile up. In the real test the examiner judges the overall drive.</p>';
  h += '<div class="sign"><span>Prüfer (Simulation) · Examiner</span><span>Bewerber · Candidate</span></div></div>';
  const cats = Object.keys(s.cats).sort((a, b) => s.cats[b] - s.cats[a]);
  if (cats.length)
    h +=
      '<h2>Wo du üben solltest · Where to practise</h2><p>' +
      cats
        .map((c) => esc(catN[c][0] + ' · ' + catN[c][1]) + ': <b style="color:var(--ink)">' + s.cats[c] + '</b>')
        .join(' &nbsp;·&nbsp; ') +
      '</p>';
  $('repBody').innerHTML = h;
  $('report').hidden = false;
  seedReportNote();
}
