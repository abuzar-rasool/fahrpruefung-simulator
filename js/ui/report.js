import { escHtml } from '../core/util.js';
import { SIM } from '../core/state.js';
import { MAP } from '../core/map.js';
import {
  isOnboardingDone,
  loadProgress,
  nextAfterDrive,
  recordDrive,
  recordExamOutcome,
  recordLessonAttempt,
  saveProgress,
} from '../core/learning.js';
import { LESSON_BY_ID } from '../data/lessons.js';
import { INPUT } from '../input/controls.js';
import { EX, exSummary } from '../sim/examiner.js';
import { endAccident } from '../sim/accident.js';
import { canKeepDriving } from '../sim/drive.js';
import { SCENE } from '../sim/junction-scene.js';
import { RUN } from '../sim/situation-plan.js';
import { placeText, whereabouts } from '../core/whereabouts.js';
import { junctionLooks } from '../sim/junction-look.js';
import { capsHtml, inputKind } from './keycaps.js';
import { lookTip } from './look-tip.js';
import { tipFor } from './tips.js';
import { speakStop } from '../audio/sound.js';
import { openDialog } from './dialog.js';
import { $, tx } from './dom.js';
import { placeHasExam, routeMeta } from './seedui.js';
import { noteResult, openRound, recordRound, roundState } from './again.js';
import { bindReceipt, receiptHtml } from './receipt.js';
import { busEmit } from '../core/events.js';
import { coachDriveEnd } from './coach.js';
import { faultTitle } from './faulttitles.js';
import { EXAM_NOTE, PRACTICE_NOTE, roamNote } from './home.js';
import { LESSON_RUN, lessonClear } from './lesson-run.js';
import { judgePlace } from '../sim/topic-run.js';
import { roundResult } from '../core/topic-round.js';
import { KEPT_NAME, MODES, ROAM_NAME, driveName } from './modes.js';
import { slowCause } from './slow-cause.js';
import { pictureReport } from '../render/view.js';
import {
  JUDGE_RULE,
  JUDGE_TITLE,
  NB,
  SEVERITY_WORD,
  SHORT_DRIVE_M,
  areaResults,
  clockText,
  countText,
  driveVerdict,
  placeOutcome,
  rankFaults,
  topicVerdict,
} from './verdict.js';

const KEY_GUARD_MS = 600;
const MORE_FAULTS = 2;
const MOST_PER_PART = 5;
const guard = { until: 0, held: new Set(), bound: false };
let recordedRunId = -1;

const LABELS = {
  retry: ['Nochmal üben', 'Practise again'],
  choose: ['Andere Übung wählen', 'Choose another exercise'],
  same: ['Gleiche Strecke nochmal', 'Same route again'],
  continue: ['Nochmal fahren', 'Drive again'],
  result: ['Zurück zur Auswertung', 'Back to the result'],
  driveOn: ['Weiterfahren', 'Keep driving'],
  roam: ROAM_NAME,
  hints: MODES.train.name,
};

function againLabel(at, kind) {
  const round = roundState();
  if (kind !== 'again') {
    const [de, en] = round.of === 1 ? ['Stelle', 'place'] : ['Stellen', 'places'];
    return [`Fehler nochmal fahren · ${round.of}${NB}${de}`, `Drive the mistakes again · ${round.of}${NB}${en}`];
  }
  return at === round.at ? ['Nochmal versuchen', 'Try again'] : ['Nächste Stelle', 'Next place'];
}

function actionLabel(id, kind, main) {
  if (id === 'exam')
    return kind === 'exam' ? ['Neue Probeprüfung', 'New mock test'] : ['Probeprüfung starten', 'Start mock test'];
  if (LABELS[id]) return LABELS[id];
  if (id.startsWith('topic:')) return ['Nochmal mit anderen Stellen', 'Again with other places'];
  if (id.startsWith('again:')) return againLabel(Number(id.slice('again:'.length)), kind);
  const l = LESSON_BY_ID[id.slice('lesson:'.length)];
  const time = main ? [' · ' + l.minutes + NB + 'Min', ' · ' + l.minutes + NB + 'min'] : ['', ''];
  return [l.de + ' üben' + time[0], 'Practise: ' + l.en + time[1]];
}

