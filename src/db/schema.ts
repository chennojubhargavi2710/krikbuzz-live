import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    username: text('username').notNull().unique(),
    role: text('role').notNull().default('fan'), // 'fan' | 'admin'
    passwordHash: text('password_hash'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email)]
);

export const matches = pgTable(
  'matches',
  {
    id: text('id').primaryKey(), // exact 'demo' for always-live simulated match
    title: text('title').notNull(),
    format: text('format').notNull().default('T20'), // 'T20' | 'T10' | 'ODI'
    oversLimit: integer('overs_limit').notNull().default(20),
    venue: text('venue').notNull(),
    status: text('status').notNull().default('upcoming'), // 'upcoming' | 'live' | 'innings_break' | 'completed'
    isDemo: boolean('is_demo').notNull().default(false),
    teamAName: text('team_a_name').notNull(),
    teamAShort: text('team_a_short').notNull(),
    teamAColor: text('team_a_color').notNull().default('#059669'),
    teamBName: text('team_b_name').notNull(),
    teamBShort: text('team_b_short').notNull(),
    teamBColor: text('team_b_color').notNull().default('#1d4ed8'),
    tossWinner: text('toss_winner').notNull().default(''),
    tossDecision: text('toss_decision').notNull().default('bat'), // 'bat' | 'bowl'
    currentInningsNumber: integer('current_innings_number').notNull().default(1),
    targetRuns: integer('target_runs'),
    resultSummary: text('result_summary'),
    lastEventSequence: integer('last_event_sequence').notNull().default(0),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('matches_status_idx').on(table.status)]
);

export const players = pgTable(
  'players',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    teamShort: text('team_short').notNull(),
    role: text('role').notNull().default('all_rounder'), // 'batter' | 'bowler' | 'all_rounder' | 'wicket_keeper'
    battingOrder: integer('batting_order').notNull(),
  },
  (table) => [
    uniqueIndex('players_match_team_name_uq').on(table.matchId, table.teamShort, table.name),
    index('players_match_team_idx').on(table.matchId, table.teamShort),
  ]
);

export const innings = pgTable(
  'innings',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    inningsNumber: integer('innings_number').notNull(), // 1 or 2
    battingTeamShort: text('batting_team_short').notNull(),
    bowlingTeamShort: text('bowling_team_short').notNull(),
    runs: integer('runs').notNull().default(0),
    wickets: integer('wickets').notNull().default(0),
    legalBalls: integer('legal_balls').notNull().default(0),
    extrasTotal: integer('extras_total').notNull().default(0),
    wides: integer('wides').notNull().default(0),
    noBalls: integer('no_balls').notNull().default(0),
    byes: integer('byes').notNull().default(0),
    legByes: integer('leg_byes').notNull().default(0),
    strikerId: integer('striker_id').references(() => players.id, { onDelete: 'set null' }),
    nonStrikerId: integer('non_striker_id').references(() => players.id, { onDelete: 'set null' }),
    currentBowlerId: integer('current_bowler_id').references(() => players.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('active'), // 'active' | 'completed'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('innings_match_number_uq').on(table.matchId, table.inningsNumber)]
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    inningsId: integer('innings_id')
      .notNull()
      .references(() => innings.id, { onDelete: 'cascade' }),
    sequenceNumber: integer('sequence_number').notNull(),
    clientEventId: text('client_event_id'),
    overNumber: integer('over_number').notNull(), // 1-indexed over number
    ballInOver: integer('ball_in_over').notNull(), // 1..6 legal ball slot (or current legal+1 on extra)
    displayBall: text('display_ball').notNull(), // e.g. '0.1', '0.2', '1.0'
    deliveryType: text('delivery_type').notNull().default('normal'), // 'normal' | 'wide' | 'no_ball' | 'bye' | 'leg_bye'
    runsOffBat: integer('runs_off_bat').notNull().default(0),
    extraRuns: integer('extra_runs').notNull().default(0),
    totalRuns: integer('total_runs').notNull().default(0),
    isLegal: boolean('is_legal').notNull().default(true),
    isWicket: boolean('is_wicket').notNull().default(false),
    wicketType: text('wicket_type'), // 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped' | 'hit_wicket'
    dismissedPlayerId: integer('dismissed_player_id').references(() => players.id, {
      onDelete: 'set null',
    }),
    batterId: integer('batter_id').references(() => players.id, { onDelete: 'set null' }),
    nonStrikerId: integer('non_striker_id').references(() => players.id, { onDelete: 'set null' }),
    bowlerId: integer('bowler_id').references(() => players.id, { onDelete: 'set null' }),
    commentary: text('commentary').notNull().default(''),
    commentarySource: text('commentary_source').notNull().default('deterministic'), // 'ai' | 'deterministic'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('deliveries_match_seq_uq').on(table.matchId, table.sequenceNumber),
    uniqueIndex('deliveries_match_client_event_uq').on(table.matchId, table.clientEventId),
    index('deliveries_innings_over_idx').on(table.inningsId, table.overNumber),
  ]
);

export const matchEvents = pgTable(
  'match_events',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    sequenceNumber: integer('sequence_number').notNull(),
    eventType: text('event_type').notNull(), // 'delivery' | 'commentary_updated' | 'prediction_evaluated' | 'innings_change' | 'match_status' | 'chat_message' | 'demo_reset'
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('match_events_match_seq_uq').on(table.matchId, table.sequenceNumber),
    index('match_events_match_idx').on(table.matchId),
  ]
);

export const predictions = pgTable(
  'predictions',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    inningsNumber: integer('innings_number').notNull(),
    overNumber: integer('over_number').notNull(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    predictedRuns: integer('predicted_runs').notNull(),
    predictedOutcome: text('predicted_outcome').notNull(), // 'low' | 'medium' | 'high' | 'wicket'
    bucket: text('bucket'), // '0-5' | '6-10' | '11+'
    status: text('status').notNull().default('pending'), // 'pending' | 'locked' | 'evaluated'
    actualRuns: integer('actual_runs'),
    actualWickets: integer('actual_wickets'),
    pointsAwarded: integer('points_awarded').notNull().default(0),
    isExact: boolean('is_exact').notNull().default(false),
    isOutcomeCorrect: boolean('is_outcome_correct').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('predictions_user_over_uq').on(
      table.matchId,
      table.inningsNumber,
      table.overNumber,
      table.userId
    ),
    index('predictions_user_idx').on(table.userId),
    index('predictions_match_over_idx').on(table.matchId, table.inningsNumber, table.overNumber),
  ]
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    username: text('username').notNull(),
    content: text('content').notNull(),
    moderationSource: text('moderation_source').notNull().default('ai'), // 'ai' | 'fallback_rules'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('chat_messages_match_created_idx').on(table.matchId, table.createdAt)]
);

export const simulatorLocks = pgTable('simulator_locks', {
  matchId: text('match_id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  lockedUntil: timestamp('locked_until').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
