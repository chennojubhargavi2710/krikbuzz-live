import { Router, type Response } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { chatMessages, deliveries, matchEvents, matches, users } from '../db/schema.ts';
import {
  authenticateEmailPasswordUser,
  createEmailPasswordUser,
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from './auth.ts';
import {
  ServiceError,
  createMatchRecord,
  getLeaderboard,
  getMatchSnapshot,
  getUserPredictionsForMatch,
  listMatches,
  recordDelivery,
  resetDemoMatch,
  submitPrediction,
  updateMatchStatus,
} from './matchService.ts';
import { answerMatchQuestion, moderateChatMessage } from './aiService.ts';
import { broadcastMatchEvent } from './socket.ts';
import type { ChatMessageView, MatchEventEnvelope, MatchFormat, MatchStatus } from '../shared/types.ts';

export const apiRouter = Router();

// Server-side sliding window rate limiter: MAX 5 messages per 10 seconds per user (M5)
const CHAT_RATE_LIMIT = 5;
const CHAT_WINDOW_MS = 10_000;
const chatBuckets = new Map<number, number[]>();

function checkChatRateLimit(userId: number): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const recent = (chatBuckets.get(userId) ?? []).filter((ts) => now - ts < CHAT_WINDOW_MS);
  if (recent.length >= CHAT_RATE_LIMIT) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((CHAT_WINDOW_MS - (now - oldest)) / 1000));
    chatBuckets.set(userId, recent);
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(now);
  chatBuckets.set(userId, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

function handleError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof ServiceError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof z.ZodError) {
    res.status(400).json({
      error: error.issues[0]?.message ?? 'Invalid request payload.',
      details: error.issues,
    });
    return;
  }
  console.error(fallbackMessage, error);
  res.status(500).json({ error: fallbackMessage });
}

// ---------- Health ----------
apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', ok: true, service: 'krikbuzz-live' });
});

// ---------- M1: Authentication & Profile ----------
apiRouter.post('/auth/signup', async (req, res) => {
  try {
    const body = z
      .object({
        email: z.string().trim().email('Please provide a valid email address.'),
        password: z
          .string()
          .min(8, 'Password must be at least 8 characters.')
          .max(128, 'Password must be 128 characters or fewer.'),
        name: z
          .string()
          .trim()
          .min(2, 'Name must be at least 2 characters.')
          .max(60, 'Name must be 60 characters or fewer.'),
      })
      .parse(req.body);

    const { user, token } = await createEmailPasswordUser(body);
    res.status(201).json({ user, token });
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 409) {
      res.status(409).json({ error: (error as Error).message });
      return;
    }
    handleError(res, error, 'Failed to create fan account.');
  }
});

apiRouter.post('/auth/login', async (req, res) => {
  try {
    const body = z
      .object({
        email: z.string().trim().email('Please provide a valid email address.'),
        password: z.string().min(1, 'Password is required.').max(128),
      })
      .parse(req.body);

    const result = await authenticateEmailPasswordUser(body);
    if (!result) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    res.json({ user: result.user, token: result.token });
  } catch (error) {
    handleError(res, error, 'Failed to sign in.');
  }
});

apiRouter.get('/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.dbUser });
});

apiRouter.post('/auth/sync', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.dbUser });
});

apiRouter.patch('/auth/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = z
      .object({
        username: z
          .string()
          .trim()
          .min(3, 'Username must be at least 3 characters.')
          .max(24, 'Username must be at most 24 characters.')
          .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores.'),
      })
      .parse(req.body);

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, body.username.toLowerCase()))
      .limit(1);

    if (existing[0] && existing[0].id !== req.dbUser!.id) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ username: body.username.toLowerCase(), updatedAt: new Date() })
      .where(eq(users.id, req.dbUser!.id))
      .returning();

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        username: updated.username,
        role: updated.role,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (error) {
    handleError(res, error, 'Failed to update profile.');
  }
});