function guardKeys() {
  guard.until = performance.now() + KEY_GUARD_MS;
  guard.held = new Set(INPUT.held);
  INPUT.held.clear();
  if (guard.bound) return;
  guard.bound = true;
  window.addEventListener(
    'keydown',
    (ev) => {
      if (SIM.state !== 'report') return;
      if (performance.now() >= guard.until && !guard.held.has(ev.code)) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener('keyup', (ev) => guard.held.delete(ev.code), true);
}

const streetOf = (f) => {
  const place = placeText(whereabouts(MAP.edges?.[f.road], f.along));
  return tx(place[0], place[1]);
};

function tipHtml(code) {
  const tip = tipFor(code);
  return tip ? '<p>' + escHtml(tx(tip[0], tip[1])) + '</p>' : '';
}

function moreHtml(groups) {
  let h = '<ul class="repMore">';
  for (const g of groups) {
    const t = faultTitle(g.fault);
    const word = SEVERITY_WORD[Math.min(3, g.sev)];
    h +=
      '<li><span>' +
      escHtml(tx(t.de, t.en)) +
      (g.count > 1 ? ' · ' + g.count + tx('-mal', ' times') : '') +
      '</span><span class="sev s' +
      Math.min(3, g.sev) +
      '">' +
      tx(word[0], word[1]) +
      '</span></li>';
  }
  return h + '</ul>';
}

function partHtml(id, title, { summary, faults }) {
  const count = countText(summary.severe + summary.fatal, summary.light);
  const facts = [clockText(summary.time) + NB + tx('Min', 'min'), kmText(summary.dist), tx(count[0], count[1])];
  return (
    '<section class="repTop" id="' +
    id +
    '"><h2>' +
    tx(title[0], title[1]) +
    '</h2><p class="repWhen">' +
    facts.join(' · ') +
    '</p>' +
    (faults.length ? moreHtml(rankFaults(faults).slice(0, MOST_PER_PART)) : '') +
    '</section>'
  );
}

const DRIVE_ON_NOTE = [
  'Du kannst den Rest der Strecke als Übung fahren. Das Ergebnis bleibt.',
  'You can drive the rest of the route as practice. The result stays.',
];

function topHtml(ranked, named) {
  if (!ranked.length) return '';
  const [top, ...rest] = ranked;
  const name = faultTitle(top.fault);
  const where = streetOf(top.fault);
  const h =
    '<section class="repTop">' +
    (named ? '<h2>' + tx('Das Wichtigste: ', 'Most important: ') + escHtml(tx(name.de, name.en)) + '</h2>' : '') +
    '<p class="repWhen">' +
    tx('Bei ', 'At ') +
    clockText(top.t) +
    NB +
    tx('Min', 'min') +
    (where ? ' · ' + escHtml(where) : '') +
    (top.count > 1 ? ' · ' + top.count + tx('-mal', ' times') : '') +
    '</p>' +
    tipHtml(top.fault.code) +
    '</section>';
  return rest.length ? h + moreHtml(rest.slice(0, MORE_FAULTS)) : h;
}

function lookHtml(tip) {
  if (!tip) return '';
  const kind = inputKind();
  const keys = tip.sides
    .map((side) => {
      const cap = capsHtml([side === 'left' ? 'shL' : 'shR'], kind);
      const name = side === 'left' ? tx('Blick nach links', 'Look left') : tx('Blick nach rechts', 'Look right');
      return cap && '<li>' + cap + name + '</li>';
    })
    .join('');
  return (
    '<section class="repTop" id="repLook"><h2>' +
    tx(tip.title[0], tip.title[1]) +
    '</h2><p>' +
    tx(tip.text[0], tip.text[1]) +
    '</p>' +
    (keys ? '<ul class="keyLegend">' + keys + '</ul>' : '') +
    '</section>'
  );
}

function roundHtml({ results }) {
  const { good, of } = roundResult(results);
  let h =
    '<section class="repTop" id="repRound"><h2>' +
    tx(`Deine Übung: ${good} von ${of} Stellen geschafft`, `Your session: ${good} of ${of} places done`) +
    '</h2><ol class="repRows">';
  for (const result of results) {
    const outcome = placeOutcome(result, result.place);
    h +=
      '<li><span>' +
      escHtml(tx(result.place.name[0], result.place.name[1])) +
      '</span><span>' +
      escHtml(tx(outcome[0], outcome[1])) +
      '</span></li>';
  }
  return h + '</ol></section>';
}

const fold = (id, title, count, body) =>
  '<details class="fold" id="' +
  id +
  '"><summary><span>' +
  title +
  '</span>' +
  (count == null ? '' : '<span class="repCount">' + count + '</span>') +
  '</summary><div class="repFoldIn">' +
  body +
  '</div></details>';

function logHtml(faults) {
  let h = '<h3>' + tx('Fehlerprotokoll', 'Fault log') + '</h3><ol class="repLog">';
  for (const f of faults) {
    const t = faultTitle(f);
    const sev = Math.min(3, f.sev);
    const word = SEVERITY_WORD[sev];
    const where = streetOf(f);
    h +=
      '<li><time>' +
      clockText(f.t) +
      '</time><div><b>' +
      escHtml(tx(t.de, t.en)) +
      '</b><p>' +
      escHtml(tx(f.de, f.en)) +
      '</p><small><span class="sev s' +
      sev +
      '">' +
      tx(word[0], word[1]) +
      '</span>' +
      (where ? ' · ' + escHtml(where) : '') +
      '</small></div></li>';
  }
  return h + '</ol>';
}

function goodHtml(praise) {
  const seen = new Map();
  for (const f of praise) seen.set(f.code, { f, n: (seen.get(f.code)?.n || 0) + 1 });
  let h = '<ul class="repRows">';
  for (const { f, n } of seen.values()) {
    const t = faultTitle(f);
    h += '<li><span>' + escHtml(tx(t.de, t.en)) + '</span><span>' + (n > 1 ? n + '×' : '') + '</span></li>';
  }
  return h + '</ul>';
}

function kmText(metres) {
  const km = (metres / 1000).toFixed(1);
  return tx(km.replace('.', ','), km) + NB + 'km';
}

function areaHtml(faults, s, incomplete) {
  const env = SIM.env || {};
  let h = '<ul class="repRows">';
  for (const a of areaResults(faults, { dist: s.dist, incomplete }))
    h += '<li><span>' + tx(a.name[0], a.name[1]) + '</span><span>' + tx(a.text[0], a.text[1]) + '</span></li>';
  const facts = [
    tx('Strecke Nr. ', 'Route no. ') + routeMeta().seed,
    kmText(s.dist),
    SIM.opt.trans === 'manual' ? tx('Schaltung', 'manual') : tx('Automatik', 'automatic'),
    env.rain ? tx('Regen', 'rain') : env.wet ? tx('nasse Straße', 'wet road') : tx('trockene Straße', 'dry road'),
  ];
  return h + '</ul><p class="repFacts">' + facts.join(' · ') + '</p>';
}

function slowHtml() {
  const cause = slowCause(pictureReport());
  if (!cause) return '';
  const { text, step } = cause;
  const body = '<p>' + tx(text[0], text[1]) + '</p><p>' + tx(step[0], step[1]) + '</p>';
  return fold('repSlow', tx('Das Bild lief langsam', 'The picture ran slowly'), null, body);
}

const logFold = (id, title, faults) =>
  faults.length ? fold(id, tx(title[0], title[1]), faults.length, logHtml(faults)) : '';

function detailsHtml({ faults, praise, summary: s, incomplete, parts }) {
  let h = parts
    ? logFold('repTestFaults', ['Fehler in der Probeprüfung', 'Faults in the mock test'], parts.test.faults) +
      logFold('repFaults', ['Fehler beim Weiterfahren', 'Faults when you kept driving'], parts.practice.faults)
    : logFold('repFaults', ['Alle Fehler', 'All faults'], faults);
  if (praise.length) h += fold('repGood', tx('Das war gut', 'What went well'), praise.length, goodHtml(praise));
  h += fold('repAreas', tx('Bewertung nach Bereichen', 'Result by area'), null, areaHtml(faults, s, incomplete));
  h += fold('repRule', tx(JUDGE_TITLE[0], JUDGE_TITLE[1]), null, '<p>' + tx(JUDGE_RULE[0], JUDGE_RULE[1]) + '</p>');
  return h + slowHtml();
}

function record({ lesson, lessonCompleted = false, incomplete, s, top, finished = null }) {
  let prog = loadProgress();
  const runId = SIM.runId || 0;
  if (runId === recordedRunId) return prog;
  recordedRunId = runId;
  if (lesson?.onboarding && lessonCompleted && !isOnboardingDone(prog)) busEmit('firstDrive', 'finished');
  if (finished) prog = recordRound(prog);
  else if (lesson && !lesson.again)
    prog = recordLessonAttempt(prog, lesson.id, {
      completed: lessonCompleted,
      serious: s.severe + s.fatal,
      minor: s.light,
      faultCode: top ? top.fault.code : null,
    });
  else if (SIM.mode === 'exam')
    prog = recordExamOutcome(prog, {
      completed: !incomplete,
      verdict: s.verdict,
      topFaultCode: top ? top.fault.code : null,
      topFaultSev: top ? top.sev : 0,
    });
  if (SIM.mode !== 'demo') prog = recordDrive(prog, s.dist, RUN.done);
  saveProgress(prog);
  return prog;
}

export function recordTest() {
  const s = exSummary();
  record({ lesson: null, incomplete: false, s, top: rankFaults(EX.faults)[0] || null });
}

function setAction(button, id, kind, lesson, main) {
  const label = actionLabel(id, kind, main);
  button.className = main ? 'btn go' : 'btn';
  button.dataset.act = id === 'retry' ? 'lesson:' + lesson.id : id;
  button.textContent = tx(label[0], label[1]);
}

const CHOICES = {
  roam: () => [ROAM_NAME, roamNote()],
  exam: () => [MODES.exam.name, EXAM_NOTE],
  choose: () => [MODES.free.name, PRACTICE_NOTE],
};

function setChoice(button, id) {
  const [name, note] = CHOICES[id]();
  button.className = 'choice';
  button.dataset.act = id;
  button.innerHTML =
    '<strong>' + escHtml(tx(name[0], name[1])) + '</strong><small>' + escHtml(tx(note[0], note[1])) + '</small>';
}

let lastResult = null;
const lessonKind = ({ again, junction }) => (again ? 'again' : junction ? 'junction' : 'lesson');

function paint(view) {
  const { kind, lesson, summary, incomplete, faults, ranked, result, next, name, place, finished, look, parts } = view;
  $('repSummary').innerHTML =
    '<p class="repCtx">' +
    [
      escHtml(tx(name[0], name[1])),
      clockText(summary.time) + NB + tx('Min', 'min'),
      escHtml(tx(place[0], place[1])),
    ].join(' · ') +
    '</p><h1 id="repH" tabindex="-1" data-state="' +
    result.state +
    '">' +
    tx(result.title[0], result.title[1]) +
    '</h1><p class="repWhy">' +
    escHtml(tx(result.reason[0], result.reason[1])) +
    '</p>' +
    (next.main === 'driveOn' ? '<p id="repGoOn">' + tx(DRIVE_ON_NOTE[0], DRIVE_ON_NOTE[1]) + '</p>' : '') +
    (parts
      ? partHtml('repTest', MODES.exam.name, parts.test) +
        partHtml('repPractice', ['Danach als Übung', 'Then as practice'], parts.practice)
      : topHtml(ranked, !lesson?.topic)) +
    lookHtml(look) +
    (finished ? roundHtml(finished) : '');
  const introDone = !!lesson?.onboarding && next.main === 'roam';
  $('repNext').classList.toggle('choices', introDone);
  if (introDone) {
    setChoice($('bAgain'), next.main);
    setChoice($('bRepAlt'), next.second);
  } else {
    setAction($('bAgain'), next.main, kind, lesson, true);
    setAction($('bRepAlt'), next.second, kind, lesson, false);
  }
  $('repBody').hidden = !!lesson?.onboarding;
  const receipt = kind === 'exam' && !incomplete;
  $('repBody').innerHTML =
    (receipt ? fold('repBon', tx('Dein Kassenbon', 'Your receipt'), null, receiptHtml()) : '') + detailsHtml(view);
  if (receipt) bindReceipt($('repBon'), parts?.test.faults || faults, result.state);
}

export function showResultAgain() {
  if (!lastResult) return;
  paint({ ...lastResult, next: lastResult.later });
  $('report').scrollTop = 0;
  $('repH').focus();
}

export function showReport({ endedEarly = false, lessonCompleted = false } = {}) {
  const lesson = SIM.lesson;
  const early = endedEarly && EX.phase !== 'done';
  const judged = LESSON_RUN.place && judgePlace(LESSON_RUN.place);
  coachDriveEnd(lessonCompleted || (!early && EX.dist >= 40));
  lessonClear();
  endAccident();
  speakStop();
  SIM.state = 'report';
  EX.phase = 'done';
  for (const id of ['drive', 'crash', 'pause', 'tip', 'faceWait']) $(id).hidden = true;
  const own = exSummary();
  const { test } = EX;
  const s = test ? { ...test.summary, time: EX.t, dist: EX.dist } : own;
  const all = test ? [...test.faults, ...EX.faults] : EX.faults;
  const kind = lesson ? lessonKind(lesson) : SIM.mode === 'exam' || test ? 'exam' : 'free';
  const scene = lesson?.junction ? SCENE.now?.result || null : null;
  const incomplete = kind === 'exam' && !s.fatal && (early || (!all.length && s.dist < SHORT_DRIVE_M));
  const mistakes = (list) => list.filter((f) => f.sev > 0);
  const faults = mistakes(all);
  const praise = all.filter((f) => f.sev === 0);
  const ranked = rankFaults(faults);
  const top = ranked[0] || null;
  const placed = judged && { ...judged, fault: top?.fault || null };
  if (placed) noteResult(placed);
  const round = kind === 'again' ? roundState() : null;
  const finished = round?.topic && round.at === round.of - 1 ? round : null;
  const prog = record({ lesson, lessonCompleted: lessonCompleted || !!scene, incomplete, s: own, top, finished });
  busEmit('reportViewed', {
    mode: SIM.mode,
    verdict: test ? 'practice' : incomplete ? 'incomplete' : s.verdict,
    minor_faults: own.light,
    serious_faults: own.severe,
    ended_early: !!own.fatal || incomplete,
  });
  const result = placed
    ? topicVerdict(lesson, placed, endedEarly)
    : driveVerdict({
        kind,
        summary: s,
        lesson,
        completed: lessonCompleted,
        incomplete,
        fatal: faults.find((f) => f.sev === 3) || null,
        scene,
        repeated: Boolean(lesson?.again) && faults.some((f) => f.code === lesson.code),
      });
  const places = round ? 0 : openRound(ranked);
  const toDo = {
    kind,
    lessonId: lesson ? lesson.id : null,
    clean: result.state === 'done',
    verdict: s.verdict,
    incomplete,
    topFault: top ? top.fault.code : null,
    progress: prog,
    hasExamRoute: placeHasExam(),
    places,
    round,
  };
  const view = {
    kind,
    lesson,
    summary: s,
    incomplete,
    faults,
    praise,
    ranked,
    result,
    next: nextAfterDrive({ ...toDo, canGoOn: canKeepDriving() }),
    later: nextAfterDrive(toDo),
    parts: test && {
      test: { summary: test.summary, faults: mistakes(test.faults) },
      practice: { summary: own, faults: mistakes(EX.faults) },
    },
    name: test ? KEPT_NAME : driveName({ ...SIM, lesson }),
    place: placed ? lesson.place.name : routeMeta().place,
    finished,
    look: lookTip(junctionLooks()),
  };
  if (!round) lastResult = view;
  paint(view);
  guardKeys();
  openDialog($('report'), $('repH'));
  $('report').scrollTop = 0;
}
