import type {
  BatterStats,
  BowlerStats,
  DeliveryType,
  DeliveryView,
  FallOfWicket,
  InningsSnapshot,
  OverSummary,
  PlayerRecord,
  PredictionBucket,
  PredictionOutcome,
  WicketType,
} from '../shared/types.ts';

export interface ScoringInput {
  deliveryType: DeliveryType;
  runs: number; // Runs off bat for normal/no_ball; extra runs for bye/leg_bye; additional runs beyond 1 for wide
  isWicket: boolean;
  wicketType?: WicketType | null;
  dismissedRole?: 'striker' | 'non_striker';
}

export interface InningsStateForCalc {
  runs: number;
  wickets: number;
  legalBalls: number;
  extrasTotal: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  oversLimit: number;
}

export interface DeliveryComputation {
  deliveryType: DeliveryType;
  isLegal: boolean;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  bowlerRunsConceded: number;
  widesDelta: number;
  noBallsDelta: number;
  byesDelta: number;
  legByesDelta: number;
  isWicket: boolean;
  wicketType: WicketType | null;
  isBowlerWicket: boolean;
  overNumber: number; // 1-indexed over where this ball belongs
  ballInOver: number; // 1..6 (legal slot, or next legal slot if illegal)
  displayBall: string; // e.g. '0.1', '0.6', '1.0'
  shouldSwapStrikeAfterBall: boolean;
  isOverCompleted: boolean;
  newRuns: number;
  newWickets: number;
  newLegalBalls: number;
  isInningsComplete: boolean;
  badge: string;
}

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completed = Math.floor(safeBalls / 6);
  const rem = safeBalls % 6;
  return `${completed}.${rem}`;
}

export function formatRunRate(runs: number, legalBalls: number): string {
  if (legalBalls <= 0) return '0.00';
  return ((runs * 6) / legalBalls).toFixed(2);
}

export function formatBadge(
  deliveryType: DeliveryType,
  runsOffBat: number,
  extraRuns: number,
  isWicket: boolean
): string {
  if (isWicket) {
    if (deliveryType === 'wide') return 'W+Wd';
    if (deliveryType === 'no_ball') return 'W+NB';
    return 'W';
  }
  if (deliveryType === 'wide') return extraRuns > 1 ? `${extraRuns}Wd` : 'Wd';
  if (deliveryType === 'no_ball') return runsOffBat > 0 ? `${runsOffBat}+NB` : 'NB';
  if (deliveryType === 'bye') return `${extraRuns}B`;
  if (deliveryType === 'leg_bye') return `${extraRuns}LB`;
  if (runsOffBat === 0) return '0';
  return String(runsOffBat);
}

/**
 * Pure, deterministic cricket delivery calculation engine.
 * Enforces legal vs illegal rules, extras accounting, bowler wickets, strike rotation,
 * over completion, and innings completion.
 */
