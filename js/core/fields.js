const blank = (names) => Object.fromEntries(names.split(' ').map((name) => [name, undefined]));
export const withFields = (fields, values) => Object.assign({ ...fields }, values);

export const STREET_FIELDS = blank(
  [
    'id a b kind shape lw bike sw limit town cs oneway edgeLine noAI center zone street noLimit zone30 pairLink nl na',
    'nb poly len band hw tl bb vcap trimA trimB core lanes lane blane isl lowered drives msigns perDay levels short',
    'pk turns markings zebra zebraNear median slip bus dead realAt mid cut sign30 ring vb carSlots fstr private',
    'riders cond noThrough closure narrow res laneEnd bay inJx exit lot centre bikeStreet cf school temp rail walkBlocks dbl',
    'advisory solids gaps leftEdge barrier outside maybeOutside lit surface bumps counterLane',
  ].join(' '),
);

export const JUNCTION_FIELDS = blank(
  [
    'id x z arms type real prio stop armOf rad conns connMap bconnMap cr taper groups sigOff leftIn arrows paired',
    'pairIn sigCycle sigSwap signed guess bend kerbs kerbsLive rarr quiet gp rb crossings',
  ].join(' '),
);

export const CELL_STREET_FIELDS = {
  ...STREET_FIELDS,
  ...blank('throughput blind shared onward loop ends steps profile ringMember count reachA reachB walk delivery'),
};
export const CELL_JUNCTION_FIELDS = { ...JUNCTION_FIELDS, ...blank('fits rim') };

export const WAY_FIELDS = blank(
  [
    'id node in out ai ao inIdx outIdx poly turn vmax bike appr lead rmin sigTurn far turnsBack pturn back closed',
    'closure tight leaves laneNear touches sideBySide',
  ].join(' '),
);

export const VEHICLE_FIELDS = blank(
  [
    'id type len wid x z h v acc e idx conn poly s next ind brake aggr v0f vb waitT waiting stopped stopT commit',
    'tookPrio wentFirst inside sb color apNode apConn apDist jn dead lo loH lead leadGap stuckT roomT lockT besideT passing',
    'passUntil trail cycleLo isGhost T after ahead aheadFor aheadLead beyond yc lv carLane rider held waitedAt stillAt',
    'lastConn situation sitT path released runsRed siren sirenCap sty pull jam jamHold noGapT unsureT own way mine',
    'theirs late fresh locked apart yields brakesFor forced hardFrom passed cutOff waitsForLearner haz wreck over overT pairT pairIdle lineT',
    'aside rollUp looksPast givesRoom',
  ].join(' '),
);

export const PLAYER_FIELDS = blank(
  [
    'len wid isPlayer navEv x z h v sv wheel throttle gasOffT brakeIn brakeRelT autoHold holdGear cruise cruiseV gear',
    'hand ind yawRate steeringCurvature kerbLoad steerCoolT laneLocked waitT heldAt level jx leftJx lastEdge e loc',
    'apNode apConn conn jn horn indArm indTurn rpm gearNo shiftT shiftDuration driveForce acc thrEff steerT steerDir steerAhead',
    'lookYaw lookPitch lookT lookKey lookKeyT lookBack clutch clEng mg stalled stallN restartT abs brakeDec pitch',
    'roll heave ride tyres tireLoad lights wiper grind manual padLook apLook demo gearDenied movedAt lv apDist inTL dir lat ln es',
    'fwd s wantOut asked lookD lookAt lookAtMirror lookLog lookPrev lookTgt lookHold lookBackKey lookBackT lookEvT lookEvPrev',
    'lookEvLast lookHeld lookShown lookLasts lookSlow lookShort lookAgain steadyT steadyLeft haz wreck pairT pairIdle',
    'brakeReverses backKey backHold brakeHeld stoodT',
  ].join(' '),
);
