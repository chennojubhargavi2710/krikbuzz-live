import { GoogleGenAI } from '@google/genai';
import type { MatchSnapshot, ModerationSource } from '../shared/types.ts';

const GEMINI_MODEL = process.env['AI_MODEL']?.trim() || 'gemini-3.5-flash-lite';
const COMMENTARY_MODEL = process.env['AI_COMMENTARY_MODEL']?.trim() || GEMINI_MODEL;
const QUOTA_COOLDOWN_MS = 10 * 60 * 1000;
const COMMENTARY_COOLDOWN_MS = 2 * 60 * 1000;
let aiCooldownUntil = 0;
let commentaryCooldownUntil = 0;

function isAiCoolingDown(scope: 'general' | 'commentary' = 'general'): boolean {
  const now = Date.now();
  return scope === 'commentary' ? now < commentaryCooldownUntil : now < aiCooldownUntil;
}

export function isCommentaryAiCoolingDown(): boolean {
  return isAiCoolingDown('commentary');
}

function recordAiError(label: string, error: unknown, scope: 'general' | 'commentary' = 'general'): void {
  const msg = error instanceof Error ? error.message : String(error);
  if (/\b429\b|rate limit|quota|resource_exhausted/i.test(msg)) {
    if (scope === 'commentary') {
      commentaryCooldownUntil = Date.now() + COMMENTARY_COOLDOWN_MS;
      console.log(`[AI Fallback] ${label} paused for 2m (API rate limit/quota reached); keeping honest auto commentary.`);
    } else {
      aiCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
      console.log(`[AI Fallback] ${label} paused for 10m (external API quota reached); serving honest fallback.`);
    }
    return;
  }
  console.warn(`${label} issue:`, msg);
}

function getAiClient(scope: 'general' | 'commentary' = 'general'): GoogleGenAI | null {
  if (isAiCoolingDown(scope)) {
    return null;
  }
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Strict deterministic fallback moderation list (never silently bypasses moderation when AI is unavailable)
const DISALLOWED_PATTERNS: Array<{ pattern: RegExp; category: string; reason: string }> = [
  {
    pattern: /\b(kill yourself|kys|i will kill you|die bitch|murder you)\b/i,
    category: 'threat',
    reason: 'Threats or encouragement of self-harm are not allowed.',
  },
  {
    pattern: /\b(nigger|faggot|retard|kike|chink|spic|slut|whore|cunt)\b/i,
    category: 'hate_or_slur',
    reason: 'Slurs and abusive language are not allowed in fan chat.',
  },
  {
    pattern: /\b(fuck you|fucking idiot|bastard|asshole|motherfucker|piece of shit|stupid idiot)\b/i,
    category: 'harassment',
    reason: 'Direct insults and profanity are not allowed in fan chat.',
  },
  {
    pattern: /(https?:\/\/\S+.*){2,}/i,
    category: 'spam',
    reason: 'Repeated external links or spam are not allowed.',
  },
  {
    pattern: /(.)\1{9,}/,
    category: 'spam',
    reason: 'Excessive repeated characters look like spam.',
  },
];

function runFallbackModeration(content: string): {
  allowed: boolean;
  reason: string;
  category: string;
  moderationSource: ModerationSource;
} {
  for (const rule of DISALLOWED_PATTERNS) {
    if (rule.pattern.test(content)) {
      return {
        allowed: false,
        reason: rule.reason,
        category: rule.category,
        moderationSource: 'fallback_rules',
      };
    }
  }
  return {
    allowed: true,
    reason: 'Message passed fallback safety rules.',
    category: 'clean',
    moderationSource: 'fallback_rules',
  };
}

export async function moderateChatMessage(content: string): Promise<{
  allowed: boolean;
  reason: string;
  category: string;
  moderationSource: ModerationSource;
}> {
  // Always screen obvious severe abuse/spam immediately before network hop
  const quickCheck = runFallbackModeration(content);
  if (!quickCheck.allowed) {
    return quickCheck;
  }

  const ai = getAiClient();
  if (!ai) {
    return quickCheck;
  }

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are a strict live cricket fan-chat safety moderator. Allow normal passionate cricket banter, cheers, friendly predictions, and polite critique of gameplay. Reject hate speech, slurs, harassment, threats, sexual/explicit content, severe profanity directed at people, doxxing, or spam/scam links. Respond strictly in JSON.',
      input: `Moderate this fan chat message:\n"${content.replace(/"/g, "'")}"`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            allowed: { type: 'boolean' },
            category: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['allowed', 'category', 'reason'],
        },
      },
      store: false,
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      return quickCheck;
    }
    const parsed = JSON.parse(raw) as { allowed?: unknown; category?: unknown; reason?: unknown };
    if (typeof parsed.allowed !== 'boolean') {
      return quickCheck;
    }
    return {
      allowed: parsed.allowed,
      category: typeof parsed.category === 'string' ? parsed.category : parsed.allowed ? 'clean' : 'policy',
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim()
          : parsed.allowed
            ? 'Approved'
            : 'Message violates community guidelines.',
      moderationSource: 'ai',
    };
  } catch (error) {
    recordAiError('Fan chat moderation', error);
    return quickCheck;
  }
}