export function computeDelivery(
  state: InningsStateForCalc,
  input: ScoringInput
): DeliveryComputation {
  const runsInput = Math.max(0, Math.min(7, Math.floor(input.runs)));
  const deliveryType = input.deliveryType;

  let isLegal = true;
  let runsOffBat = 0;
  let extraRuns = 0;
  let bowlerRunsConceded = 0;
  let widesDelta = 0;
  let noBallsDelta = 0;
  let byesDelta = 0;
  let legByesDelta = 0;
  let swapForRuns = false;

  switch (deliveryType) {
    case 'normal': {
      isLegal = true;
      runsOffBat = runsInput;
      extraRuns = 0;
      bowlerRunsConceded = runsInput;
      swapForRuns = runsInput % 2 === 1;
      break;
    }
    case 'wide': {
      isLegal = false;
      runsOffBat = 0;
      extraRuns = 1 + runsInput;
      bowlerRunsConceded = extraRuns;
      widesDelta = extraRuns;
      swapForRuns = runsInput % 2 === 1;
      break;
    }
    case 'no_ball': {
      isLegal = false;
      runsOffBat = runsInput;
      extraRuns = 1;
      bowlerRunsConceded = 1 + runsInput;
      noBallsDelta = 1;
      swapForRuns = runsInput % 2 === 1;
      break;
    }
    case 'bye': {
      isLegal = true;
      runsOffBat = 0;
      extraRuns = Math.max(1, runsInput);
      bowlerRunsConceded = 0;
      byesDelta = extraRuns;
      swapForRuns = extraRuns % 2 === 1;
      break;
    }
    case 'leg_bye': {
      isLegal = true;
      runsOffBat = 0;
      extraRuns = Math.max(1, runsInput);
      bowlerRunsConceded = 0;
      legByesDelta = extraRuns;
      swapForRuns = extraRuns % 2 === 1;
      break;
    }
  }

  let isWicket = Boolean(input.isWicket);
  let wicketType: WicketType | null = isWicket ? (input.wicketType ?? 'caught') : null;

  // Enforce standard cricket dismissal constraints on illegal balls
  if (isWicket && deliveryType === 'no_ball' && wicketType !== 'run_out') {
    wicketType = 'run_out';
  }
  if (isWicket && deliveryType === 'wide' && wicketType !== 'stumped' && wicketType !== 'run_out') {
    wicketType = 'stumped';
  }

  const isBowlerWicket =
    isWicket && wicketType !== null && wicketType !== 'run_out';

  const totalRuns = runsOffBat + extraRuns;
  const overNumber = Math.floor(state.legalBalls / 6) + 1;
  const ballsAlreadyInOver = state.legalBalls % 6;
  const newLegalBalls = state.legalBalls + (isLegal ? 1 : 0);
  const ballInOver = isLegal ? ballsAlreadyInOver + 1 : Math.min(6, ballsAlreadyInOver + 1);
  const isOverCompleted = isLegal && newLegalBalls % 6 === 0;

  const displayBall = isLegal
    ? `${overNumber - 1}.${ballsAlreadyInOver + 1}`
    : `${overNumber - 1}.${ballsAlreadyInOver}`;

  const newRuns = state.runs + totalRuns;
  const newWickets = state.wickets + (isWicket ? 1 : 0);
  const isInningsComplete = newWickets >= 10 || newLegalBalls >= state.oversLimit * 6;

  // Strike rotation: odd runs swap strike; at the end of an over strike swaps again
  const shouldSwapStrikeAfterBall = isOverCompleted ? !swapForRuns : swapForRuns;

  return {
    deliveryType,
    isLegal,
    runsOffBat,
    extraRuns,
    totalRuns,
    bowlerRunsConceded,
    widesDelta,
    noBallsDelta,
    byesDelta,
    legByesDelta,
    isWicket,
    wicketType,
    isBowlerWicket,
    overNumber,
    ballInOver,
    displayBall,
    shouldSwapStrikeAfterBall,
    isOverCompleted,
    newRuns,
    newWickets,
    newLegalBalls,
    isInningsComplete,
    badge: formatBadge(deliveryType, runsOffBat, extraRuns, isWicket),
  };
}

export interface PredictionEvaluationResult {
  pointsAwarded: number;
  isExact: boolean;
  isOutcomeCorrect: boolean;
}

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'] as const;

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function bucketToLegacyDefaults(bucket: PredictionBucket): {
  predictedRuns: number;
  predictedOutcome: PredictionOutcome;
} {
  if (bucket === '0-5') return { predictedRuns: 3, predictedOutcome: 'low' };
  if (bucket === '6-10') return { predictedRuns: 8, predictedOutcome: 'medium' };
  return { predictedRuns: 13, predictedOutcome: 'high' };
}

/**
 * Assignment M4 Prediction Scoring Rules:
 * Buckets ONLY: '0-5', '6-10', '11+'
 * - Exact bucket match: 10 points
 * - Adjacent bucket match: 3 points
 * - All others: 0 points
 */
export function evaluateBucketPrediction(
  predictedBucket: PredictionBucket,
  actualRuns: number
): PredictionEvaluationResult {
  const actualBucket = runsToBucket(actualRuns);
  const predIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  const diff = Math.abs(predIdx - actualIdx);

  if (diff === 0) {
    return { pointsAwarded: 10, isExact: true, isOutcomeCorrect: true };
  }
  if (diff === 1) {
    return { pointsAwarded: 3, isExact: false, isOutcomeCorrect: true };
  }
  return { pointsAwarded: 0, isExact: false, isOutcomeCorrect: false };
}

/**
 * Evaluates a prediction using the required assignment bucket rules (0-5, 6-10, 11+).
 * When a legacy prediction has no stored bucket, derives its bucket from predictedRuns/predictedOutcome.
 */
export function evaluatePrediction(
  predictedRuns: number,
  predictedOutcome: PredictionOutcome,
  actualRuns: number,
  _actualWickets: number,
  bucket?: PredictionBucket | null
): PredictionEvaluationResult {
  const effectiveBucket: PredictionBucket =
    bucket === '0-5' || bucket === '6-10' || bucket === '11+'
      ? bucket
      : predictedOutcome === 'low'
        ? '0-5'
        : predictedOutcome === 'medium'
          ? '6-10'
          : predictedOutcome === 'high'
            ? '11+'
            : runsToBucket(predictedRuns);
  return evaluateBucketPrediction(effectiveBucket, actualRuns);
}

