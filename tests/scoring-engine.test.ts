import assert from 'node:assert/strict';
import {
  computeDelivery,
  evaluateBucketPrediction,
  evaluatePrediction,
  formatOvers,
  reconstructInningsSnapshot,
  runsToBucket,
  type RawDeliveryRow,
} from '../src/server/scoring.ts';
import type { PlayerRecord } from '../src/shared/types.ts';

function runTest(name: string, fn: () => void) {
  fn();
  console.log(`PASS  ${name}`);
}

const baseState = {
  runs: 0,
  wickets: 0,
  legalBalls: 0,
  extrasTotal: 0,
  wides: 0,
  noBalls: 0,
  byes: 0,
  legByes: 0,
  oversLimit: 2,
};

runTest('Normal legal delivery updates runs, balls, strike swap, and displayBall', () => {
  const one = computeDelivery(baseState, { deliveryType: 'normal', runs: 1, isWicket: false });
  assert.equal(one.isLegal, true);
  assert.equal(one.runsOffBat, 1);
  assert.equal(one.extraRuns, 0);
  assert.equal(one.totalRuns, 1);
  assert.equal(one.displayBall, '0.1');
  assert.equal(one.shouldSwapStrikeAfterBall, true);
  assert.equal(one.newLegalBalls, 1);
  assert.equal(one.isOverCompleted, false);

  const four = computeDelivery(baseState, { deliveryType: 'normal', runs: 4, isWicket: false });
  assert.equal(four.shouldSwapStrikeAfterBall, false);
  assert.equal(four.badge, '4');
});

runTest('Wide delivery is illegal, adds extras, does not increment legalBalls', () => {
  const wide = computeDelivery(baseState, { deliveryType: 'wide', runs: 0, isWicket: false });
  assert.equal(wide.isLegal, false);
  assert.equal(wide.runsOffBat, 0);
  assert.equal(wide.extraRuns, 1);
  assert.equal(wide.widesDelta, 1);
  assert.equal(wide.totalRuns, 1);
  assert.equal(wide.bowlerRunsConceded, 1);
  assert.equal(wide.newLegalBalls, 0);
  assert.equal(wide.badge, 'Wd');

  const widePlusTwo = computeDelivery(baseState, { deliveryType: 'wide', runs: 2, isWicket: false });
  assert.equal(widePlusTwo.extraRuns, 3);
  assert.equal(widePlusTwo.shouldSwapStrikeAfterBall, false);

  const widePlusOne = computeDelivery(baseState, { deliveryType: 'wide', runs: 1, isWicket: false });
  assert.equal(widePlusOne.extraRuns, 2);
  assert.equal(widePlusOne.shouldSwapStrikeAfterBall, true);
});

runTest('No-ball is illegal, credits batter runs off bat and 1 extra, bowler pays both', () => {
  const nb = computeDelivery(baseState, { deliveryType: 'no_ball', runs: 4, isWicket: false });
  assert.equal(nb.isLegal, false);
  assert.equal(nb.runsOffBat, 4);
  assert.equal(nb.extraRuns, 1);
  assert.equal(nb.noBallsDelta, 1);
  assert.equal(nb.totalRuns, 5);
  assert.equal(nb.bowlerRunsConceded, 5);
  assert.equal(nb.newLegalBalls, 0);
  assert.equal(nb.badge, '4+NB');

  // On a no-ball, caught/bowled converts to run_out only
  const nbWkt = computeDelivery(baseState, {
    deliveryType: 'no_ball',
    runs: 0,
    isWicket: true,
    wicketType: 'bowled',
  });
  assert.equal(nbWkt.wicketType, 'run_out');
  assert.equal(nbWkt.isBowlerWicket, false);
});

runTest('Byes and leg-byes are legal deliveries and do NOT charge bowler runs', () => {
  const bye = computeDelivery(baseState, { deliveryType: 'bye', runs: 2, isWicket: false });
  assert.equal(bye.isLegal, true);
  assert.equal(bye.runsOffBat, 0);
  assert.equal(bye.extraRuns, 2);
  assert.equal(bye.byesDelta, 2);
  assert.equal(bye.bowlerRunsConceded, 0);
  assert.equal(bye.newLegalBalls, 1);

  const lb = computeDelivery(baseState, { deliveryType: 'leg_bye', runs: 1, isWicket: false });
  assert.equal(lb.isLegal, true);
  assert.equal(lb.runsOffBat, 0);
  assert.equal(lb.extraRuns, 1);
  assert.equal(lb.legByesDelta, 1);
  assert.equal(lb.bowlerRunsConceded, 0);
  assert.equal(lb.shouldSwapStrikeAfterBall, true);
});

