import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  deliveries,
  innings,
  matchEvents,
  matches,
  players,
  predictions,
  users,
} from '../db/schema.ts';
import type {
  DeliveryType,
  LeaderboardEntry,
  MatchEventEnvelope,
  MatchFormat,
  MatchSnapshot,
  MatchStatus,
  MatchSummary,
  PredictionBucket,
  PredictionOutcome,
  PredictionView,
  WicketType,
} from '../shared/types.ts';
import {
  bucketToLegacyDefaults,
  buildDeterministicCommentary,
  computeDelivery,
  evaluatePrediction,
  formatOvers,
  formatRunRate,
  reconstructInningsSnapshot,
  runsToBucket,
} from './scoring.ts';
import { broadcastMatchEvent } from './socket.ts';
import { generateAiBallCommentary, isCommentaryAiCoolingDown } from './aiService.ts';

// Bounded non-blocking async per-ball AI commentary queue
interface CommentaryQueueItem {
  deliveryId: number;
  matchId: string;
  job: Parameters<typeof generateAiBallCommentary>[0];
}
const MAX_COMMENTARY_QUEUE = 40;
const commentaryQueue: CommentaryQueueItem[] = [];
let drainingCommentaryQueue = false;

function enqueueAiCommentary(item: CommentaryQueueItem): void {
  if (isCommentaryAiCoolingDown()) return;
  if (commentaryQueue.length >= MAX_COMMENTARY_QUEUE) {
    commentaryQueue.shift(); // Drop oldest queued job to stay real-time & bounded
  }
  commentaryQueue.push(item);
  void drainCommentaryQueue();
}

async function drainCommentaryQueue(): Promise<void> {
  if (drainingCommentaryQueue) return;
  drainingCommentaryQueue = true;
  try {
    while (commentaryQueue.length > 0) {
      if (isCommentaryAiCoolingDown()) {
        commentaryQueue.length = 0;
        return;
      }
      const item = commentaryQueue.shift()!;
      const aiText = await generateAiBallCommentary(item.job);
      if (!aiText) continue;
      try {
        const updatedEvent = await db.transaction(async (tx) => {
          const [deliv] = await tx
            .update(deliveries)
            .set({ commentary: aiText, commentarySource: 'ai' })
            .where(eq(deliveries.id, item.deliveryId))
            .returning();
          if (!deliv) return null;

          const [m] = await tx
            .select({ lastEventSequence: matches.lastEventSequence })
            .from(matches)
            .where(eq(matches.id, item.matchId))
            .for('update');
          if (!m) return null;

          const nextSeq = m.lastEventSequence + 1;
          await tx
            .update(matches)
            .set({ lastEventSequence: nextSeq, updatedAt: new Date() })
            .where(eq(matches.id, item.matchId));

          const [ev] = await tx
            .insert(matchEvents)
            .values({
              matchId: item.matchId,
              sequenceNumber: nextSeq,
              eventType: 'commentary_updated',
              payload: {
                deliveryId: item.deliveryId,
                commentary: aiText,
                commentarySource: 'ai',
              },
            })
            .returning();

          return {
            id: ev.id,
            matchId: ev.matchId,
            sequenceNumber: ev.sequenceNumber,
            eventType: 'commentary_updated' as const,
            payload: ev.payload,
            createdAt: ev.createdAt.toISOString(),
          };
        });

        if (updatedEvent) {
          broadcastMatchEvent(updatedEvent);
        }
      } catch (err) {
        console.warn('Failed to persist AI commentary update:', err);
      }
    }
  } finally {
    drainingCommentaryQueue = false;
  }
}

export class ServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const DEMO_MATCH_ID = 'demo';

const DEMO_TEAM_A = {
  name: 'Mumbai Mavericks',
  short: 'MM',
  color: '#0284c7',
  roster: [
    { name: 'R. Sharma', role: 'batter' },
    { name: 'I. Kishan', role: 'wicket_keeper' },
    { name: 'S. Yadav', role: 'batter' },
    { name: 'T. Varma', role: 'batter' },
    { name: 'H. Pandya', role: 'all_rounder' },
    { name: 'T. David', role: 'all_rounder' },
    { name: 'N. Dhir', role: 'all_rounder' },
    { name: 'R. Chahar', role: 'bowler' },
    { name: 'J. Bumrah', role: 'bowler' },
    { name: 'T. Boult', role: 'bowler' },
    { name: 'A. Madhwal', role: 'bowler' },
  ],
};

const DEMO_TEAM_B = {
  name: 'Bengaluru Strikers',
  short: 'BS',
  color: '#dc2626',
  roster: [
    { name: 'V. Kohli', role: 'batter' },
    { name: 'F. du Plessis', role: 'batter' },
    { name: 'R. Patidar', role: 'batter' },
    { name: 'G. Maxwell', role: 'all_rounder' },
    { name: 'C. Green', role: 'all_rounder' },
    { name: 'D. Karthik', role: 'wicket_keeper' },
    { name: 'M. Lomror', role: 'all_rounder' },
    { name: 'K. Sharma', role: 'bowler' },
    { name: 'M. Siraj', role: 'bowler' },
    { name: 'L. Ferguson', role: 'bowler' },
    { name: 'Y. Dayal', role: 'bowler' },
  ],
};

function selectOpeningBowler(
  bowlingTeamPlayers: Array<{ id: number; role: string; battingOrder: number }>
) {
  const bowlers = bowlingTeamPlayers.filter(
    (p) => p.role === 'bowler' || p.role === 'all_rounder'
  );
  const sorted = (bowlers.length > 0 ? bowlers : bowlingTeamPlayers).sort(
    (a, b) => b.battingOrder - a.battingOrder
  );
  return sorted[0]?.id ?? null;
}