export interface RawDeliveryRow {
  id: number;
  matchId: string;
  inningsId: number;
  sequenceNumber: number;
  overNumber: number;
  ballInOver: number;
  displayBall: string;
  deliveryType: string;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayerId: number | null;
  batterId: number | null;
  nonStrikerId: number | null;
  bowlerId: number | null;
  commentary: string;
  commentarySource: string;
  createdAt: Date | string;
}

export interface RawInningsRow {
  id: number;
  inningsNumber: number;
  battingTeamShort: string;
  bowlingTeamShort: string;
  strikerId: number | null;
  nonStrikerId: number | null;
  currentBowlerId: number | null;
  status: string;
}

export function formatDismissalText(
  wicketType: string | null,
  bowlerName: string
): string {
  switch (wicketType) {
    case 'bowled':
      return `b ${bowlerName}`;
    case 'caught':
      return `c & b ${bowlerName}`;
    case 'lbw':
      return `lbw b ${bowlerName}`;
    case 'stumped':
      return `st wk b ${bowlerName}`;
    case 'hit_wicket':
      return `hit wkt b ${bowlerName}`;
    case 'run_out':
      return 'run out';
    default:
      return wicketType ? `${wicketType}` : 'not out';
  }
}

/**
 * Reconstructs complete innings scoreboard, batting card, bowling card, fall of wickets,
 * extras, and over summaries strictly from persisted deliveries.
 */