// ---------- M2: Matches, Score, Deliveries, Commentary ----------
apiRouter.get('/matches', async (_req, res) => {
  try {
    const list = await listMatches();
    res.json({ matches: list });
  } catch (error) {
    handleError(res, error, 'Failed to load matches.');
  }
});

apiRouter.get('/matches/:matchId', async (req, res) => {
  try {
    const snapshot = await getMatchSnapshot(req.params.matchId);
    res.json(snapshot);
  } catch (error) {
    handleError(res, error, 'Failed to load match details.');
  }
});

apiRouter.get('/matches/:matchId/score', async (req, res) => {
  try {
    const snapshot = await getMatchSnapshot(req.params.matchId);
    res.json({
      matchId: snapshot.match.id,
      status: snapshot.match.status,
      isDemo: snapshot.match.isDemo,
      currentInnings: snapshot.currentInnings,
      targetRuns: snapshot.match.targetRuns,
      requiredRuns: snapshot.requiredRuns,
      remainingBalls: snapshot.remainingBalls,
      requiredRunRate: snapshot.requiredRunRate,
      resultSummary: snapshot.match.resultSummary,
      lastEventSequence: snapshot.lastEventSequence,
    });
  } catch (error) {
    handleError(res, error, 'Failed to compute match score.');
  }
});

apiRouter.get('/matches/:matchId/deliveries', async (req, res) => {
  try {
    const snapshot = await getMatchSnapshot(req.params.matchId);
    const list = snapshot.inningsList.flatMap((i) =>
      i.overSummaries.flatMap((o) => o.balls)
    );
    list.sort((a, b) => b.sequenceNumber - a.sequenceNumber);
    res.json({ deliveries: list, lastEventSequence: snapshot.lastEventSequence });
  } catch (error) {
    handleError(res, error, 'Failed to load deliveries.');
  }
});

// Assignment contract: GET /api/matches/:id/balls?since=<seq>
apiRouter.get('/matches/:matchId/balls', async (req, res) => {
  try {
    const [matchRow] = await db
      .select({ id: matches.id, lastEventSequence: matches.lastEventSequence })
      .from(matches)
      .where(eq(matches.id, req.params.matchId))
      .limit(1);
    if (!matchRow) {
      res.status(404).json({ error: `Match '${req.params.matchId}' not found.` });
      return;
    }

    const sinceRaw = Number(req.query.since ?? 0);
    const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;

    const rows = await db
      .select()
      .from(deliveries)
      .where(
        and(
          eq(deliveries.matchId, req.params.matchId),
          gt(deliveries.sequenceNumber, since)
        )
      )
      .orderBy(asc(deliveries.sequenceNumber))
      .limit(500);

    const balls = rows.map((r) => ({
      type: 'ball' as const,
      seq: r.sequenceNumber,
      sequenceNumber: r.sequenceNumber,
      id: r.id,
      matchId: r.matchId,
      inningsId: r.inningsId,
      overNumber: r.overNumber,
      ballInOver: r.ballInOver,
      displayBall: r.displayBall,
      deliveryType: r.deliveryType,
      runsOffBat: r.runsOffBat,
      extraRuns: r.extraRuns,
      totalRuns: r.totalRuns,
      isLegal: r.isLegal,
      isWicket: r.isWicket,
      wicketType: r.wicketType,
      commentary: r.commentary,
      commentarySource: r.commentarySource,
      createdAt: r.createdAt.toISOString(),
    }));

    res.json({
      matchId: req.params.matchId,
      since,
      balls,
      lastEventSequence: matchRow.lastEventSequence,
    });
  } catch (error) {
    handleError(res, error, 'Failed to load balls.');
  }
});