function selectNextBowler(
  bowlingTeamPlayers: Array<{ id: number; role: string; battingOrder: number }>,
  currentBowlerId: number | null,
  completedOverNumber: number
) {
  const bowlers = bowlingTeamPlayers
    .filter((p) => p.role === 'bowler' || p.role === 'all_rounder')
    .sort((a, b) => b.battingOrder - a.battingOrder);
  const pool = bowlers.length >= 2 ? bowlers : bowlingTeamPlayers;
  if (pool.length === 0) return currentBowlerId;
  const idx = completedOverNumber % pool.length;
  let candidate = pool[idx]?.id ?? pool[0].id;
  if (candidate === currentBowlerId && pool.length > 1) {
    candidate = pool[(idx + 1) % pool.length].id;
  }
  return candidate;
}

export async function ensureDemoMatchSeeded(): Promise<void> {
  const existing = await db
    .select({ id: matches.id })
    .from(matches)
    .where(eq(matches.id, DEMO_MATCH_ID))
    .limit(1);

  if (existing.length > 0) {
    return;
  }

  await createMatchRecord({
    id: DEMO_MATCH_ID,
    title: 'Mumbai Mavericks vs Bengaluru Strikers — Live Demo',
    format: 'T10',
    oversLimit: 10,
    venue: 'Krikbuzz Simulation Arena',
    isDemo: true,
    status: 'live',
    teamAName: DEMO_TEAM_A.name,
    teamAShort: DEMO_TEAM_A.short,
    teamAColor: DEMO_TEAM_A.color,
    teamBName: DEMO_TEAM_B.name,
    teamBShort: DEMO_TEAM_B.short,
    teamBColor: DEMO_TEAM_B.color,
    tossWinner: DEMO_TEAM_A.short,
    tossDecision: 'bat',
    teamAPlayers: DEMO_TEAM_A.roster,
    teamBPlayers: DEMO_TEAM_B.roster,
  });
}

export interface CreateMatchParams {
  id: string;
  title: string;
  format: MatchFormat;
  oversLimit: number;
  venue: string;
  isDemo?: boolean;
  status?: MatchStatus;
  teamAName: string;
  teamAShort: string;
  teamAColor?: string;
  teamBName: string;
  teamBShort: string;
  teamBColor?: string;
  tossWinner?: string;
  tossDecision?: 'bat' | 'bowl';
  createdByUserId?: number | null;
  teamAPlayers?: Array<{ name: string; role: string }>;
  teamBPlayers?: Array<{ name: string; role: string }>;
}

function defaultSquad(short: string): Array<{ name: string; role: string }> {
  return [
    { name: `${short} Opener 1`, role: 'batter' },
    { name: `${short} Opener 2`, role: 'wicket_keeper' },
    { name: `${short} Top Order 3`, role: 'batter' },
    { name: `${short} Batter 4`, role: 'batter' },
    { name: `${short} All-Rounder 5`, role: 'all_rounder' },
    { name: `${short} Finisher 6`, role: 'all_rounder' },
    { name: `${short} All-Rounder 7`, role: 'all_rounder' },
    { name: `${short} Spinner 8`, role: 'bowler' },
    { name: `${short} Pacer 9`, role: 'bowler' },
    { name: `${short} Pacer 10`, role: 'bowler' },
    { name: `${short} Pacer 11`, role: 'bowler' },
  ];
}

export async function createMatchRecord(params: CreateMatchParams): Promise<MatchSnapshot> {
  const tossWinner = params.tossWinner || params.teamAShort;
  const tossDecision = params.tossDecision || 'bat';
  const battingFirst =
    tossDecision === 'bat'
      ? tossWinner
      : tossWinner === params.teamAShort
        ? params.teamBShort
        : params.teamAShort;
  const bowlingFirst =
    battingFirst === params.teamAShort ? params.teamBShort : params.teamAShort;

  const teamARoster =
    params.teamAPlayers && params.teamAPlayers.length >= 2
      ? params.teamAPlayers
      : defaultSquad(params.teamAShort);
  const teamBRoster =
    params.teamBPlayers && params.teamBPlayers.length >= 2
      ? params.teamBPlayers
      : defaultSquad(params.teamBShort);

  await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: matches.id })
      .from(matches)
      .where(eq(matches.id, params.id))
      .limit(1);
    if (existing.length > 0) {
      throw new ServiceError(`Match '${params.id}' already exists.`, 409);
    }

    await tx.insert(matches).values({
      id: params.id,
      title: params.title,
      format: params.format,
      oversLimit: params.oversLimit,
      venue: params.venue,
      status: params.status ?? 'upcoming',
      isDemo: Boolean(params.isDemo),
      teamAName: params.teamAName,
      teamAShort: params.teamAShort,
      teamAColor: params.teamAColor ?? '#059669',
      teamBName: params.teamBName,
      teamBShort: params.teamBShort,
      teamBColor: params.teamBColor ?? '#1d4ed8',
      tossWinner,
      tossDecision,
      currentInningsNumber: 1,
      lastEventSequence: 0,
      createdByUserId: params.createdByUserId ?? null,
    });

    const insertedPlayers = await tx
      .insert(players)
      .values([
        ...teamARoster.map((p, idx) => ({
          matchId: params.id,
          name: p.name,
          teamShort: params.teamAShort,
          role: p.role,
          battingOrder: idx + 1,
        })),
        ...teamBRoster.map((p, idx) => ({
          matchId: params.id,
          name: p.name,
          teamShort: params.teamBShort,
          role: p.role,
          battingOrder: idx + 1,
        })),
      ])
      .returning();

    const battingPlayers = insertedPlayers
      .filter((p) => p.teamShort === battingFirst)
      .sort((a, b) => a.battingOrder - b.battingOrder);
    const bowlingPlayers = insertedPlayers
      .filter((p) => p.teamShort === bowlingFirst)
      .sort((a, b) => a.battingOrder - b.battingOrder);

    await tx.insert(innings).values({
      matchId: params.id,
      inningsNumber: 1,
      battingTeamShort: battingFirst,
      bowlingTeamShort: bowlingFirst,
      strikerId: battingPlayers[0]?.id ?? null,
      nonStrikerId: battingPlayers[1]?.id ?? null,
      currentBowlerId: selectOpeningBowler(bowlingPlayers),
      status: 'active',
    });
  });

  return getMatchSnapshot(params.id);
}

