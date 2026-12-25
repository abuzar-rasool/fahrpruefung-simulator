import { hyp } from '../core/util.js';
import {
  EX,
  LOOK_WIN,
  exFault,
  inNarrow,
  mirrorOk,
  prioWaitReason,
  shJudge,
  shSerious,
  shText,
  signalShown,
  vulnerableNear,
} from './examiner.js';
import { RUN } from './situation-plan.js';
import { TR } from './traffic.js';
import { tramBoarding, tramNear } from './tram-rules.js';

const SIGNAL = { held: 1, counts: 4, beforeStop: 3 };
const STILL = { below: 0.05, over: 0.3, signalled: 2, close: 4 };
const KERB = { close: 0.3, signalled: 0.9, facing: 0.9 };
const KEEP_CLEAR = { junction: 30, turn: 70, queue: 15, behind: 5, ahead: 30, narrow: 40, bus: 40, tram: 25 };
const GONE = { aside: 0.3, metres: 8, speed: 3, afterBrake: 3, mouth: 1.5, least: 1 };
const JUMP = 1;

const FROM_KERB = ['beim Anfahren vom Fahrbahnrand (§ 10 StVO)', 'when pulling out from the kerb'];
const AFTER_BRAKE = ['beim Anfahren nach der Gefahrbremsung', 'when setting off after the emergency stop'];

export const pullOutSide = () => (EX.started ? (EX.pullOut?.side ?? 0) : -1);

export const movesOffKerb = () => ['kerb', 'bay'].includes(EX.pullOut?.from) && EX.P.v > STILL.over;

export function willPullOut(from, side = -1) {
  const { x, z, h, e, lat } = EX.P;
  EX.pullOut = { from, side, x, z, h, e, lat };
}

function forget() {
  EX.pullOut = null;
  EX.stand = null;
}

function judge({ from, side }) {
  const [de, en] = from === 'brake' ? AFTER_BRAKE : FROM_KERB;
  const [sideDe, sideEn] = side < 0 ? ['links', 'left'] : ['rechts', 'right'];
  const shown = signalShown(side, SIGNAL.counts);
  const last = EX.indLast[side < 0 ? 0 : 1];
  const signalled =
    (EX.P.ind === side && EX.t - EX.indSince >= SIGNAL.held) ||
    (EX.prevSide === side && shown && last - EX.prevSince >= SIGNAL.held);
  if (!signalled && shown)
    exFault(
      'pullInd',
      1,
      'KO',
      'Zu späte Fahrtrichtungsanzeige ' + de + ': erst ' + sideDe + ' blinken, dann losfahren',
      'Indicated too late ' + en + ': indicate ' + sideEn + ' first, then go',
      3,
    );
  else if (!signalled)
    exFault('pullInd', 1, 'KO', 'Unterlassene Fahrtrichtungsanzeige ' + de, 'No ' + sideEn + ' indicator ' + en, 3);
  const setOff = Math.min(EX.t, EX.stillT);
  const look = shJudge(side, setOff, EX.t + LOOK_WIN.shAfter);
  if (look) {
    const [whyDe, whyEn] = shText(look);
    exFault(
      'pullSh',
      shSerious(look) && vulnerableNear() ? 2 : 1,
      'VB',
      'Fehlende Verkehrsbeobachtung ' + de + ': Schulterblick nach ' + sideDe + whyDe,
      'No shoulder check to the ' + sideEn + ' ' + en + whyEn,
      3,
    );
  }
  if (!mirrorOk(side, setOff))
    exFault('pullMir', 1, 'VB', 'Unzureichende Verkehrsbeobachtung ' + de + ': Spiegel', 'No mirror check ' + en, 3);
}

function startOfDrive() {
  if (EX.wasBay && !EX.inBay) {
    EX.started = true;
    EX.pullOutT = EX.offKerbT = EX.t;
    judge({ from: 'start', side: -1 });
  } else if (EX.dist > 25) EX.started = true;
}

