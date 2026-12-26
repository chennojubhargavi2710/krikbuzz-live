import { authFetch, getAuthToken } from './session.ts';
import type {
  AuthUser,
  ChatMessageView,
  DeliveryType,
  LeaderboardEntry,
  MatchFormat,
  MatchSnapshot,
  MatchStatus,
  MatchSummary,
  PredictionBucket,
  PredictionOutcome,
  PredictionView,
  WicketType,
} from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;
  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (!res.ok) {
    const msg =
      typeof payload.error === 'string'
        ? payload.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status, payload);
  }
  return payload as T;
}

export const api = {
  async signup(payload: {
    email: string;
    password: string;
    name: string;
  }): Promise<{ user: AuthUser; token: string }> {
    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonResponse(res);
  },

  async login(payload: {
    email: string;
    password: string;
  }): Promise<{ user: AuthUser; token: string }> {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonResponse(res);
  },

  async getMe(): Promise<{ user: AuthUser }> {
    const res = await authFetch('/api/auth/me');
    return parseJsonResponse(res);
  },

  async updateProfile(username: string): Promise<{ user: AuthUser }> {
    const res = await authFetch('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ username }),
    });
    return parseJsonResponse(res);
  },

  async listMatches(): Promise<{ matches: MatchSummary[] }> {
    const res = await fetch('/api/matches');
    return parseJsonResponse(res);
  },

  async getMatch(matchId: string): Promise<MatchSnapshot> {
    const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}`);
    return parseJsonResponse(res);
  },

  async getPredictions(matchId: string): Promise<{ predictions: PredictionView[] }> {
    const res = await authFetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`);
    return parseJsonResponse(res);
  },

  async submitPrediction(
    matchId: string,
    payload:
      | { innings: number; over: number; bucket: PredictionBucket }
      | {
          inningsNumber: number;
          overNumber: number;
          bucket?: PredictionBucket;
          predictedRuns?: number;
          predictedOutcome?: PredictionOutcome;
        }
  ): Promise<{ prediction: PredictionView }> {
    const res = await authFetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJsonResponse(res);
  },

  async getLeaderboard(matchId?: string): Promise<{
    leaderboard: LeaderboardEntry[];
    currentUser: LeaderboardEntry | null;
  }> {
    const url = matchId
      ? `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
      : '/api/leaderboard';
    const headers = new Headers();
    try {
      const token = await getAuthToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch {
      // Proceed unauthenticated if token refresh fails
    }
    const res = await fetch(url, { headers });
    return parseJsonResponse(res);
  },

  async getChatMessages(matchId: string): Promise<{ messages: ChatMessageView[] }> {
    const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`);
    return parseJsonResponse(res);
  },

  async sendChatMessage(matchId: string, content: string): Promise<{ message: ChatMessageView }> {
    const res = await authFetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
    return parseJsonResponse(res);
  },

  async askMatch(
    matchId: string,
    question: string
  ): Promise<{
    answer: string;
    source: 'ai' | 'unavailable';
    aiAvailable: boolean;
    groundedAtSequence: number;
  }> {
    const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    return parseJsonResponse(res);
  },

  // Admin endpoints (server-enforced RBAC)
  async getAdminOverview(): Promise<{
    matches: MatchSummary[];
    users: Array<{ id: number; username: string; email: string; role: string; createdAt: string }>;
  }> {
    const res = await authFetch('/api/admin/overview');
    return parseJsonResponse(res);
  },

  async createMatch(payload: {
    id: string;
    title: string;
    format: MatchFormat;
    oversLimit?: number;
    venue: string;
    teamAName: string;
    teamAShort: string;
    teamBName: string;
    teamBShort: string;
    status?: MatchStatus;
  }): Promise<MatchSnapshot> {
    const res = await authFetch('/api/admin/matches', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJsonResponse(res);
  },

  async updateMatchStatus(
    matchId: string,
    status: MatchStatus,
    resultSummary?: string | null
  ): Promise<MatchSnapshot> {
    const res = await authFetch(`/api/admin/matches/${encodeURIComponent(matchId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, resultSummary }),
    });
    return parseJsonResponse(res);
  },

  async recordDelivery(
    matchId: string,
    payload: {
      deliveryType: DeliveryType;
      runs: number;
      isWicket: boolean;
      wicketType?: WicketType | null;
      dismissedRole?: 'striker' | 'non_striker';
      clientEventId?: string;
    }
  ): Promise<{ snapshot: MatchSnapshot; sequenceNumber: number; duplicate: boolean }> {
    const res = await authFetch(`/api/admin/matches/${encodeURIComponent(matchId)}/deliveries`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJsonResponse(res);
  },

  async resetDemoMatch(): Promise<MatchSnapshot> {
    const res = await authFetch('/api/admin/demo/reset', { method: 'POST' });
    return parseJsonResponse(res);
  },

  async updateUserRole(userId: number, role: 'fan' | 'admin'): Promise<{ user: AuthUser }> {
    const res = await authFetch(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    return parseJsonResponse(res);
  },
};