/**
 * Resets the simulated demo match cleanly after completion while strictly keeping
 * lastEventSequence monotonically increasing so WebSocket replay never breaks.
 */
export async function resetDemoMatch(): Promise<void> {
  let resetEvent: MatchEventEnvelope | null = null;

  await db.transaction(async (tx) => {
    const [match] = await tx
      .select()
      .from(matches)
      .where(eq(matches.id, DEMO_MATCH_ID))
      .for('update');
    if (!match || !match.isDemo) return;

    const allPlayers = await tx
      .select()
      .from(players)
      .where(eq(players.matchId, DEMO_MATCH_ID));

    const battingFirst =
      match.tossWinner === DEMO_TEAM_A.short ? DEMO_TEAM_B.short : DEMO_TEAM_A.short;
    const bowlingFirst =
      battingFirst === DEMO_TEAM_A.short ? DEMO_TEAM_B.short : DEMO_TEAM_A.short;

    await tx.delete(deliveries).where(eq(deliveries.matchId, DEMO_MATCH_ID));
    await tx.delete(innings).where(eq(innings.matchId, DEMO_MATCH_ID));
    if (match.lastEventSequence > 300) {
      await tx
        .delete(matchEvents)
        .where(
          and(
            eq(matchEvents.matchId, DEMO_MATCH_ID),
            sql`${matchEvents.sequenceNumber} <= ${match.lastEventSequence - 300}`
          )
        );
    }

    const battingPlayers = allPlayers
      .filter((p) => p.teamShort === battingFirst)
      .sort((a, b) => a.battingOrder - b.battingOrder);
    const bowlingPlayers = allPlayers
      .filter((p) => p.teamShort === bowlingFirst)
      .sort((a, b) => a.battingOrder - b.battingOrder);

    await tx.insert(innings).values({
      matchId: DEMO_MATCH_ID,
      inningsNumber: 1,
      battingTeamShort: battingFirst,
      bowlingTeamShort: bowlingFirst,
      strikerId: battingPlayers[0]?.id ?? null,
      nonStrikerId: battingPlayers[1]?.id ?? null,
      currentBowlerId: selectOpeningBowler(bowlingPlayers),
      status: 'active',
    });

    const nextSeq = match.lastEventSequence + 1;

    await tx
      .update(matches)
      .set({
        status: 'live',
        tossWinner: battingFirst,
        tossDecision: 'bat',
        currentInningsNumber: 1,
        targetRuns: null,
        resultSummary: null,
        lastEventSequence: nextSeq,
        updatedAt: new Date(),
      })
      .where(eq(matches.id, DEMO_MATCH_ID));

    const [ev] = await tx
      .insert(matchEvents)
      .values({
        matchId: DEMO_MATCH_ID,
        sequenceNumber: nextSeq,
        eventType: 'demo_reset',
        payload: { message: 'New simulated demo match started.', battingFirst },
      })
      .returning();

    resetEvent = {
      id: ev.id,
      matchId: ev.matchId,
      sequenceNumber: ev.sequenceNumber,
      eventType: 'demo_reset',
      payload: ev.payload,
      createdAt: ev.createdAt.toISOString(),
    };
  });

  if (resetEvent) {
    broadcastMatchEvent(resetEvent);
  }
}

export async function listMatches(): Promise<MatchSummary[]> {
  const allMatches = await db
    .select()
    .from(matches)
    .orderBy(desc(matches.isDemo), desc(matches.updatedAt));

  if (allMatches.length === 0) return [];

  const allInnings = await db
    .select()
    .from(innings)
    .orderBy(asc(innings.inningsNumber));

  const inningsByMatch = new Map<string, typeof allInnings>();
  for (const inn of allInnings) {
    const list = inningsByMatch.get(inn.matchId) ?? [];
    list.push(inn);
    inningsByMatch.set(inn.matchId, list);
  }

  return allMatches.map((m) => ({
    id: m.id,
    title: m.title,
    format: m.format as MatchFormat,
    oversLimit: m.oversLimit,
    venue: m.venue,
    status: m.status as MatchStatus,
    isDemo: m.isDemo,
    teamAName: m.teamAName,
    teamAShort: m.teamAShort,
    teamAColor: m.teamAColor,
    teamBName: m.teamBName,
    teamBShort: m.teamBShort,
    teamBColor: m.teamBColor,
    tossWinner: m.tossWinner,
    tossDecision: m.tossDecision,
    currentInningsNumber: m.currentInningsNumber,
    targetRuns: m.targetRuns,
    resultSummary: m.resultSummary,
    lastEventSequence: m.lastEventSequence,
    innings: (inningsByMatch.get(m.id) ?? []).map((i) => ({
      inningsNumber: i.inningsNumber,
      battingTeamShort: i.battingTeamShort,
      bowlingTeamShort: i.bowlingTeamShort,
      runs: i.runs,
      wickets: i.wickets,
      legalBalls: i.legalBalls,
      overs: formatOvers(i.legalBalls),
      runRate: formatRunRate(i.runs, i.legalBalls),
      status: i.status,
    })),
    updatedAt: m.updatedAt.toISOString(),
  }));
}