runTest('Over completion swaps strike correctly and formats overs properly', () => {
  const ball6Dot = computeDelivery(
    { ...baseState, legalBalls: 5 },
    { deliveryType: 'normal', runs: 0, isWicket: false }
  );
  assert.equal(ball6Dot.isOverCompleted, true);
  assert.equal(ball6Dot.displayBall, '0.6');
  assert.equal(ball6Dot.shouldSwapStrikeAfterBall, true);
  assert.equal(formatOvers(ball6Dot.newLegalBalls), '1.0');

  // Odd run on 6th ball swaps for run AND swaps for end of over => same striker stays
  const ball6Single = computeDelivery(
    { ...baseState, legalBalls: 5 },
    { deliveryType: 'normal', runs: 1, isWicket: false }
  );
  assert.equal(ball6Single.isOverCompleted, true);
  assert.equal(ball6Single.shouldSwapStrikeAfterBall, false);
});

runTest('Innings ends on 10 wickets or reaching oversLimit', () => {
  const allOut = computeDelivery(
    { ...baseState, wickets: 9, legalBalls: 3 },
    { deliveryType: 'normal', runs: 0, isWicket: true, wicketType: 'bowled' }
  );
  assert.equal(allOut.newWickets, 10);
  assert.equal(allOut.isBowlerWicket, true);
  assert.equal(allOut.isInningsComplete, true);

  const maxOvers = computeDelivery(
    { ...baseState, legalBalls: 11, oversLimit: 2 },
    { deliveryType: 'normal', runs: 2, isWicket: false }
  );
  assert.equal(maxOvers.isInningsComplete, true);
});

runTest('Bucket prediction scoring awards 10 exact, 3 adjacent, 0 otherwise (0-5, 6-10, 11+)', () => {
  assert.equal(runsToBucket(0), '0-5');
  assert.equal(runsToBucket(5), '0-5');
  assert.equal(runsToBucket(6), '6-10');
  assert.equal(runsToBucket(10), '6-10');
  assert.equal(runsToBucket(11), '11+');
  assert.equal(runsToBucket(24), '11+');

  // Exact bucket matches => 10 pts
  assert.deepEqual(evaluateBucketPrediction('0-5', 4), {
    pointsAwarded: 10,
    isExact: true,
    isOutcomeCorrect: true,
  });
  assert.deepEqual(evaluateBucketPrediction('6-10', 6), {
    pointsAwarded: 10,
    isExact: true,
    isOutcomeCorrect: true,
  });
  assert.deepEqual(evaluateBucketPrediction('6-10', 10), {
    pointsAwarded: 10,
    isExact: true,
    isOutcomeCorrect: true,
  });
  assert.deepEqual(evaluateBucketPrediction('11+', 14), {
    pointsAwarded: 10,
    isExact: true,
    isOutcomeCorrect: true,
  });

  // Adjacent bucket matches => 3 pts
  assert.deepEqual(evaluateBucketPrediction('0-5', 7), {
    pointsAwarded: 3,
    isExact: false,
    isOutcomeCorrect: true,
  });
  assert.deepEqual(evaluateBucketPrediction('6-10', 3), {
    pointsAwarded: 3,
    isExact: false,
    isOutcomeCorrect: true,
  });
  assert.deepEqual(evaluateBucketPrediction('6-10', 12), {
    pointsAwarded: 3,
    isExact: false,
    isOutcomeCorrect: true,
  });
  assert.deepEqual(evaluateBucketPrediction('11+', 8), {
    pointsAwarded: 3,
    isExact: false,
    isOutcomeCorrect: true,
  });

  // Non-adjacent bucket mismatches => 0 pts
  assert.deepEqual(evaluateBucketPrediction('0-5', 11), {
    pointsAwarded: 0,
    isExact: false,
    isOutcomeCorrect: false,
  });
  assert.deepEqual(evaluateBucketPrediction('11+', 5), {
    pointsAwarded: 0,
    isExact: false,
    isOutcomeCorrect: false,
  });

  // evaluatePrediction respects explicit bucket field
  assert.equal(evaluatePrediction(99, 'wicket', 8, 0, '6-10').pointsAwarded, 10);
  assert.equal(evaluatePrediction(99, 'wicket', 15, 0, '6-10').pointsAwarded, 3);
  assert.equal(evaluatePrediction(99, 'wicket', 2, 0, '11+').pointsAwarded, 0);
});