export async function generateAiBallCommentary(params: {
  matchTitle: string;
  isDemo: boolean;
  displayBall: string;
  overNumber: number;
  batterName: string;
  bowlerName: string;
  battingTeamShort: string;
  bowlingTeamShort: string;
  deliveryType: string;
  runsOffBat: number;
  extraRuns: number;
  isWicket: boolean;
  wicketType: string | null;
  dismissedName: string | null;
  score: number;
  wickets: number;
  targetRuns: number | null;
  overRuns?: number;
  isOverCompleted: boolean;
}): Promise<string | null> {
  const ai = getAiClient('commentary');
  if (!ai) {
    return null;
  }

  try {
    const facts = JSON.stringify({
      match: params.matchTitle,
      ball: params.displayBall,
      over: params.overNumber,
      batter: params.batterName,
      bowler: params.bowlerName,
      battingTeam: params.battingTeamShort,
      bowlingTeam: params.bowlingTeamShort,
      type: params.deliveryType,
      runsOffBat: params.runsOffBat,
      extraRuns: params.extraRuns,
      isWicket: params.isWicket,
      wicketType: params.wicketType,
      dismissedBatter: params.dismissedName,
      scoreAfterBall: `${params.score}/${params.wickets}`,
      target: params.targetRuns,
      overCompleted: params.isOverCompleted,
      overRuns: params.overRuns,
    });

    const interaction = await ai.interactions.create({
      model: COMMENTARY_MODEL,
      system_instruction:
        'You are a concise, energetic cricket commentator. Write exactly 1 short sentence (max 24 words) strictly from the JSON delivery facts. Use ONLY the given batter, bowler, runsOffBat, extraRuns, deliveryType, isWicket, wicketType, and scoreAfterBall. NEVER say "final ball" or "end of over" unless overCompleted is true. NEVER invent fielders, speeds, shot zones, or extra events. Output plain text only.',
      input: `Generate commentary for this exact delivery:\n${facts}`,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) return null;
    return text.replace(/^["']|["']$/g, '').slice(0, 260);
  } catch (error) {
    recordAiError('AI ball commentary', error, 'commentary');
    return null;
  }
}

export interface AskMatchResult {
  answer: string;
  source: 'ai' | 'unavailable';
  aiAvailable: boolean;
  groundedAtSequence: number;
}

export async function answerMatchQuestion(
  question: string,
  snapshot: MatchSnapshot
): Promise<AskMatchResult> {
  const inn = snapshot.currentInnings;
  const previousOver = inn?.overSummaries.find((o) => o.isComplete);

  const groundingContext = {
    matchTitle: snapshot.match.title,
    isSimulatedDemo: snapshot.match.isDemo,
    venue: snapshot.match.venue,
    format: snapshot.match.format,
    oversLimit: snapshot.match.oversLimit,
    status: snapshot.match.status,
    resultSummary: snapshot.match.resultSummary,
    teams: {
      teamA: `${snapshot.match.teamAName} (${snapshot.match.teamAShort})`,
      teamB: `${snapshot.match.teamBName} (${snapshot.match.teamBShort})`,
    },
    targetRuns: snapshot.match.targetRuns,
    requiredRuns: snapshot.requiredRuns,
    remainingBalls: snapshot.remainingBalls,
    requiredRunRate: snapshot.requiredRunRate,
    currentInnings: inn
      ? {
          inningsNumber: inn.inningsNumber,
          battingTeam: `${inn.battingTeamName} (${inn.battingTeamShort})`,
          bowlingTeam: `${inn.bowlingTeamName} (${inn.bowlingTeamShort})`,
          score: `${inn.runs}/${inn.wickets}`,
          overs: inn.overs,
          runRate: inn.runRate,
          extras: inn.extras,
          striker: inn.striker
            ? `${inn.striker.name}: ${inn.striker.runs} (${inn.striker.balls}b, ${inn.striker.fours}x4, ${inn.striker.sixes}x6, SR ${inn.striker.strikeRate})`
            : null,
          nonStriker: inn.nonStriker
            ? `${inn.nonStriker.name}: ${inn.nonStriker.runs} (${inn.nonStriker.balls}b, SR ${inn.nonStriker.strikeRate})`
            : null,
          currentBowler: inn.currentBowler
            ? `${inn.currentBowler.name}: ${inn.currentBowler.overs}-${inn.currentBowler.maidens}-${inn.currentBowler.runsConceded}-${inn.currentBowler.wickets} (Econ ${inn.currentBowler.economy})`
            : null,
          topBatters: [...inn.battingCard]
            .sort((a, b) => b.runs - a.runs)
            .slice(0, 5)
            .map((b) => `${b.name} ${b.runs}(${b.balls}) ${b.isOut ? b.dismissalText : 'not out'}`),
          topBowlers: [...inn.bowlingCard]
            .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)
            .slice(0, 5)
            .map((bw) => `${bw.name} ${bw.wickets}/${bw.runsConceded} (${bw.overs} ov)`),
          fallOfWickets: inn.fallOfWickets,
          previousCompletedOver: previousOver
            ? {
                overNumber: previousOver.overNumber,
                bowler: previousOver.bowlerName,
                runs: previousOver.runs,
                wickets: previousOver.wickets,
                balls: previousOver.balls.map((b) => `${b.displayBall} ${b.badge} (${b.batterName})`),
              }
            : null,
          recentDeliveries: inn.recentDeliveries.slice(0, 10).map((d) => ({
            ball: d.displayBall,
            badge: d.badge,
            batter: d.batterName,
            bowler: d.bowlerName,
            totalRuns: d.totalRuns,
            isWicket: d.isWicket,
            wicketType: d.wicketType,
          })),
        }
      : null,
    matchTopScorer: snapshot.topScorer,
    matchTopWicketTaker: snapshot.topWicketTaker,
    inningsSummaries: snapshot.inningsList.map((i) => ({
      inningsNumber: i.inningsNumber,
      team: i.battingTeamShort,
      score: `${i.runs}/${i.wickets}`,
      overs: i.overs,
      runRate: i.runRate,
    })),
  };

  const ai = getAiClient();
  if (!ai) {
    const isQuotaPaused = isAiCoolingDown();
    return {
      answer: isQuotaPaused
        ? 'The AI Match Assistant is temporarily paused because the Gemini API rate limit was reached. Live match data and the scoreboard remain active—please try again later.'
        : 'The AI Match Assistant is currently unavailable because the server AI service is not configured. Please check the live scoreboard, scorecard, and commentary tabs for real-time match facts.',
      source: 'unavailable',
      aiAvailable: false,
      groundedAtSequence: snapshot.lastEventSequence,
    };
  }

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction: [
        'You are the Krikbuzz Live "Ask the Match" analyst.',
        'Answer the user question EXCLUSIVELY using the verified JSON match state provided.',
        'Never invent players, scores, wickets, overs, odds, or events not present in the JSON.',
        'If the requested information is not available in the match data, explicitly state that it is unavailable.',
        'Keep answers concise (2-4 short sentences max), factual, and easy to read.',
        'If isSimulatedDemo is true and relevant, be transparent that this is a simulated demo match.',
      ].join(' '),
      input: `LIVE MATCH DATA:\n${JSON.stringify(groundingContext)}\n\nUSER QUESTION: ${question}`,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      throw new Error('Empty response from AI model.');
    }

    return {
      answer: text,
      source: 'ai',
      aiAvailable: true,
      groundedAtSequence: snapshot.lastEventSequence,
    };
  } catch (error) {
    recordAiError('Ask the Match', error);
    return {
      answer: isAiCoolingDown()
        ? 'The AI Match Assistant is temporarily paused because the Gemini API rate limit was reached. Live match data and the scoreboard remain active—please try again later.'
        : 'Unable to reach the AI assistant right now. The live match engine and scoreboard remain active—please try asking again in a moment.',
      source: 'unavailable',
      aiAvailable: false,
      groundedAtSequence: snapshot.lastEventSequence,
    };
  }
}