export async function getMatchSnapshot(matchId: string): Promise<MatchSnapshot> {
  const [match] = await db
    .select()
    .from(matches)
    .where(eq(matches.id, matchId))
    .limit(1);

  if (!match) {
    throw new ServiceError(`Match '${matchId}' not found.`, 404);
  }

  const [matchPlayers, matchInnings, matchDeliveries] = await Promise.all([
    db
      .select()
      .from(players)
      .where(eq(players.matchId, matchId))
      .orderBy(asc(players.teamShort), asc(players.battingOrder)),
    db
      .select()
      .from(innings)
      .where(eq(innings.matchId, matchId))
      .orderBy(asc(innings.inningsNumber)),
    db
      .select()
      .from(deliveries)
      .where(eq(deliveries.matchId, matchId))
      .orderBy(asc(deliveries.sequenceNumber)),
  ]);

  const teamNames: Record<string, string> = {
    [match.teamAShort]: match.teamAName,
    [match.teamBShort]: match.teamBName,
  };

  const inningsList = matchInnings.map((inn) =>
    reconstructInningsSnapshot(
      inn,
      teamNames,
      matchPlayers,
      matchDeliveries.filter((d) => d.inningsId === inn.id)
    )
  );

  const currentInnings =
    inningsList.find((i) => i.inningsNumber === match.currentInningsNumber) ??
    inningsList[inningsList.length - 1] ??
    null;

  let requiredRuns: number | null = null;
  let remainingBalls: number | null = null;
  let requiredRunRate: string | null = null;

  if (currentInnings && currentInnings.inningsNumber === 2 && match.targetRuns !== null) {
    remainingBalls = Math.max(0, match.oversLimit * 6 - currentInnings.legalBalls);
    requiredRuns = Math.max(0, match.targetRuns - currentInnings.runs);
    requiredRunRate =
      remainingBalls > 0 ? ((requiredRuns * 6) / remainingBalls).toFixed(2) : requiredRuns > 0 ? '∞' : '0.00';
  }

  const currentLegal = currentInnings?.legalBalls ?? 0;
  const currentOverNumber = currentInnings
    ? Math.floor(currentLegal / 6) + 1
    : 1;
  const currentOverLegalBalls = currentLegal % 6;

  // Determine the next predictable over (cannot predict an over that has already started!)
  let nextPredictableOver: MatchSnapshot['nextPredictableOver'] = null;
  if (match.status === 'live' && currentInnings) {
    const ballsInActiveOver = matchDeliveries.filter(
      (d) => d.inningsId === currentInnings.id && d.overNumber === currentOverNumber
    ).length;
    const targetOver = ballsInActiveOver === 0 ? currentOverNumber : currentOverNumber + 1;
    if (targetOver <= match.oversLimit) {
      nextPredictableOver = {
        inningsNumber: currentInnings.inningsNumber,
        overNumber: targetOver,
      };
    }
  } else if (match.status === 'innings_break' && match.currentInningsNumber === 1) {
    nextPredictableOver = { inningsNumber: 2, overNumber: 1 };
  } else if (match.status === 'upcoming') {
    nextPredictableOver = { inningsNumber: 1, overNumber: 1 };
  }

  // Match-wide leaders
  const allBatters = inningsList.flatMap((i) => i.battingCard);
  const topBatter = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const allBowlers = inningsList.flatMap((i) => i.bowlingCard);
  const topBowler = [...allBowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  )[0];

  return {
    match: {
      id: match.id,
      title: match.title,
      format: match.format as MatchFormat,
      oversLimit: match.oversLimit,
      venue: match.venue,
      status: match.status as MatchStatus,
      isDemo: match.isDemo,
      teamAName: match.teamAName,
      teamAShort: match.teamAShort,
      teamAColor: match.teamAColor,
      teamBName: match.teamBName,
      teamBShort: match.teamBShort,
      teamBColor: match.teamBColor,
      tossWinner: match.tossWinner,
      tossDecision: match.tossDecision,
      currentInningsNumber: match.currentInningsNumber,
      targetRuns: match.targetRuns,
      resultSummary: match.resultSummary,
      lastEventSequence: match.lastEventSequence,
      updatedAt: match.updatedAt.toISOString(),
    },
    currentInnings,
    inningsList,
    players: matchPlayers,
    requiredRuns,
    remainingBalls,
    requiredRunRate,
    currentOverNumber,
    currentOverLegalBalls,
    nextPredictableOver,
    topScorer:
      topBatter && topBatter.runs > 0
        ? {
            name: topBatter.name,
            teamShort: topBatter.teamShort,
            runs: topBatter.runs,
            balls: topBatter.balls,
          }
        : null,
    topWicketTaker:
      topBowler && topBowler.wickets > 0
        ? {
            name: topBowler.name,
            teamShort: topBowler.teamShort,
            wickets: topBowler.wickets,
            runsConceded: topBowler.runsConceded,
            overs: topBowler.overs,
          }
        : null,
    lastEventSequence: match.lastEventSequence,
  };
}

export interface RecordDeliveryParams {
  matchId: string;
  deliveryType: DeliveryType;
  runs: number;
  isWicket: boolean;
  wicketType?: WicketType | null;
  dismissedRole?: 'striker' | 'non_striker';
  clientEventId?: string;
  allowAiCommentary?: boolean;
}

/**
 * Transaction-safe delivery recording:
 * - Row locks the match record to prevent duplicate/out-of-order sequences.
 * - Handles idempotency via clientEventId.
 * - Updates innings totals, strike rotation, bowler rotation, innings transitions, and match result.
 * - Locks pending predictions when an over begins; evaluates predictions when an over finishes.
 * - Persists ordered match_events and broadcasts immediately over Socket.IO (<100ms).
 * - Triggers non-blocking Gemini AI commentary enrichment after commit.
 */