runTest('Score reconstruction reproduces exact totals, extras, batting and bowling cards', () => {
  const players: PlayerRecord[] = [
    { id: 1, matchId: 't1', name: 'Batter A', teamShort: 'TA', role: 'batter', battingOrder: 1 },
    { id: 2, matchId: 't1', name: 'Batter B', teamShort: 'TA', role: 'batter', battingOrder: 2 },
    { id: 3, matchId: 't1', name: 'Batter C', teamShort: 'TA', role: 'batter', battingOrder: 3 },
    { id: 4, matchId: 't1', name: 'Bowler X', teamShort: 'TB', role: 'bowler', battingOrder: 1 },
  ];

  const now = new Date().toISOString();
  const rows: RawDeliveryRow[] = [
    {
      id: 1, matchId: 't1', inningsId: 1, sequenceNumber: 1, overNumber: 1, ballInOver: 1,
      displayBall: '0.1', deliveryType: 'normal', runsOffBat: 4, extraRuns: 0, totalRuns: 4,
      isLegal: true, isWicket: false, wicketType: null, dismissedPlayerId: null,
      batterId: 1, nonStrikerId: 2, bowlerId: 4, commentary: 'Four', commentarySource: 'deterministic', createdAt: now,
    },
    {
      id: 2, matchId: 't1', inningsId: 1, sequenceNumber: 2, overNumber: 1, ballInOver: 2,
      displayBall: '0.1', deliveryType: 'wide', runsOffBat: 0, extraRuns: 1, totalRuns: 1,
      isLegal: false, isWicket: false, wicketType: null, dismissedPlayerId: null,
      batterId: 1, nonStrikerId: 2, bowlerId: 4, commentary: 'Wide', commentarySource: 'deterministic', createdAt: now,
    },
    {
      id: 3, matchId: 't1', inningsId: 1, sequenceNumber: 3, overNumber: 1, ballInOver: 2,
      displayBall: '0.2', deliveryType: 'no_ball', runsOffBat: 6, extraRuns: 1, totalRuns: 7,
      isLegal: false, isWicket: false, wicketType: null, dismissedPlayerId: null,
      batterId: 1, nonStrikerId: 2, bowlerId: 4, commentary: 'No ball six', commentarySource: 'deterministic', createdAt: now,
    },
    {
      id: 4, matchId: 't1', inningsId: 1, sequenceNumber: 4, overNumber: 1, ballInOver: 2,
      displayBall: '0.2', deliveryType: 'leg_bye', runsOffBat: 0, extraRuns: 2, totalRuns: 2,
      isLegal: true, isWicket: false, wicketType: null, dismissedPlayerId: null,
      batterId: 1, nonStrikerId: 2, bowlerId: 4, commentary: 'Two leg byes', commentarySource: 'deterministic', createdAt: now,
    },
    {
      id: 5, matchId: 't1', inningsId: 1, sequenceNumber: 5, overNumber: 1, ballInOver: 3,
      displayBall: '0.3', deliveryType: 'normal', runsOffBat: 0, extraRuns: 0, totalRuns: 0,
      isLegal: true, isWicket: true, wicketType: 'bowled', dismissedPlayerId: 1,
      batterId: 1, nonStrikerId: 2, bowlerId: 4, commentary: 'Bowled!', commentarySource: 'deterministic', createdAt: now,
    },
  ];

  const snap = reconstructInningsSnapshot(
    {
      id: 1, inningsNumber: 1, battingTeamShort: 'TA', bowlingTeamShort: 'TB',
      strikerId: 3, nonStrikerId: 2, currentBowlerId: 4, status: 'active',
    },
    { TA: 'Team Alpha', TB: 'Team Beta' },
    players,
    rows
  );

  assert.equal(snap.runs, 14);
  assert.equal(snap.wickets, 1);
  assert.equal(snap.legalBalls, 3);
  assert.equal(snap.overs, '0.3');
  assert.equal(snap.extras.total, 4);
  assert.equal(snap.extras.wides, 1);
  assert.equal(snap.extras.noBalls, 1);
  assert.equal(snap.extras.legByes, 2);

  const batterA = snap.battingCard.find((b) => b.playerId === 1)!;
  assert.equal(batterA.runs, 10);
  assert.equal(batterA.balls, 4); // wide does not count as ball faced
  assert.equal(batterA.fours, 1);
  assert.equal(batterA.sixes, 1);
  assert.equal(batterA.isOut, true);

  const bowlerX = snap.bowlingCard.find((b) => b.playerId === 4)!;
  assert.equal(bowlerX.legalBalls, 3);
  assert.equal(bowlerX.runsConceded, 12); // leg byes not charged to bowler
  assert.equal(bowlerX.wickets, 1);
  assert.equal(snap.fallOfWickets.length, 1);
  assert.equal(snap.fallOfWickets[0].score, 14);
});

console.log('\nAll scoring engine & prediction tests passed!');