export function reconstructInningsSnapshot(
  inningsRow: RawInningsRow,
  teamNames: Record<string, string>,
  allPlayers: PlayerRecord[],
  deliveriesList: RawDeliveryRow[]
): InningsSnapshot {
  const playerMap = new Map<number, PlayerRecord>();
  for (const p of allPlayers) {
    playerMap.set(p.id, p);
  }

  const ordered = [...deliveriesList].sort((a, b) => a.sequenceNumber - b.sequenceNumber);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let legByes = 0;

  const batterMap = new Map<
    number,
    {
      playerId: number;
      name: string;
      teamShort: string;
      runs: number;
      balls: number;
      fours: number;
      sixes: number;
      isOut: boolean;
      dismissalText: string;
    }
  >();

  const ensureBatter = (playerId: number | null) => {
    if (!playerId) return null;
    let row = batterMap.get(playerId);
    if (!row) {
      const p = playerMap.get(playerId);
      if (!p) return null;
      row = {
        playerId: p.id,
        name: p.name,
        teamShort: p.teamShort,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissalText: 'not out',
      };
      batterMap.set(playerId, row);
    }
    return row;
  };

  const bowlerMap = new Map<
    number,
    {
      playerId: number;
      name: string;
      teamShort: string;
      legalBalls: number;
      runsConceded: number;
      wickets: number;
      maidens: number;
      overRuns: Map<number, { legal: number; conceded: number }>;
    }
  >();

  const ensureBowler = (playerId: number | null) => {
    if (!playerId) return null;
    let row = bowlerMap.get(playerId);
    if (!row) {
      const p = playerMap.get(playerId);
      if (!p) return null;
      row = {
        playerId: p.id,
        name: p.name,
        teamShort: p.teamShort,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        maidens: 0,
        overRuns: new Map(),
      };
      bowlerMap.set(playerId, row);
    }
    return row;
  };

  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, DeliveryView[]>();
  const allDeliveryViews: DeliveryView[] = [];

  for (const d of ordered) {
    runs += d.totalRuns;
    if (d.isLegal) legalBalls += 1;
    if (d.deliveryType === 'wide') wides += d.extraRuns;
    if (d.deliveryType === 'no_ball') noBalls += d.extraRuns;
    if (d.deliveryType === 'bye') byes += d.extraRuns;
    if (d.deliveryType === 'leg_bye') legByes += d.extraRuns;

    const batter = ensureBatter(d.batterId);
    ensureBatter(d.nonStrikerId);
    const bowler = ensureBowler(d.bowlerId);
    const batterName = batter?.name ?? 'Batter';
    const bowlerName = bowler?.name ?? 'Bowler';

    if (batter) {
      batter.runs += d.runsOffBat;
      if (d.deliveryType !== 'wide') {
        batter.balls += 1;
      }
      if (d.runsOffBat === 4) batter.fours += 1;
      if (d.runsOffBat === 6) batter.sixes += 1;
    }

    if (bowler) {
      const conceded =
        d.deliveryType === 'bye' || d.deliveryType === 'leg_bye' ? 0 : d.totalRuns;
      bowler.runsConceded += conceded;
      if (d.isLegal) bowler.legalBalls += 1;

      const overEntry = bowler.overRuns.get(d.overNumber) ?? { legal: 0, conceded: 0 };
      if (d.isLegal) overEntry.legal += 1;
      overEntry.conceded += conceded;
      bowler.overRuns.set(d.overNumber, overEntry);

      if (d.isWicket && d.wicketType !== 'run_out') {
        bowler.wickets += 1;
      }
    }

    let dismissedPlayerName: string | null = null;
    if (d.isWicket) {
      wickets += 1;
      const outId = d.dismissedPlayerId ?? d.batterId;
      const outBatter = ensureBatter(outId);
      if (outBatter) {
        outBatter.isOut = true;
        outBatter.dismissalText = formatDismissalText(d.wicketType, bowlerName);
        dismissedPlayerName = outBatter.name;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batterName: dismissedPlayerName ?? batterName,
        wicketType: d.wicketType ?? 'out',
      });
    }

    const view: DeliveryView = {
      id: d.id,
      matchId: d.matchId,
      inningsId: d.inningsId,
      inningsNumber: inningsRow.inningsNumber,
      sequenceNumber: d.sequenceNumber,
      overNumber: d.overNumber,
      ballInOver: d.ballInOver,
      displayBall: d.displayBall,
      deliveryType: d.deliveryType as DeliveryType,
      runsOffBat: d.runsOffBat,
      extraRuns: d.extraRuns,
      totalRuns: d.totalRuns,
      isLegal: d.isLegal,
      isWicket: d.isWicket,
      wicketType: (d.wicketType as WicketType | null) ?? null,
      dismissedPlayerId: d.dismissedPlayerId,
      dismissedPlayerName,
      batterId: d.batterId,
      batterName,
      bowlerId: d.bowlerId,
      bowlerName,
      badge: formatBadge(
        d.deliveryType as DeliveryType,
        d.runsOffBat,
        d.extraRuns,
        d.isWicket
      ),
      commentary: d.commentary,
      commentarySource: d.commentarySource === 'ai' ? 'ai' : 'deterministic',
      createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : String(d.createdAt),
    };

    allDeliveryViews.push(view);
    const overBalls = overMap.get(d.overNumber) ?? [];
    overBalls.push(view);
    overMap.set(d.overNumber, overBalls);
  }

  // Ensure current crease batters/bowler appear even before facing a ball
  ensureBatter(inningsRow.strikerId);
  ensureBatter(inningsRow.nonStrikerId);
  ensureBowler(inningsRow.currentBowlerId);

  const battingCard: BatterStats[] = Array.from(batterMap.values()).map((b) => ({
    playerId: b.playerId,
    name: b.name,
    teamShort: b.teamShort,
    runs: b.runs,
    balls: b.balls,
    fours: b.fours,
    sixes: b.sixes,
    strikeRate: b.balls > 0 ? ((b.runs * 100) / b.balls).toFixed(1) : '0.0',
    isOut: b.isOut,
    dismissalText: b.dismissalText,
    isStriker: inningsRow.status === 'active' && b.playerId === inningsRow.strikerId,
    isNonStriker: inningsRow.status === 'active' && b.playerId === inningsRow.nonStrikerId,
  }));

  const bowlingCard: BowlerStats[] = Array.from(bowlerMap.values()).map((bw) => {
    let maidens = 0;
    for (const entry of bw.overRuns.values()) {
      if (entry.legal >= 6 && entry.conceded === 0) maidens += 1;
    }
    return {
      playerId: bw.playerId,
      name: bw.name,
      teamShort: bw.teamShort,
      legalBalls: bw.legalBalls,
      overs: formatOvers(bw.legalBalls),
      maidens,
      runsConceded: bw.runsConceded,
      wickets: bw.wickets,
      economy: bw.legalBalls > 0 ? ((bw.runsConceded * 6) / bw.legalBalls).toFixed(2) : '0.00',
      isCurrent: inningsRow.status === 'active' && bw.playerId === inningsRow.currentBowlerId,
    };
  });

  const overSummaries: OverSummary[] = Array.from(overMap.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([overNumber, balls]) => {
      const overRuns = balls.reduce((sum, b) => sum + b.totalRuns, 0);
      const overWickets = balls.filter((b) => b.isWicket).length;
      const overLegal = balls.filter((b) => b.isLegal).length;
      return {
        overNumber,
        inningsNumber: inningsRow.inningsNumber,
        runs: overRuns,
        wickets: overWickets,
        legalBalls: overLegal,
        isComplete: overLegal >= 6,
        bowlerName: balls[balls.length - 1]?.bowlerName ?? 'Bowler',
        balls,
      };
    });

  const striker = battingCard.find((b) => b.playerId === inningsRow.strikerId) ?? null;
  const nonStriker = battingCard.find((b) => b.playerId === inningsRow.nonStrikerId) ?? null;
  const currentBowler =
    bowlingCard.find((bw) => bw.playerId === inningsRow.currentBowlerId) ?? null;

  return {
    id: inningsRow.id,
    inningsNumber: inningsRow.inningsNumber,
    battingTeamShort: inningsRow.battingTeamShort,
    battingTeamName: teamNames[inningsRow.battingTeamShort] ?? inningsRow.battingTeamShort,
    bowlingTeamShort: inningsRow.bowlingTeamShort,
    bowlingTeamName: teamNames[inningsRow.bowlingTeamShort] ?? inningsRow.bowlingTeamShort,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: formatRunRate(runs, legalBalls),
    extras: {
      total: wides + noBalls + byes + legByes,
      wides,
      noBalls,
      byes,
      legByes,
    },
    striker,
    nonStriker,
    currentBowler,
    battingCard,
    bowlingCard,
    fallOfWickets,
    overSummaries,
    recentDeliveries: allDeliveryViews.slice(-18).reverse(),
    status: inningsRow.status,
  };
}