async function recordDeliveryCore(params: RecordDeliveryParams): Promise<{
  deliveryId: number;
  sequenceNumber: number;
  duplicate: boolean;
}> {
  const eventsToBroadcast: MatchEventEnvelope[] = [];
  let createdDeliveryId = 0;
  let createdSequenceNumber = 0;
  let isDuplicate = false;
  let aiJob: Parameters<typeof generateAiBallCommentary>[0] | null = null;

  await db.transaction(async (tx) => {
    const [match] = await tx
      .select()
      .from(matches)
      .where(eq(matches.id, params.matchId))
      .for('update');

    if (!match) {
      throw new ServiceError(`Match '${params.matchId}' not found.`, 404);
    }

    if (params.clientEventId) {
      const existing = await tx
        .select({ id: deliveries.id, sequenceNumber: deliveries.sequenceNumber })
        .from(deliveries)
        .where(
          and(
            eq(deliveries.matchId, params.matchId),
            eq(deliveries.clientEventId, params.clientEventId)
          )
        )
        .limit(1);
      if (existing[0]) {
        isDuplicate = true;
        createdDeliveryId = existing[0].id;
        createdSequenceNumber = existing[0].sequenceNumber;
        return;
      }
    }

    if (match.status === 'completed') {
      throw new ServiceError('Match is already completed.', 409);
    }

    const [activeInnings] = await tx
      .select()
      .from(innings)
      .where(
        and(
          eq(innings.matchId, params.matchId),
          eq(innings.inningsNumber, match.currentInningsNumber)
        )
      )
      .limit(1);

    if (!activeInnings || activeInnings.status !== 'active') {
      throw new ServiceError('No active innings available for scoring.', 409);
    }

    const matchPlayers = await tx
      .select()
      .from(players)
      .where(eq(players.matchId, params.matchId));
    const playerById = new Map(matchPlayers.map((p) => [p.id, p]));

    const battingPlayers = matchPlayers
      .filter((p) => p.teamShort === activeInnings.battingTeamShort)
      .sort((a, b) => a.battingOrder - b.battingOrder);
    const bowlingPlayers = matchPlayers
      .filter((p) => p.teamShort === activeInnings.bowlingTeamShort)
      .sort((a, b) => a.battingOrder - b.battingOrder);

    const strikerId = activeInnings.strikerId ?? battingPlayers[0]?.id ?? null;
    const nonStrikerId = activeInnings.nonStrikerId ?? battingPlayers[1]?.id ?? null;
    const bowlerId = activeInnings.currentBowlerId ?? selectOpeningBowler(bowlingPlayers);

    const calc = computeDelivery(
      {
        runs: activeInnings.runs,
        wickets: activeInnings.wickets,
        legalBalls: activeInnings.legalBalls,
        extrasTotal: activeInnings.extrasTotal,
        wides: activeInnings.wides,
        noBalls: activeInnings.noBalls,
        byes: activeInnings.byes,
        legByes: activeInnings.legByes,
        oversLimit: match.oversLimit,
      },
      {
        deliveryType: params.deliveryType,
        runs: params.runs,
        isWicket: params.isWicket,
        wicketType: params.wicketType ?? null,
        dismissedRole: params.dismissedRole ?? 'striker',
      }
    );

    const dismissedPlayerId = calc.isWicket
      ? params.dismissedRole === 'non_striker' && calc.wicketType === 'run_out'
        ? nonStrikerId
        : strikerId
      : null;

    // Fetch existing deliveries in this over for lock check + over runs summary
    const overRowsBefore = await tx
      .select({
        totalRuns: deliveries.totalRuns,
        isWicket: deliveries.isWicket,
      })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.inningsId, activeInnings.id),
          eq(deliveries.overNumber, calc.overNumber)
        )
      );

    // M4: Lock pending predictions as soon as the over begins!
    if (overRowsBefore.length === 0) {
      await tx
        .update(predictions)
        .set({ status: 'locked', updatedAt: new Date() })
        .where(
          and(
            eq(predictions.matchId, params.matchId),
            eq(predictions.inningsNumber, activeInnings.inningsNumber),
            eq(predictions.overNumber, calc.overNumber),
            eq(predictions.status, 'pending')
          )
        );
    }

    const overRunsSoFar =
      overRowsBefore.reduce((sum, r) => sum + r.totalRuns, 0) + calc.totalRuns;
    const overWicketsSoFar =
      overRowsBefore.filter((r) => r.isWicket).length + (calc.isWicket ? 1 : 0);

    const batterName = strikerId ? (playerById.get(strikerId)?.name ?? 'Batter') : 'Batter';
    const bowlerName = bowlerId ? (playerById.get(bowlerId)?.name ?? 'Bowler') : 'Bowler';
    const dismissedName = dismissedPlayerId
      ? (playerById.get(dismissedPlayerId)?.name ?? batterName)
      : null;

    const commentary = buildDeterministicCommentary({
      displayBall: calc.displayBall,
      batterName,
      bowlerName,
      deliveryType: calc.deliveryType,
      runsOffBat: calc.runsOffBat,
      extraRuns: calc.extraRuns,
      totalRuns: calc.totalRuns,
      isWicket: calc.isWicket,
      wicketType: calc.wicketType,
      dismissedName,
      newScore: calc.newRuns,
      newWickets: calc.newWickets,
      battingTeamShort: activeInnings.battingTeamShort,
      isOverCompleted: calc.isOverCompleted,
      overNumber: calc.overNumber,
      overRuns: overRunsSoFar,
    });

    let seq = match.lastEventSequence + 1;

    const [insertedDelivery] = await tx
      .insert(deliveries)
      .values({
        matchId: params.matchId,
        inningsId: activeInnings.id,
        sequenceNumber: seq,
        clientEventId: params.clientEventId || null,
        overNumber: calc.overNumber,
        ballInOver: calc.ballInOver,
        displayBall: calc.displayBall,
        deliveryType: calc.deliveryType,
        runsOffBat: calc.runsOffBat,
        extraRuns: calc.extraRuns,
        totalRuns: calc.totalRuns,
        isLegal: calc.isLegal,
        isWicket: calc.isWicket,
        wicketType: calc.wicketType,
        dismissedPlayerId,
        batterId: strikerId,
        nonStrikerId,
        bowlerId,
        commentary,
        commentarySource: 'deterministic',
      })
      .returning();

    createdDeliveryId = insertedDelivery.id;
    createdSequenceNumber = seq;

    // Determine next striker / non-striker / bowler
    let nextStrikerId = strikerId;
    let nextNonStrikerId = nonStrikerId;

    if (calc.isWicket && calc.newWickets < 10) {
      const outRows = await tx
        .select({ dismissedPlayerId: deliveries.dismissedPlayerId })
        .from(deliveries)
        .where(
          and(
            eq(deliveries.inningsId, activeInnings.id),
            eq(deliveries.isWicket, true)
          )
        );
      const outIds = new Set(outRows.map((r) => r.dismissedPlayerId).filter(Boolean));
      if (dismissedPlayerId) outIds.add(dismissedPlayerId);
      const nextBatter = battingPlayers.find(
        (p) => !outIds.has(p.id) && p.id !== nextStrikerId && p.id !== nextNonStrikerId
      );
      if (nextBatter) {
        if (dismissedPlayerId === nextNonStrikerId) {
          nextNonStrikerId = nextBatter.id;
        } else {
          nextStrikerId = nextBatter.id;
        }
      }
    }

    if (calc.shouldSwapStrikeAfterBall) {
      const temp = nextStrikerId;
      nextStrikerId = nextNonStrikerId;
      nextNonStrikerId = temp;
    }

    const nextBowlerId = calc.isOverCompleted
      ? selectNextBowler(bowlingPlayers, bowlerId, calc.overNumber)
      : bowlerId;

    const chaseWon =
      activeInnings.inningsNumber === 2 &&
      match.targetRuns !== null &&
      calc.newRuns >= match.targetRuns;

    const inningsEnded = calc.isInningsComplete || chaseWon;

    await tx
      .update(innings)
      .set({
        runs: calc.newRuns,
        wickets: calc.newWickets,
        legalBalls: calc.newLegalBalls,
        extrasTotal: activeInnings.extrasTotal + calc.extraRuns,
        wides: activeInnings.wides + calc.widesDelta,
        noBalls: activeInnings.noBalls + calc.noBallsDelta,
        byes: activeInnings.byes + calc.byesDelta,
        legByes: activeInnings.legByes + calc.legByesDelta,
        strikerId: nextStrikerId,
        nonStrikerId: nextNonStrikerId,
        currentBowlerId: nextBowlerId,
        status: inningsEnded ? 'completed' : 'active',
        updatedAt: new Date(),
      })
      .where(eq(innings.id, activeInnings.id));

    const [delivEvent] = await tx
      .insert(matchEvents)
      .values({
        matchId: params.matchId,
        sequenceNumber: seq,
        eventType: 'delivery',
        payload: {
          deliveryId: insertedDelivery.id,
          inningsNumber: activeInnings.inningsNumber,
          overNumber: calc.overNumber,
          displayBall: calc.displayBall,
          badge: calc.badge,
          totalRuns: calc.totalRuns,
          isWicket: calc.isWicket,
          score: `${calc.newRuns}/${calc.newWickets}`,
          overs: formatOvers(calc.newLegalBalls),
          commentary,
          commentarySource: 'deterministic',
          batterName,
          bowlerName,
        },
      })
      .returning();

    eventsToBroadcast.push({
      id: delivEvent.id,
      matchId: delivEvent.matchId,
      sequenceNumber: delivEvent.sequenceNumber,
      eventType: 'delivery',
      payload: delivEvent.payload,
      createdAt: delivEvent.createdAt.toISOString(),
    });

    // M4: Evaluate predictions when an over completes (or innings terminates early in that over)
    if (calc.isOverCompleted || inningsEnded) {
      const pendingPreds = await tx
        .select()
        .from(predictions)
        .where(
          and(
            eq(predictions.matchId, params.matchId),
            eq(predictions.inningsNumber, activeInnings.inningsNumber),
            eq(predictions.overNumber, calc.overNumber),
            inArray(predictions.status, ['pending', 'locked'])
          )
        );

      if (pendingPreds.length > 0) {
        for (const pred of pendingPreds) {
          const result = evaluatePrediction(
            pred.predictedRuns,
            pred.predictedOutcome as PredictionOutcome,
            overRunsSoFar,
            overWicketsSoFar,
            pred.bucket as PredictionBucket | null
          );
          await tx
            .update(predictions)
            .set({
              status: 'evaluated',
              actualRuns: overRunsSoFar,
              actualWickets: overWicketsSoFar,
              pointsAwarded: result.pointsAwarded,
              isExact: result.isExact,
              isOutcomeCorrect: result.isOutcomeCorrect,
              updatedAt: new Date(),
            })
            .where(eq(predictions.id, pred.id));
        }

        seq += 1;
        const [predEvent] = await tx
          .insert(matchEvents)
          .values({
            matchId: params.matchId,
            sequenceNumber: seq,
            eventType: 'prediction_evaluated',
            payload: {
              inningsNumber: activeInnings.inningsNumber,
              overNumber: calc.overNumber,
              actualRuns: overRunsSoFar,
              actualWickets: overWicketsSoFar,
              evaluatedCount: pendingPreds.length,
            },
          })
          .returning();

        eventsToBroadcast.push({
          id: predEvent.id,
          matchId: predEvent.matchId,
          sequenceNumber: predEvent.sequenceNumber,
          eventType: 'prediction_evaluated',
          payload: predEvent.payload,
          createdAt: predEvent.createdAt.toISOString(),
        });
      }
    }

    // Handle innings transition or match completion
    let nextMatchStatus: MatchStatus = 'live';
    let nextInningsNumber = match.currentInningsNumber;
    let nextTargetRuns = match.targetRuns;
    let resultSummary = match.resultSummary;

    if (inningsEnded && activeInnings.inningsNumber === 1) {
      nextTargetRuns = calc.newRuns + 1;
      nextInningsNumber = 2;
      nextMatchStatus = 'live';

      const secondBatPlayers = bowlingPlayers;
      const secondBowlPlayers = battingPlayers;

      await tx.insert(innings).values({
        matchId: params.matchId,
        inningsNumber: 2,
        battingTeamShort: activeInnings.bowlingTeamShort,
        bowlingTeamShort: activeInnings.battingTeamShort,
        strikerId: secondBatPlayers[0]?.id ?? null,
        nonStrikerId: secondBatPlayers[1]?.id ?? null,
        currentBowlerId: selectOpeningBowler(secondBowlPlayers),
        status: 'active',
      });

      seq += 1;
      const [innEv] = await tx
        .insert(matchEvents)
        .values({
          matchId: params.matchId,
          sequenceNumber: seq,
          eventType: 'innings_change',
          payload: {
            message: `${activeInnings.battingTeamShort} posted ${calc.newRuns}/${calc.newWickets}. Target for ${activeInnings.bowlingTeamShort}: ${nextTargetRuns}.`,
            targetRuns: nextTargetRuns,
            newInningsNumber: 2,
          },
        })
        .returning();

      eventsToBroadcast.push({
        id: innEv.id,
        matchId: innEv.matchId,
        sequenceNumber: innEv.sequenceNumber,
        eventType: 'innings_change',
        payload: innEv.payload,
        createdAt: innEv.createdAt.toISOString(),
      });
    } else if (inningsEnded && activeInnings.inningsNumber === 2) {
      nextMatchStatus = 'completed';
      const target = match.targetRuns ?? calc.newRuns + 1;
      const battingName =
        activeInnings.battingTeamShort === match.teamAShort
          ? match.teamAName
          : match.teamBName;
      const bowlingName =
        activeInnings.bowlingTeamShort === match.teamAShort
          ? match.teamAName
          : match.teamBName;

      if (calc.newRuns >= target) {
        const wktsLeft = Math.max(1, 10 - calc.newWickets);
        resultSummary = `${battingName} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
      } else if (calc.newRuns === target - 1) {
        resultSummary = 'Match tied';
      } else {
        const margin = target - 1 - calc.newRuns;
        resultSummary = `${bowlingName} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }

      seq += 1;
      const [endEv] = await tx
        .insert(matchEvents)
        .values({
          matchId: params.matchId,
          sequenceNumber: seq,
          eventType: 'match_status',
          payload: {
            status: 'completed',
            resultSummary,
          },
        })
        .returning();

      eventsToBroadcast.push({
        id: endEv.id,
        matchId: endEv.matchId,
        sequenceNumber: endEv.sequenceNumber,
        eventType: 'match_status',
        payload: endEv.payload,
        createdAt: endEv.createdAt.toISOString(),
      });
    }

    await tx
      .update(matches)
      .set({
        status: nextMatchStatus,
        currentInningsNumber: nextInningsNumber,
        targetRuns: nextTargetRuns,
        resultSummary,
        lastEventSequence: seq,
        updatedAt: new Date(),
      })
      .where(eq(matches.id, params.matchId));

    // Enqueue non-blocking async AI commentary for EVERY delivery (never blocks score delivery)
    if (params.allowAiCommentary !== false) {
      aiJob = {
        matchTitle: match.title,
        isDemo: match.isDemo,
        displayBall: calc.displayBall,
        overNumber: calc.overNumber,
        batterName,
        bowlerName,
        battingTeamShort: activeInnings.battingTeamShort,
        bowlingTeamShort: activeInnings.bowlingTeamShort,
        deliveryType: calc.deliveryType,
        runsOffBat: calc.runsOffBat,
        extraRuns: calc.extraRuns,
        isWicket: calc.isWicket,
        wicketType: calc.wicketType,
        dismissedName,
        score: calc.newRuns,
        wickets: calc.newWickets,
        targetRuns: match.targetRuns,
        overRuns: overRunsSoFar,
        isOverCompleted: calc.isOverCompleted,
      };
    }
  });

  // Broadcast immediately (non-blocking)
  for (const ev of eventsToBroadcast) {
    broadcastMatchEvent(ev);
  }

  // Non-blocking AI commentary queue (never blocks scoring engine or falsely labels deterministic fallback as AI)
  if (aiJob && createdDeliveryId > 0) {
    enqueueAiCommentary({
      deliveryId: createdDeliveryId,
      matchId: params.matchId,
      job: aiJob,
    });
  }

  return {
    deliveryId: createdDeliveryId,
    sequenceNumber: createdSequenceNumber,
    duplicate: isDuplicate,
  };
}

