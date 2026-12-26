export type UserRole = 'fan' | 'admin';

export type MatchFormat = 'T10' | 'T20' | 'ODI';
export type MatchStatus = 'upcoming' | 'live' | 'innings_break' | 'completed';
export type DeliveryType = 'normal' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped' | 'hit_wicket';
export type PredictionOutcome = 'low' | 'medium' | 'high' | 'wicket';
export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'pending' | 'locked' | 'evaluated';
export type CommentarySource = 'ai' | 'deterministic';
export type ModerationSource = 'ai' | 'fallback_rules';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  username: string;
  role: UserRole;
  createdAt?: string;
}

export interface PlayerRecord {
  id: number;
  matchId: string;
  name: string;
  teamShort: string;
  role: string;
  battingOrder: number;
}

export interface MatchSummary {
  id: string;
  title: string;
  format: MatchFormat;
  oversLimit: number;
  venue: string;
  status: MatchStatus;
  isDemo: boolean;
  teamAName: string;
  teamAShort: string;
  teamAColor: string;
  teamBName: string;
  teamBShort: string;
  teamBColor: string;
  tossWinner: string;
  tossDecision: string;
  currentInningsNumber: number;
  targetRuns: number | null;
  resultSummary: string | null;
  lastEventSequence: number;
  innings: Array<{
    inningsNumber: number;
    battingTeamShort: string;
    bowlingTeamShort: string;
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: string;
    status: string;
  }>;
  updatedAt: string;
}

export interface BatterStats {
  playerId: number;
  name: string;
  teamShort: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: string;
  isOut: boolean;
  dismissalText: string;
  isStriker: boolean;
  isNonStriker: boolean;
}

export interface BowlerStats {
  playerId: number;
  name: string;
  teamShort: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  economy: string;
  isCurrent: boolean;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batterName: string;
  wicketType: string;
}

export interface DeliveryView {
  id: number;
  matchId: string;
  inningsId: number;
  inningsNumber: number;
  sequenceNumber: number;
  overNumber: number;
  ballInOver: number;
  displayBall: string;
  deliveryType: DeliveryType;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: number | null;
  dismissedPlayerName: string | null;
  batterId: number | null;
  batterName: string;
  bowlerId: number | null;
  bowlerName: string;
  badge: string;
  commentary: string;
  commentarySource: CommentarySource;
  createdAt: string;
}

export interface OverSummary {
  overNumber: number;
  inningsNumber: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  isComplete: boolean;
  bowlerName: string;
  balls: DeliveryView[];
}

export interface InningsSnapshot {
  id: number;
  inningsNumber: number;
  battingTeamShort: string;
  battingTeamName: string;
  bowlingTeamShort: string;
  bowlingTeamName: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: string;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  striker: BatterStats | null;
  nonStriker: BatterStats | null;
  currentBowler: BowlerStats | null;
  battingCard: BatterStats[];
  bowlingCard: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  overSummaries: OverSummary[];
  recentDeliveries: DeliveryView[];
  status: string;
}

export interface MatchSnapshot {
  match: Omit<MatchSummary, 'innings'>;
  currentInnings: InningsSnapshot | null;
  inningsList: InningsSnapshot[];
  players: PlayerRecord[];
  requiredRuns: number | null;
  remainingBalls: number | null;
  requiredRunRate: string | null;
  currentOverNumber: number;
  currentOverLegalBalls: number;
  nextPredictableOver: {
    inningsNumber: number;
    overNumber: number;
  } | null;
  topScorer: {
    name: string;
    teamShort: string;
    runs: number;
    balls: number;
  } | null;
  topWicketTaker: {
    name: string;
    teamShort: string;
    wickets: number;
    runsConceded: number;
    overs: string;
  } | null;
  lastEventSequence: number;
}

export interface PredictionView {
  id: number;
  matchId: string;
  inningsNumber: number;
  overNumber: number;
  userId: number;
  username?: string;
  predictedRuns: number;
  predictedOutcome: PredictionOutcome;
  bucket?: PredictionBucket | null;
  status: PredictionStatus;
  actualRuns: number | null;
  actualWickets: number | null;
  pointsAwarded: number;
  isExact: boolean;
  isOutcomeCorrect: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: number;
  username: string;
  totalPoints: number;
  correctPredictions: number;
  exactPredictions: number;
  totalPredictions: number;
}

export interface ChatMessageView {
  id: number;
  matchId: string;
  userId: number;
  username: string;
  content: string;
  moderationSource: ModerationSource;
  createdAt: string;
}

export interface MatchEventEnvelope {
  id?: number;
  matchId: string;
  sequenceNumber: number;
  eventType:
    | 'delivery'
    | 'commentary_updated'
    | 'prediction_evaluated'
    | 'innings_change'
    | 'match_status'
    | 'chat_message'
    | 'demo_reset';
  payload: Record<string, unknown>;
  createdAt: string;
}