const besideBus = (P) => TR.bus?.e === P.e && hyp(TR.bus.x - P.x, TR.bus.z - P.z) < KEEP_CLEAR.bus;
const metresTo = (mark, { es, dir }) => (dir ? es - mark : mark - es);
function markAhead(P) {
  return [P.e.rail, P.e.zebra].some((mark) => {
    if (mark == null) return false;
    const ahead = metresTo(mark, P);
    return ahead > -KEEP_CLEAR.behind && ahead < KEEP_CLEAR.ahead;
  });
}
function narrowAhead(P) {
  const { narrow } = P.e;
  if (!narrow) return false;
  const ahead = metresTo(P.dir ? narrow.s1 : narrow.s0, P);
  return inNarrow(P.e, P.es) || (ahead > 0 && ahead < KEEP_CLEAR.narrow);
}
const hazardNow = () => [EX.ballEv, EX.doorEv, EX.pullEv].some((hazard) => hazard && !hazard.done);
function noPlaceToPark(P) {
  const junction = P.apNode && P.apNode.type !== 'pass' && P.apDist < KEEP_CLEAR.junction;
  if (junction || EX.task || RUN.now || P.stalled || TR.siren || EX.sir || hazardNow()) return true;
  if (P.e.lot || P.e.kind === 'ramp' || (P.e.oneway ? P.fwd : Math.abs(P.fwd)) < KERB.facing) return true;
  if ((EX.lead && EX.leadGap < KEEP_CLEAR.queue) || markAhead(P) || narrowAhead(P) || besideBus(P)) return true;
  return !!tramBoarding(P) || tramNear(P.x, P.z, KEEP_CLEAR.tram);
}

function watchStand(P) {
  if (P.v > STILL.over || P.jx || !P.e) EX.stand = null;
  else if (P.v < STILL.below) EX.stand ??= { t: EX.t, waits: false, busy: false };
  const stand = EX.stand;
  if (!stand || EX.pullOut) return;
  stand.waits ||= noPlaceToPark(P);
  stand.busy ||= !P.apNode || !!prioWaitReason(P.apNode);
}

function signalledTo(side) {
  const k = side < 0 ? 0 : 1;
  const step = EX.plan[0];
  const forTurn = step?.said && step.node === EX.P.apNode?.id && EX.P.apDist < KEEP_CLEAR.turn;
  return !forTurn && EX.indOnAt[k] > (EX.leftAt ?? -1) && EX.indLast[k] > EX.stand.t - SIGNAL.beforeStop;
}

function stoppedAtKerb(P) {
  const { stand } = EX;
  if (!stand || EX.task) return;
  const stood = EX.t - stand.t;
  if (EX.inBay && !P.e.bay.boxes && stood > STILL.signalled) {
    willPullOut('bay', P.dir ? P.e.bay.side : -P.e.bay.side);
    return;
  }
  if (EX.inBay || stand.waits) return;
  for (const kerb of P.e.oneway ? [1, -1] : [1]) {
    const gap = P.e.hw - kerb * P.lat - P.wid / 2;
    const signalled = gap < KERB.signalled && stood > STILL.signalled && signalledTo(kerb);
    if (signalled || (gap < KERB.close && stood > STILL.close && !stand.busy)) {
      willPullOut('kerb', -kerb);
      return;
    }
  }
}

function reversedToKerb(P) {
  const T = EX.task;
  if (T?.type !== 'turn' || T.setOff || T.revIn !== T.I.S || P.jx) return;
  if (P.v < STILL.below && P.e === T.I.S && P.dir === T.I.iS) willPullOut('reverse');
}

function standsOn(S, P) {
  const nearest = S.side < 0 ? Math.max : Math.min;
  Object.assign(S, { x: P.x, z: P.z, h: P.h, lat: nearest(S.lat, P.lat) });
}

const metresFrom = (S, P) => (P.x - S.x) * Math.cos(S.h) + (P.z - S.z) * Math.sin(S.h);

function gone(S, P) {
  const ahead = metresFrom(S, P);
  if (S.from === 'bay') return !EX.inBay;
  if (S.from === 'brake') return !!P.jx || ahead > GONE.afterBrake;
  if (S.from === 'reverse') return !!P.jx || (ahead > GONE.least && P.apDist < GONE.mouth);
  return S.side * (P.lat - S.lat) > GONE.aside || (ahead > GONE.metres && P.v > GONE.speed);
}

function noLonger(S, P) {
  if (S.from === 'reverse') return P.sv < -STILL.below || EX.task?.type !== 'turn';
  return S.from !== 'brake' && (!!P.jx || P.e !== S.e);
}

function jumped(P) {
  const was = EX.wasAt;
  EX.wasAt = { x: P.x, z: P.z };
  return !!was && hyp(P.x - was.x, P.z - was.z) > P.v * EX.dtNow + JUMP;
}

export function pullOutStep() {
  const { P } = EX;
  if (!EX.started) startOfDrive();
  if (jumped(P) || !EX.started || EX.quiet || EX.ab.zone != null) {
    forget();
    return;
  }
  watchStand(P);
  const S = EX.pullOut;
  if (!S) {
    stoppedAtKerb(P);
    reversedToKerb(P);
  } else if (noLonger(S, P)) EX.pullOut = null;
  else if (P.v < STILL.below) standsOn(S, P);
  else if (gone(S, P)) {
    EX.pullOut = null;
    if (S.from === 'reverse') EX.task.setOff = true;
    else if (S.from !== 'brake') EX.offKerbT = EX.t;
    judge(S);
  }
}