apiRouter.get('/matches/:matchId/commentary', async (req, res) => {
  try {
    const snapshot = await getMatchSnapshot(req.params.matchId);
    const items = snapshot.inningsList.flatMap((i) =>
      i.overSummaries.flatMap((o) => o.balls)
    );
    items.sort((a, b) => b.sequenceNumber - a.sequenceNumber);
    res.json({ commentary: items, lastEventSequence: snapshot.lastEventSequence });
  } catch (error) {
    handleError(res, error, 'Failed to load commentary.');
  }
});

// Ordered event replay endpoint (HTTP companion to Socket.IO match:sync)
apiRouter.get('/matches/:matchId/events', async (req, res) => {
  try {
    const sinceRaw = Number(req.query.since ?? 0);
    const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;
    const rows = await db
      .select()
      .from(matchEvents)
      .where(
        and(
          eq(matchEvents.matchId, req.params.matchId),
          gt(matchEvents.sequenceNumber, since)
        )
      )
      .orderBy(asc(matchEvents.sequenceNumber))
      .limit(200);

    const events: MatchEventEnvelope[] = rows.map((r) => ({
      id: r.id,
      matchId: r.matchId,
      sequenceNumber: r.sequenceNumber,
      eventType: r.eventType as MatchEventEnvelope['eventType'],
      payload: r.payload,
      createdAt: r.createdAt.toISOString(),
    }));
    res.json({ events, since });
  } catch (error) {
    handleError(res, error, 'Failed to replay match events.');
  }
});

// ---------- M4: Predictions & Leaderboard ----------
apiRouter.get('/matches/:matchId/predictions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const list = await getUserPredictionsForMatch(req.params.matchId, req.dbUser!.id);
    res.json({ predictions: list });
  } catch (error) {
    handleError(res, error, 'Failed to load predictions.');
  }
});

apiRouter.post('/matches/:matchId/predictions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const contractSchema = z.object({
      innings: z.number().int().min(1).max(2),
      over: z.number().int().min(1).max(50),
      bucket: z.enum(['0-5', '6-10', '11+']),
    });
    const legacySchema = z.object({
      inningsNumber: z.number().int().min(1).max(2),
      overNumber: z.number().int().min(1).max(50),
      bucket: z.enum(['0-5', '6-10', '11+']).optional(),
      predictedRuns: z.number().int().min(0).max(36).optional(),
      predictedOutcome: z.enum(['low', 'medium', 'high', 'wicket']).optional(),
    });

    const contractParsed = contractSchema.safeParse(req.body);
    let prediction;
    if (contractParsed.success) {
      prediction = await submitPrediction({
        matchId: req.params.matchId,
        userId: req.dbUser!.id,
        inningsNumber: contractParsed.data.innings,
        overNumber: contractParsed.data.over,
        bucket: contractParsed.data.bucket,
      });
    } else {
      const legacy = legacySchema.parse(req.body);
      prediction = await submitPrediction({
        matchId: req.params.matchId,
        userId: req.dbUser!.id,
        inningsNumber: legacy.inningsNumber,
        overNumber: legacy.overNumber,
        bucket: legacy.bucket,
        predictedRuns: legacy.predictedRuns,
        predictedOutcome: legacy.predictedOutcome,
      });
    }

    res.status(201).json({ prediction });
  } catch (error) {
    handleError(res, error, 'Failed to submit prediction.');
  }
});

// Assignment contract: GET /api/matches/:id/leaderboard
apiRouter.get('/matches/:matchId/leaderboard', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const [matchRow] = await db
      .select({ id: matches.id })
      .from(matches)
      .where(eq(matches.id, req.params.matchId))
      .limit(1);
    if (!matchRow) {
      res.status(404).json({ error: `Match '${req.params.matchId}' not found.` });
      return;
    }
    const entries = await getLeaderboard(req.params.matchId);
    const currentUserEntry = req.dbUser
      ? entries.find((e) => e.userId === req.dbUser!.id) ?? null
      : null;
    res.json({ leaderboard: entries, currentUser: currentUserEntry });
  } catch (error) {
    handleError(res, error, 'Failed to load match leaderboard.');
  }
});