export async function recordDeliveryWithoutSnapshot(params: RecordDeliveryParams): Promise<{
  deliveryId: number;
  sequenceNumber: number;
  duplicate: boolean;
}> {
  return recordDeliveryCore(params);
}

export async function recordDelivery(params: RecordDeliveryParams): Promise<{
  snapshot: MatchSnapshot;
  deliveryId: number;
  sequenceNumber: number;
  duplicate: boolean;
}> {
  const meta = await recordDeliveryCore(params);
  const snapshot = await getMatchSnapshot(params.matchId);
  return {
    snapshot,
    ...meta,
  };
}

export async function updateMatchStatus(
  matchId: string,
  status: MatchStatus,
  resultSummary?: string | null
): Promise<MatchSnapshot> {
  let evEnvelope: MatchEventEnvelope | null = null;

  await db.transaction(async (tx) => {
    const [m] = await tx
      .select()
      .from(matches)
      .where(eq(matches.id, matchId))
      .for('update');
    if (!m) {
      throw new ServiceError(`Match '${matchId}' not found.`, 404);
    }

    const nextSeq = m.lastEventSequence + 1;
    await tx
      .update(matches)
      .set({
        status,
        resultSummary: resultSummary !== undefined ? resultSummary : m.resultSummary,
        lastEventSequence: nextSeq,
        updatedAt: new Date(),
      })
      .where(eq(matches.id, matchId));

    const [ev] = await tx
      .insert(matchEvents)
      .values({
        matchId,
        sequenceNumber: nextSeq,
        eventType: 'match_status',
        payload: { status, resultSummary: resultSummary ?? m.resultSummary },
      })
      .returning();

    evEnvelope = {
      id: ev.id,
      matchId: ev.matchId,
      sequenceNumber: ev.sequenceNumber,
      eventType: 'match_status',
      payload: ev.payload,
      createdAt: ev.createdAt.toISOString(),
    };
  });

  if (evEnvelope) {
    broadcastMatchEvent(evEnvelope);
  }
  return getMatchSnapshot(matchId);
}

