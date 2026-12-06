import { escHtml } from '../core/util.js';
import { SIM } from '../core/state.js';
import { EX, exSummary } from '../sim/examiner.js';
import { tipFor } from './tips.js';
import { speakStop } from '../audio/sound.js';
import { $, tx } from './dom.js';
import { seedReportNote } from './seedui.js';
import { busEmit } from '../core/events.js';
import { coachDriveEnd } from './coach.js';
import { obOpen } from './onboard.js';

const bi = (de, en) => '<span class="bi"><span class="de">' + de + '</span><span class="en">' + en + '</span></span>';

function htOfferEl() {
  const old = $('htOffer');
  if (old) return old;
  const el = document.createElement('div');
  el.id = 'htOffer';
  el.hidden = true;
  el.innerHTML =
    '<span class="hoIc" aria-hidden="true"><svg viewBox="0 0 48 48"><circle cx="24" cy="20" r="10"/><path d="M9 43c1-8 7-12 15-12s14 4 15 12"/><path class="ar" d="M4 14l5 6-5 6M44 14l-5 6 5 6"/></svg></span>' +
    '<p class="hoTxt"><span class="kicker">' +
    bi('Nächstes Level', 'Next level') +
    '</span><span class="de">Echte Schulterblicke per Webcam üben</span><span class="en">Train real shoulder checks with your webcam</span></p>' +
    '<div class="hoAct"><button class="btn" type="button" id="bHtOfferGo" data-sfx="confirm">' +
    bi('Einrichten (1 Min.)', 'Set up (1 min)') +
    '</button><button class="btn ghost" type="button" id="bHtOfferLater" data-sfx="back">' +
    bi('Später', 'Later') +
    '</button></div>';
  $('repBody').before(el);
  $('bHtOfferGo').onclick = () => {
    busEmit('htOffer', 'setup');
    el.hidden = true;
    obOpen();
  };
  $('bHtOfferLater').onclick = () => {
    busEmit('htOffer', 'later');
    el.hidden = true;
  };
  return el;
}

function htOfferShow(first) {
  const camOk = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const auto = !navigator.webdriver || /[?&]coach\b/.test(location.search);
  htOfferEl().hidden = !(first && auto && camOk && SIM.mode !== 'demo' && SIM.opt.htSetup !== 'done');
}

