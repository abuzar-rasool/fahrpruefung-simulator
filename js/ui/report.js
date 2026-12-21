import { escHtml } from '../core/util.js';
import { SIM } from '../core/state.js';
import {
  loadProgress,
  progressSummary,
  recordExamOutcome,
  recordLessonAttempt,
  recommendNext,
  saveProgress,
} from '../core/learning.js';
import { EX, exSummary } from '../sim/examiner.js';
import { tipFor } from './tips.js';
import { speakStop } from '../audio/sound.js';
import { $, tx } from './dom.js';
import { routeMeta, seedReportNote, townChoice } from './seedui.js';
import { cityPickOf } from './places.js';
import { busEmit } from '../core/events.js';
import { coachDriveEnd } from './coach.js';
import { lessonClear } from './lesson-run.js';
import { modeOf } from './modes.js';
import { obOpen } from './onboard.js';

let nextAction = { kind: 'mode', mode: 'exam' };
let recordedRunId = -1;

export function reportNextAction() {
  return nextAction;
}

function faultCountLine(light, severe, timeStr, place) {
  const deLight = light === 1 ? '1 leichter Fehler' : light + ' leichte Fehler';
  const deSevere = severe === 1 ? '1 schwerer Fehler' : severe + ' schwere Fehler';
  const enFaults = light + ' minor, ' + severe + ' serious ' + (light + severe === 1 ? 'fault' : 'faults');
  return tx(deLight + ', ' + deSevere + ', ' + timeStr + ', ' + place[0], enFaults + ', ' + timeStr + ', ' + place[1]);
}