apiRouter.get('/leaderboard', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const matchId =
      typeof req.query.matchId === 'string' && req.query.matchId.trim()
        ? req.query.matchId.trim()
        : undefined;
    const entries = await getLeaderboard(matchId);
    const currentUserEntry = req.dbUser
      ? entries.find((e) => e.userId === req.dbUser!.id) ?? null
      : null;
    res.json({ leaderboard: entries, currentUser: currentUserEntry });
  } catch (error) {
    handleError(res, error, 'Failed to load leaderboard.');
  }
});

// ---------- M5: Live Fan Chat & AI Moderation ----------
apiRouter.get('/matches/:matchId/chat', async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.matchId, req.params.matchId))
      .orderBy(desc(chatMessages.createdAt))
      .limit(80);

    const messages: ChatMessageView[] = rows.reverse().map((m) => ({
      id: m.id,
      matchId: m.matchId,
      userId: m.userId,
      username: m.username,
      content: m.content,
      moderationSource: m.moderationSource as ChatMessageView['moderationSource'],
      createdAt: m.createdAt.toISOString(),
    }));
    res.json({ messages });
  } catch (error) {
    handleError(res, error, 'Failed to load fan chat.');
  }
});

apiRouter.post('/matches/:matchId/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        content: z.string().trim().min(1).max(300).optional(),
        text: z.string().trim().min(1).max(300).optional(),
      })
      .parse(req.body);
    const messageText = parsed.content ?? parsed.text;
    if (!messageText) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }
    const body = { content: messageText };

    // Ensure match exists
    const [matchRow] = await db
      .select({ id: matches.id, lastEventSequence: matches.lastEventSequence })
      .from(matches)
      .where(eq(matches.id, req.params.matchId))
      .limit(1);
    if (!matchRow) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    // Strict server-side rate limit: 5 messages per 10 seconds per user
    const rate = checkChatRateLimit(req.dbUser!.id);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Please wait ${rate.retryAfterSeconds}s.`,
        retryAfterSeconds: rate.retryAfterSeconds,
      });
      return;
    }

    // Moderate BEFORE storing or broadcasting
    const moderation = await moderateChatMessage(body.content);
    if (!moderation.allowed) {
      res.status(422).json({
        error: moderation.reason || 'Message rejected by chat moderation.',
        category: moderation.category,
        moderationSource: moderation.moderationSource,
      });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(chatMessages)
        .values({
          matchId: req.params.matchId,
          userId: req.dbUser!.id,
          username: req.dbUser!.username,
          content: body.content,
          moderationSource: moderation.moderationSource,
        })
        .returning();

      const [lockedMatch] = await tx
        .select({ lastEventSequence: matches.lastEventSequence })
        .from(matches)
        .where(eq(matches.id, req.params.matchId))
        .for('update');

      const nextSeq = (lockedMatch?.lastEventSequence ?? 0) + 1;
      await tx
        .update(matches)
        .set({ lastEventSequence: nextSeq, updatedAt: new Date() })
        .where(eq(matches.id, req.params.matchId));

      const chatView: ChatMessageView = {
        id: inserted.id,
        matchId: inserted.matchId,
        userId: inserted.userId,
        username: inserted.username,
        content: inserted.content,
        moderationSource: inserted.moderationSource as ChatMessageView['moderationSource'],
        createdAt: inserted.createdAt.toISOString(),
      };

      const [ev] = await tx
        .insert(matchEvents)
        .values({
          matchId: req.params.matchId,
          sequenceNumber: nextSeq,
          eventType: 'chat_message',
          payload: chatView as unknown as Record<string, unknown>,
        })
        .returning();

      return {
        chatView,
        event: {
          id: ev.id,
          matchId: ev.matchId,
          sequenceNumber: ev.sequenceNumber,
          eventType: 'chat_message' as const,
          payload: ev.payload,
          createdAt: ev.createdAt.toISOString(),
        },
      };
    });

    broadcastMatchEvent(result.event);
    res.status(201).json({ message: result.chatView });
  } catch (error) {
    handleError(res, error, 'Failed to send chat message.');
  }
});

// ---------- M6: Ask the Match AI & AI Commentary ----------
apiRouter.post('/matches/:matchId/ask', async (req, res) => {
  try {
    const body = z
      .object({
        question: z
          .string()
          .trim()
          .min(2, 'Please enter a cricket question.')
          .max(400, 'Question must be under 400 characters.'),
      })
      .parse(req.body);

    const snapshot = await getMatchSnapshot(req.params.matchId);
    const result = await answerMatchQuestion(body.question, snapshot);
    res.json(result);
  } catch (error) {
    handleError(res, error, 'Failed to answer match question.');
  }
});

apiRouter.get('/matches/:matchId/ai-commentary', async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(deliveries)
      .where(eq(deliveries.matchId, req.params.matchId))
      .orderBy(desc(deliveries.sequenceNumber))
      .limit(50);

    res.json({
      items: rows.map((r) => ({
        deliveryId: r.id,
        displayBall: r.displayBall,
        overNumber: r.overNumber,
        commentary: r.commentary,
        commentarySource: r.commentarySource,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    handleError(res, error, 'Failed to load AI commentary.');
  }
});

// Assignment contract: POST /api/matches/:id/simulate (strictly Admin-only)
apiRouter.post('/matches/:matchId/simulate', requireAuth, requireAdmin, async (req, res) => {
  try {
    const body = z
      .object({
        deliveryType: z.enum(['normal', 'wide', 'no_ball', 'bye', 'leg_bye']).optional(),
        runs: z.number().int().min(0).max(7).optional(),
        isWicket: z.boolean().optional(),
        wicketType: z
          .enum(['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket'])
          .nullable()
          .optional(),
        dismissedRole: z.enum(['striker', 'non_striker']).optional(),
        clientEventId: z.string().trim().max(120).optional(),
      })
      .parse(req.body ?? {});

    const deliveryType = body.deliveryType ?? 'normal';
    const runs = body.runs ?? Math.floor(Math.random() * 7);
    const isWicket = body.isWicket ?? false;

    const result = await recordDelivery({
      matchId: req.params.matchId,
      deliveryType,
      runs: runs === 5 ? 4 : runs,
      isWicket,
      wicketType: body.wicketType ?? (isWicket ? 'caught' : null),
      dismissedRole: body.dismissedRole ?? 'striker',
      clientEventId: body.clientEventId,
      allowAiCommentary: true,
    });

    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (error) {
    handleError(res, error, 'Failed to simulate delivery.');
  }
});

// ---------- M1 Admin Endpoints (Server-Enforced RBAC) ----------
apiRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [allMatches, allUsers] = await Promise.all([
      listMatches(),
      db
        .select({
          id: users.id,
          username: users.username,
          email: users.email,
          role: users.role,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt))
        .limit(100),
    ]);
    res.json({
      matches: allMatches,
      users: allUsers.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() })),
    });
  } catch (error) {
    handleError(res, error, 'Failed to load admin overview.');
  }
});

apiRouter.post('/admin/matches', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const body = z
      .object({
        id: z
          .string()
          .trim()
          .min(2)
          .max(48)
          .regex(/^[a-z0-9-]+$/, 'Match ID may only contain lowercase letters, numbers, and hyphens.'),
        title: z.string().trim().min(3).max(120),
        format: z.enum(['T10', 'T20', 'ODI']).default('T20'),
        oversLimit: z.number().int().min(1).max(50).optional(),
        venue: z.string().trim().min(2).max(100),
        teamAName: z.string().trim().min(2).max(50),
        teamAShort: z.string().trim().min(2).max(5).transform((s) => s.toUpperCase()),
        teamAColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        teamBName: z.string().trim().min(2).max(50),
        teamBShort: z.string().trim().min(2).max(5).transform((s) => s.toUpperCase()),
        teamBColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        status: z.enum(['upcoming', 'live', 'innings_break', 'completed']).optional(),
        tossDecision: z.enum(['bat', 'bowl']).optional(),
      })
      .parse(req.body);

    const defaultOvers = body.format === 'T10' ? 10 : body.format === 'ODI' ? 50 : 20;
    const snapshot = await createMatchRecord({
      id: body.id,
      title: body.title,
      format: body.format as MatchFormat,
      oversLimit: body.oversLimit ?? defaultOvers,
      venue: body.venue,
      status: (body.status ?? 'live') as MatchStatus,
      teamAName: body.teamAName,
      teamAShort: body.teamAShort,
      teamAColor: body.teamAColor,
      teamBName: body.teamBName,
      teamBShort: body.teamBShort,
      teamBColor: body.teamBColor,
      tossWinner: body.teamAShort,
      tossDecision: body.tossDecision ?? 'bat',
      createdByUserId: req.dbUser!.id,
    });

    res.status(201).json(snapshot);
  } catch (error) {
    handleError(res, error, 'Failed to create match.');
  }
});

apiRouter.patch('/admin/matches/:matchId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const body = z
      .object({
        status: z.enum(['upcoming', 'live', 'innings_break', 'completed']),
        resultSummary: z.string().trim().max(160).nullable().optional(),
      })
      .parse(req.body);

    const snapshot = await updateMatchStatus(
      req.params.matchId,
      body.status as MatchStatus,
      body.resultSummary
    );
    res.json(snapshot);
  } catch (error) {
    handleError(res, error, 'Failed to update match status.');
  }
});

apiRouter.post('/admin/matches/:matchId/deliveries', requireAuth, requireAdmin, async (req, res) => {
  try {
    const body = z
      .object({
        deliveryType: z.enum(['normal', 'wide', 'no_ball', 'bye', 'leg_bye']).default('normal'),
        runs: z.number().int().min(0).max(7).default(0),
        isWicket: z.boolean().default(false),
        wicketType: z
          .enum(['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket'])
          .nullable()
          .optional(),
        dismissedRole: z.enum(['striker', 'non_striker']).optional(),
        clientEventId: z.string().trim().max(120).optional(),
      })
      .parse(req.body);

    const result = await recordDelivery({
      matchId: req.params.matchId,
      deliveryType: body.deliveryType,
      runs: body.runs,
      isWicket: body.isWicket,
      wicketType: body.wicketType ?? null,
      dismissedRole: body.dismissedRole ?? 'striker',
      clientEventId: body.clientEventId,
      allowAiCommentary: true,
    });

    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (error) {
    handleError(res, error, 'Failed to record delivery.');
  }
});

apiRouter.post('/admin/demo/reset', requireAuth, requireAdmin, async (_req, res) => {
  try {
    await resetDemoMatch();
    const snapshot = await getMatchSnapshot('demo');
    res.json(snapshot);
  } catch (error) {
    handleError(res, error, 'Failed to reset demo match.');
  }
});

apiRouter.patch('/admin/users/:userId/role', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.userId);
    if (!Number.isInteger(targetId) || targetId < 1) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const body = z.object({ role: z.enum(['fan', 'admin']) }).parse(req.body);
    if (targetId === req.dbUser!.id && body.role !== 'admin') {
      res.status(400).json({ error: 'You cannot remove your own admin role.' });
      return;
    }
    const [updated] = await db
      .update(users)
      .set({ role: body.role, updatedAt: new Date() })
      .where(eq(users.id, targetId))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({
      user: {
        id: updated.id,
        username: updated.username,
        email: updated.email,
        role: updated.role,
      },
    });
  } catch (error) {
    handleError(res, error, 'Failed to update user role.');
  }
});