export function showReport() {
  const first = coachDriveEnd();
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
  const modeName = {
    exam: ['Prüfungsfahrt', 'Test drive'],
    train: ['Üben mit Hilfen', 'Practice with aids'],
    free: ['Freies Fahren', 'Free driving'],
    demo: ['Vorführfahrt', 'Demonstration drive'],
  }[SIM.mode] || ['', ''];
  const minor = tx('leicht', 'minor');
  const serious = tx('schwer', 'serious');
  let h = '<div class="sheet"><div class="stamp ' + s.verdict + '">' + tx(vt[0], vt[1]) + '</div>';
  h += tx(
    '<h3>Prüfprotokoll · Praktische Fahrerlaubnisprüfung Klasse B</h3><div class="sub">Übungsauswertung nach dem Fahraufgabenkatalog – kein amtliches Dokument</div>',
    '<h3>Test record – practical driving test, category B</h3><div class="sub">Practice record modelled on the official test sheet – not an official document</div>',
  );
  h +=
    '<div class="meta"><div><span>' +
    tx('Datum', 'Date') +
    '</span><b>' +
    date +
    '</b></div><div><span>' +
    tx('Fahrzeit', 'Time') +
    '</span><b>' +
    mm +
    ':' +
    String(ss).padStart(2, '0') +
    ' min</b></div><div><span>' +
    tx('Strecke', 'Distance') +
    '</span><b>' +
    (s.dist / 1000).toFixed(1) +
    ' km</b></div><div><span>' +
    tx('Getriebe', 'Gearbox') +
    '</span><b>' +
    (SIM.opt.trans === 'manual' ? tx('Schaltung', 'Manual') : tx('Automatik', 'Automatic')) +
    '</b></div><div><span>' +
    tx('Bedingungen', 'Conditions') +
    '</span><b>' +
    (env.rain ? tx('Regen', 'rain') : env.wet ? tx('nass', 'wet') : tx('trocken', 'dry')) +
    (env.dark ? tx(', dunkel', ', dark') : '') +
    '</b></div><div><span>' +
    tx('Fahrart', 'Mode') +
    '</span><b>' +
    tx(modeName[0], modeName[1]) +
    '</b></div></div>';
  h +=
    '<div class="h">' +
    tx('Fahrkompetenzbereiche', 'Competence areas') +
    '</div><table><tr><th>' +
    tx('Bereich', 'Area') +
    '</th><th class="n">' +
    minor +
    '</th><th class="n">' +
    serious +
    '</th><th>' +
    tx('Bewertung', 'Rating') +
    '</th></tr>';
  for (const c of ['VB', 'FP', 'GA', 'KO', 'FB']) {
    const l = bad.filter((f) => f.cat === c && f.sev === 1).length;
    const sv = bad.filter((f) => f.cat === c && f.sev >= 2).length;
    const gr = sv ? 1 : l > 2 ? 1 : l ? 2 : 3;
    h +=
      '<tr><td>' +
      tx(catN[c][0], catN[c][1]) +
      '</td><td class="n">' +
      (l || '–') +
      '</td><td class="n">' +
      (sv || '–') +
      '</td><td><span class="meter g' +
      gr +
      '"><i></i><i></i><i></i></span> &nbsp;' +
      tx(['', 'üben', 'ordentlich', 'gut'][gr], ['', 'needs work', 'fair', 'good'][gr]) +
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
    [
      'Verkehrszeichen vor Anweisung des Prüfers',
      "Signs before the examiner's directions",
      /^(closed|trapstop|trapbrake)$/,
      EX.seen.signTrap,
    ],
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
    '<div class="h">' +
    tx('Fahraufgaben', 'Driving tasks') +
    '</div><table><tr><th>' +
    tx('Aufgabe', 'Task') +
    '</th><th class="n">' +
    minor +
    '</th><th class="n">' +
    serious +
    '</th></tr>';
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
      tx(de, en) +
      (cls === 'na' ? tx(' (nicht vorgekommen)', ' (not met)') : '') +
      '</td><td class="n">' +
      (l || '') +
      '</td><td class="n">' +
      (sv || '') +
      '</td></tr>';
  }
  h += '</table>';
  h += '<div class="h">' + tx('Fehlerprotokoll', 'Fault log') + '</div>';
  if (!EX.faults.length)
    h += '<p style="color:var(--paper-ink)">' + tx('Keine Fehler notiert.', 'No faults noted.') + '</p>';
  else {
    h += '<table>';
    for (const f of EX.faults) {
      const t = Math.floor(f.t / 60) + ':' + String(Math.floor(f.t % 60)).padStart(2, '0');
      const lab = tx(['gut', 'leicht', 'schwer', 'Abbruch'][f.sev], ['good', 'minor', 'serious', 'test ended'][f.sev]);
      const tip = f.sev > 0 ? tipFor(f.code) : null;
      h +=
        '<tr><td class="n" style="width:46px;font-size:13px">' +
        t +
        '</td><td style="width:70px"><span class="pill s' +
        f.sev +
        '">' +
        lab +
        '</span></td><td>' +
        esc(tx(f.de, f.en)) +
        (tip
          ? '<details><summary>' +
            tx('So geht es richtig', 'How to do it right') +
            '</summary><p>' +
            esc(tx(tip[0], tip[1])) +
            '</p></details>'
          : '') +
        '</td></tr>';
    }
    h += '</table>';
  }
  h +=
    '<div class="h">' +
    tx('Ergebnis', 'Result') +
    '</div><p style="color:var(--paper-ink);margin:2px 0"><b>' +
    tx(vt[0], vt[1]) +
    '</b> — ' +
    tx(
      s.light +
        ' leichte, ' +
        s.severe +
        ' schwere Fehler' +
        (s.fatal ? ', ' + s.fatal + ' mit sofortiger Beendigung' : '') +
        ', ' +
        s.good +
        '× gut gemacht.',
      s.light +
        ' minor, ' +
        s.severe +
        ' serious ' +
        (s.light + s.severe === 1 ? 'fault' : 'faults') +
        (s.fatal ? ', ' + s.fatal + ' that would end the test' : '') +
        ', ' +
        s.good +
        '× well done.',
    ) +
    '</p>';
  h +=
    '<p style="color:var(--paper-dim);font-size:12px;max-width:none">' +
    tx(
      'Maßstab: Ein schwerer Fehler (Gefährdung, Rotlicht, Stoppschild, Vorfahrt) führt zum Nichtbestehen; leichte Fehler nur, wenn sie sich häufen. In der echten Prüfung entscheidet der Prüfer nach dem Gesamteindruck.',
      'Standard: one serious fault (danger, red light, stop sign, right of way) fails the test; minor faults only when they pile up. In the real test the examiner judges the overall drive.',
    ) +
    '</p>';
  h +=
    '<div class="sign"><span>' +
    tx('Prüfer (Simulation)', 'Examiner (simulation)') +
    '</span><span>' +
    tx('Bewerber', 'Candidate') +
    '</span></div></div>';
  const cats = Object.keys(s.cats).sort((a, b) => s.cats[b] - s.cats[a]);
  if (cats.length)
    h +=
      '<h2>' +
      tx('Wo du üben solltest', 'Where to practise') +
      '</h2><p>' +
      cats
        .map((c) => esc(tx(catN[c][0], catN[c][1])) + ': <b style="color:var(--ink)">' + s.cats[c] + '</b>')
        .join(' &nbsp;·&nbsp; ') +
      '</p>';
  $('repBody').innerHTML = h;
  htOfferShow(first);
  $('report').hidden = false;
  seedReportNote();
}