export function showReport({ endedEarly = false, lessonCompleted = false } = {}) {
  const activeLesson = SIM.lesson;
  coachDriveEnd(lessonCompleted || (!endedEarly && EX.dist >= 40));
  lessonClear();
  speakStop();
  SIM.state = 'report';
  EX.phase = 'done';
  for (const id of ['drive', 'crash', 'pause', 'tip', 'faceWait']) $(id).hidden = true;
  const s = exSummary();
  const incomplete = !lessonCompleted && endedEarly && SIM.mode === 'exam' && !s.fatal;
  const bad = EX.faults.filter((f) => f.sev > 0 && !(activeLesson && activeLesson.unfail && f.sev < 3));
  const topFaults = bad
    .slice()
    .sort((a, b) => b.sev - a.sev || a.t - b.t)
    .slice(0, 1);
  const topFault = topFaults[0] || null;
  let prog = loadProgress();
  const runId = SIM.runId || 0;
  if (runId !== recordedRunId) {
    recordedRunId = runId;
    if (activeLesson) {
      prog = recordLessonAttempt(prog, activeLesson.id, {
        completed: lessonCompleted,
        serious: s.severe + s.fatal,
        minor: s.light,
        faultCode: topFault ? topFault.code : null,
      });
      saveProgress(prog);
    } else if (SIM.mode === 'exam' && !incomplete) {
      prog = recordExamOutcome(prog, {
        completed: true,
        verdict: s.verdict,
        topFaultCode: topFault ? topFault.code : null,
        topFaultSev: topFault ? topFault.sev : 0,
      });
      saveProgress(prog);
    }
  }
  busEmit('reportViewed', {
    mode: SIM.mode,
    verdict: incomplete ? 'incomplete' : s.verdict,
    minor_faults: s.light,
    serious_faults: s.severe,
    ended_early: !!s.fatal || incomplete,
  });
  const mm = Math.floor(s.time / 60);
  const ss = Math.round(s.time % 60);
  const timeStr = mm + ':' + String(ss).padStart(2, '0') + ' min';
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
  const good = new Set(EX.faults.filter((f) => f.sev === 0).map((f) => f.code));
  const env = SIM.env || {};
  const dt = new Date();
  const date =
    String(dt.getDate()).padStart(2, '0') + '.' + String(dt.getMonth() + 1).padStart(2, '0') + '.' + dt.getFullYear();
  const modeName = activeLesson ? [activeLesson.de, activeLesson.en] : modeOf(SIM.mode).name;
  const practiceDrive = Boolean(activeLesson) || SIM.mode === 'train' || SIM.mode === 'free';
  const meta = routeMeta();
  const minor = tx('leicht', 'minor');
  const serious = tx('schwer', 'serious');
  const lessonClean = Boolean(activeLesson && lessonCompleted && (s.severe + s.fatal === 0 || activeLesson.unfail));
  const headClass = incomplete ? 'border' : practiceDrive ? (lessonClean ? 'pass' : 'border') : s.verdict;
  const headLabel = incomplete
    ? ['Fahrt vorzeitig beendet', 'Drive ended early']
    : activeLesson
      ? lessonClean
        ? [activeLesson.shortDe + ' geschafft', activeLesson.shortEn + ' complete']
        : lessonCompleted
          ? ['Fast geschafft', 'Almost there']
          : ['Übung unterbrochen', 'Exercise paused']
      : practiceDrive
        ? ['Übung beendet', 'Practice complete']
        : vt;

  const pSum = progressSummary(prog);
  const chosenCity = cityPickOf(townChoice());
  const hasExamRoute = !chosenCity || chosenCity.profile === 'exam';
  const rec = recommendNext(prog, { hasExamRoute });
  const retryLesson = activeLesson && !lessonClean;
  nextAction = retryLesson
    ? { kind: 'lesson', lessonId: activeLesson.id, mode: 'free' }
    : rec.kind === 'lesson'
      ? { kind: 'lesson', lessonId: rec.lessonId, mode: 'free' }
      : { kind: 'mode', mode: 'exam' };

  let sum =
    '<div class="repTop"><span class="verdict ' +
    headClass +
    '">' +
    tx(headLabel[0], headLabel[1]) +
    '</span><p class="repLine">' +
    (activeLesson && activeLesson.unfail
      ? esc(tx(timeStr + ', ' + meta.place[0], timeStr + ', ' + meta.place[1]))
      : faultCountLine(s.light, s.severe, timeStr, [esc(meta.place[0]), esc(meta.place[1])])) +
    '</p>' +
    '<div class="repProg"><span>' +
    tx(
      pSum.done + ' von ' + pSum.total + ' Grundlagen geschafft',
      pSum.done + ' of ' + pSum.total + ' foundations completed',
    ) +
    '</span><div class="repProgBar"><i style="width:' +
    Math.round((pSum.done / Math.max(1, pSum.total)) * 100) +
    '%"></i></div></div>';
  if (activeLesson && lessonClean) {
    sum += '<p class="repClean">' + esc(tx(activeLesson.doneDe, activeLesson.doneEn)) + '</p>';
  }
  if (topFault) {
    const tip = tipFor(topFault.code);
    const lab = tx(
      ['gut', 'leicht', 'schwer', 'Abbruch'][topFault.sev],
      ['good', 'minor', 'serious', 'test ended'][topFault.sev],
    );
    sum +=
      '<div class="repTake"><div class="repItem"><span class="pill s' +
      topFault.sev +
      '">' +
      lab +
      '</span><div><b>' +
      esc(tx(topFault.de, topFault.en)) +
      '</b>' +
      (tip ? '<p class="repTipTxt">' + esc(tx(tip[0], tip[1])) + '</p>' : '') +
      '</div></div></div>';
  } else if (!activeLesson && !incomplete) {
    sum +=
      '<p class="repClean">' + tx('Keine Fehler notiert – starke Fahrt!', 'No faults noted – great drive!') + '</p>';
  }
  if (activeLesson && activeLesson.id === 'pull-out' && lessonClean && !SIM.opt.cam && !prog.camUpsellDismissed) {
    sum +=
      '<div class="repCamTip"><span>' +
      tx(
        'Tipp: Mit deiner Webcam kannst du echte Kopf- & Schulterblicke üben.',
        'Tip: Use your webcam for real head & shoulder checks.',
      ) +
      '</span><button class="btn ghost" id="bRepCam" type="button">' +
      tx('Kamera testen', 'Try camera') +
      '</button></div>';
  }
  sum += '</div>';
  if ($('repSummary')) $('repSummary').innerHTML = sum;
  if ($('bRepCam'))
    $('bRepCam').onclick = () => {
      $('report').hidden = true;
      obOpen(null, 'cam');
    };
  if ($('bAgain')) {
    const cta = retryLesson
      ? ['Noch einmal üben · ' + activeLesson.minutes + ' Min', 'Try again · ' + activeLesson.minutes + ' min']
      : rec.kind === 'lesson'
        ? [rec.title[0] + ' · ' + rec.minutes + ' Min', rec.title[1] + ' · ' + rec.minutes + ' min']
        : rec.title;
    $('bAgain').textContent = tx(cta[0], cta[1]);
  }
  if ($('bRepAlt')) {
    const showPrep = Boolean(activeLesson && activeLesson.onboarding && lessonClean);
    const showNewExam = !showPrep && SIM.mode === 'exam' && nextAction.kind !== 'mode';
    $('bRepAlt').hidden = !showPrep && !showNewExam;
    $('bRepAlt').dataset.action = showPrep ? 'prep' : 'exam';
    if (showPrep)
      $('bRepAlt').innerHTML =
        '<span class="de">Alle Übungen &amp; Karte</span><span class="en">All exercises &amp; map</span>';
    else if (showNewExam)
      $('bRepAlt').innerHTML = '<span class="de">Neue Prüfungsstrecke</span><span class="en">New test route</span>';
  }
  if ($('bSameRoute')) $('bSameRoute').hidden = SIM.mode !== 'exam' || incomplete;

  let h =
    '<details class="repSheet"' +
    (SIM.mode === 'exam' ? ' open' : '') +
    '><summary>' +
    (practiceDrive
      ? tx('Übungsdetails ansehen', 'View exercise details')
      : tx('Vollständiges Prüfprotokoll ansehen', 'View full test record')) +
    '</summary><div class="sheet"><div class="stamp ' +
    headClass +
    '">' +
    tx(headLabel[0], headLabel[1]) +
    '</div>';
  h += practiceDrive
    ? tx(
        '<h3>Lern- und Übungsprotokoll, Klasse B</h3><div class="sub">Übungsauswertung nach dem Fahraufgabenkatalog – kein amtliches Dokument</div>',
        '<h3>Practice and learning record, category B</h3><div class="sub">Practice record based on the official test catalogue – not an official document</div>',
      )
    : tx(
        '<h3>Prüfprotokoll, Praktische Fahrerlaubnisprüfung Klasse B</h3><div class="sub">Übungsauswertung nach dem Fahraufgabenkatalog – kein amtliches Dokument</div>',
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
    timeStr +
    '</b></div><div><span>' +
    tx('Strecke', 'Distance') +
    '</span><b>' +
    (s.dist / 1000).toFixed(1) +
    ' km</b></div><div><span>' +
    tx('Ort', 'Place') +
    '</span><b>' +
    esc(tx(meta.place[0], meta.place[1])) +
    '</b></div><div><span>' +
    tx('Strecke Nr.', 'Route no.') +
    '</span><b>' +
    meta.seed +
    '</b></div><div><span>' +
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
      /^(ind|indside|indearly|posL|posR|mir|sh|row|rowH|prioyield|pedturn|rvlfast|yieldfast|stop|stopline|indwrong|red|yellow)$/,
      good.has('turnok') || s.dist > 300,
    ],
    ['Kreisverkehr', 'Roundabout', /^rb/, good.has('rbok')],
    [
      'Stau hinter Kreuzung oder Ampel',
      'Queue beyond a junction or lights',
      /^jam/,
      EX.seen.sit_jam || good.has('jamok'),
    ],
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
  let unseen = 0;
  for (const [de, en, re, seen] of tasks) {
    const fs = bad.filter((f) => re.test(f.code));
    if (!fs.length && !seen) {
      unseen++;
      continue;
    }
    const l = fs.filter((f) => f.sev === 1).length;
    const sv = fs.length - l;
    const cls = fs.length ? 'bad' : 'ok';
    h +=
      '<tr class="' +
      cls +
      '"><td><span class="box">' +
      (fs.length ? '✗' : '✓') +
      '</span>' +
      tx(de, en) +
      '</td><td class="n">' +
      (l || '') +
      '</td><td class="n">' +
      (sv || '') +
      '</td></tr>';
  }
  if (unseen)
    h +=
      '<tr class="na"><td colspan="3">' +
      tx(
        unseen + (unseen === 1 ? ' Aufgabe kam nicht vor' : ' Aufgaben kamen nicht vor'),
        unseen + (unseen === 1 ? ' task did not come up' : ' tasks did not come up'),
      ) +
      '</td></tr>';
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
    tx(headLabel[0], headLabel[1]) +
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
    '</span></div></div></details>';
  $('repBody').innerHTML = h;
  $('report').hidden = false;
  seedReportNote();
}