export async function submitPrediction(params: {
  matchId: string;
  userId: number;
  inningsNumber: number;
  overNumber: number;
  bucket?: PredictionBucket;
  predictedRuns?: number;
  predictedOutcome?: PredictionOutcome;
}): Promise<PredictionView> {
  const [match] = await db
    .select()
    .from(matches)
    .where(eq(matches.id, params.matchId))
    .limit(1);

  if (!match) {
    throw new ServiceError(`Match '${params.matchId}' not found.`, 404);
  }
  if (match.status === 'completed') {
    throw new ServiceError('Predictions are closed because this match is completed.', 409);
  }
  if (params.overNumber < 1 || params.overNumber > match.oversLimit) {
    throw new ServiceError(
      `Over number must be between 1 and ${match.oversLimit}.`,
      400
    );
  }
  if (params.inningsNumber < match.currentInningsNumber) {
    throw new ServiceError('That innings has already finished.', 409);
  }

  // Enforce lock if ANY delivery has already been bowled in that over
  const [targetInnings] = await db
    .select({ id: innings.id, legalBalls: innings.legalBalls })
    .from(innings)
    .where(
      and(
        eq(innings.matchId, params.matchId),
        eq(innings.inningsNumber, params.inningsNumber)
      )
    )
    .limit(1);

  if (targetInnings) {
    const existingOverDeliveries = await db
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.inningsId, targetInnings.id),
          eq(deliveries.overNumber, params.overNumber)
        )
      )
      .limit(1);
    const completedOvers = Math.floor(targetInnings.legalBalls / 6);
    if (existingOverDeliveries.length > 0 || params.overNumber <= completedOvers) {
      throw new ServiceError(
        `Predictions for Over ${params.overNumber} are locked because the over has already started.`,
        409
      );
    }
  }

  const existingPred = await db
    .select()
    .from(predictions)
    .where(
      and(
        eq(predictions.matchId, params.matchId),
        eq(predictions.inningsNumber, params.inningsNumber),
        eq(predictions.overNumber, params.overNumber),
        eq(predictions.userId, params.userId)
      )
    )
    .limit(1);

  if (existingPred.length > 0) {
    throw new ServiceError(
      `You have already submitted a prediction for Innings ${params.inningsNumber}, Over ${params.overNumber}.`,
      409
    );
  }

  const effectiveBucket: PredictionBucket =
    params.bucket === '0-5' || params.bucket === '6-10' || params.bucket === '11+'
      ? params.bucket
      : params.predictedOutcome === 'low'
        ? '0-5'
        : params.predictedOutcome === 'medium'
          ? '6-10'
          : params.predictedOutcome === 'high'
            ? '11+'
            : runsToBucket(params.predictedRuns ?? 6);
  const legacyDefaults = bucketToLegacyDefaults(effectiveBucket);
  const predictedRuns = params.predictedRuns ?? legacyDefaults.predictedRuns;
  const predictedOutcome = params.predictedOutcome ?? legacyDefaults.predictedOutcome;

  const [created] = await db
    .insert(predictions)
    .values({
      matchId: params.matchId,
      inningsNumber: params.inningsNumber,
      overNumber: params.overNumber,
      userId: params.userId,
      predictedRuns,
      predictedOutcome,
      bucket: effectiveBucket,
      status: 'pending',
    })
    .returning();

  return {
    id: created.id,
    matchId: created.matchId,
    inningsNumber: created.inningsNumber,
    overNumber: created.overNumber,
    userId: created.userId,
    predictedRuns: created.predictedRuns,
    predictedOutcome: created.predictedOutcome as PredictionOutcome,
    bucket: (created.bucket as PredictionBucket | null) ?? effectiveBucket,
    status: created.status as PredictionView['status'],
    actualRuns: created.actualRuns,
    actualWickets: created.actualWickets,
    pointsAwarded: created.pointsAwarded,
    isExact: created.isExact,
    isOutcomeCorrect: created.isOutcomeCorrect,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function getUserPredictionsForMatch(
  matchId: string,
  userId: number
): Promise<PredictionView[]> {
  const rows = await db
    .select()
    .from(predictions)
    .where(and(eq(predictions.matchId, matchId), eq(predictions.userId, userId)))
    .orderBy(desc(predictions.inningsNumber), desc(predictions.overNumber));

  return rows.map((p) => ({
    id: p.id,
    matchId: p.matchId,
    inningsNumber: p.inningsNumber,
    overNumber: p.overNumber,
    userId: p.userId,
    predictedRuns: p.predictedRuns,
    predictedOutcome: p.predictedOutcome as PredictionOutcome,
    bucket: (p.bucket as PredictionBucket | null) ?? runsToBucket(p.predictedRuns),
    status: p.status as PredictionView['status'],
    actualRuns: p.actualRuns,
    actualWickets: p.actualWickets,
    pointsAwarded: p.pointsAwarded,
    isExact: p.isExact,
    isOutcomeCorrect: p.isOutcomeCorrect,
    createdAt: p.createdAt.toISOString(),
  }));
}

export async function getLeaderboard(matchId?: string): Promise<LeaderboardEntry[]> {
  const whereClause = matchId
    ? and(eq(predictions.status, 'evaluated'), eq(predictions.matchId, matchId))
    : eq(predictions.status, 'evaluated');

  const rows = await db
    .select({
      userId: users.id,
      username: users.username,
      totalPoints: sql<number>`coalesce(sum(${predictions.pointsAwarded}), 0)::int`,
      correctPredictions: sql<number>`coalesce(sum(case when ${predictions.pointsAwarded} > 0 then 1 else 0 end), 0)::int`,
      exactPredictions: sql<number>`coalesce(sum(case when ${predictions.isExact} then 1 else 0 end), 0)::int`,
      totalPredictions: sql<number>`count(${predictions.id})::int`,
    })
    .from(predictions)
    .innerJoin(users, eq(predictions.userId, users.id))
    .where(whereClause)
    .groupBy(users.id, users.username)
    .orderBy(
      desc(sql`coalesce(sum(${predictions.pointsAwarded}), 0)`),
      desc(sql`coalesce(sum(case when ${predictions.isExact} then 1 else 0 end), 0)`),
      asc(users.username)
    )
    .limit(50);

  return rows.map((r, index) => ({
    rank: index + 1,
    userId: r.userId,
    username: r.username,
    totalPoints: Number(r.totalPoints),
    correctPredictions: Number(r.correctPredictions),
    exactPredictions: Number(r.exactPredictions),
    totalPredictions: Number(r.totalPredictions),
  }));
}