export function buildDeterministicCommentary(params: {
  displayBall: string;
  batterName: string;
  bowlerName: string;
  deliveryType: DeliveryType;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedName?: string | null;
  newScore: number;
  newWickets: number;
  battingTeamShort: string;
  isOverCompleted: boolean;
  overNumber: number;
  overRuns?: number;
}): string {
  const {
    displayBall,
    batterName,
    bowlerName,
    deliveryType,
    runsOffBat,
    extraRuns,
    isWicket,
    wicketType,
    dismissedName,
    newScore,
    newWickets,
    battingTeamShort,
    isOverCompleted,
    overNumber,
    overRuns,
  } = params;

  let text = '';

  if (isWicket) {
    const method =
      wicketType === 'bowled'
        ? 'clean bowled'
        : wicketType === 'lbw'
          ? 'trapped LBW'
          : wicketType === 'stumped'
            ? 'stumped'
            : wicketType === 'run_out'
              ? 'run out'
              : wicketType === 'hit_wicket'
                ? 'hit wicket'
                : 'caught out';
    text = `${displayBall} — WICKET! ${dismissedName ?? batterName} is ${method} off ${bowlerName}. ${battingTeamShort} now ${newScore}/${newWickets}.`;
  } else if (deliveryType === 'wide') {
    text = `${displayBall} — Wide from ${bowlerName}${extraRuns > 1 ? ` (+${extraRuns} extras)` : ''}. Extra delivery to follow.`;
  } else if (deliveryType === 'no_ball') {
    text = `${displayBall} — No-ball by ${bowlerName}${runsOffBat > 0 ? `, and ${batterName} takes ${runsOffBat} off the bat` : ''}. ${battingTeamShort} move to ${newScore}/${newWickets}.`;
  } else if (deliveryType === 'bye') {
    text = `${displayBall} — ${extraRuns} bye${extraRuns > 1 ? 's' : ''} past the keeper off ${bowlerName}.`;
  } else if (deliveryType === 'leg_bye') {
    text = `${displayBall} — ${extraRuns} leg bye${extraRuns > 1 ? 's' : ''} off the pads against ${bowlerName}.`;
  } else if (runsOffBat === 6) {
    text = `${displayBall} — SIX! ${batterName} clears the rope off ${bowlerName}. ${battingTeamShort} ${newScore}/${newWickets}.`;
  } else if (runsOffBat === 4) {
    text = `${displayBall} — FOUR! ${batterName} finds the boundary against ${bowlerName}. ${battingTeamShort} ${newScore}/${newWickets}.`;
  } else if (runsOffBat === 0) {
    text = `${displayBall} — Dot ball. ${bowlerName} keeps it tight against ${batterName}.`;
  } else {
    text = `${displayBall} — ${batterName} plays ${bowlerName} for ${runsOffBat} run${runsOffBat > 1 ? 's' : ''}.`;
  }

  if (isOverCompleted && typeof overRuns === 'number') {
    if (overRuns === 0) {
      text += ` End of over ${overNumber}: maiden over!`;
    } else {
      text += ` End of over ${overNumber}: ${overRuns} run${overRuns === 1 ? '' : 's'} from the over.`;
    }
  }

  return text;
}
