import crypto from 'crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { matches, simulatorLocks } from '../db/schema.ts';
import type { DeliveryType, WicketType } from '../shared/types.ts';
import {
  DEMO_MATCH_ID,
  ensureDemoMatchSeeded,
  recordDeliveryWithoutSnapshot,
  resetDemoMatch,
} from './matchService.ts';

const OWNER_ID = `sim-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
const TICK_MS = 2200; // comfortably <= 3 seconds even on reset ticks
const LOCK_TTL_MS = 10000;

let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;
let demoSeeded = false;

function isTransientDbError(error: unknown): boolean {
  const err = error as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = err?.code ?? err?.cause?.code ?? '';
  const msg = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
  return (
    ['ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P01', '57P02', '57P03'].includes(code) ||
    /connection terminated unexpectedly|server closed the connection unexpectedly|econnreset|etimedout/i.test(
      msg
    )
  );
}

async function withTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!isTransientDbError(error)) {
      throw error;
    }
    await new Promise((r) => setTimeout(r, 250));
    return await fn();
  }
}

const WICKET_TYPES: WicketType[] = ['caught', 'bowled', 'lbw', 'run_out', 'stumped'];

function generateRandomDelivery(): {
  deliveryType: DeliveryType;
  runs: number;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedRole: 'striker' | 'non_striker';
} {
  const roll = Math.random();

  if (roll < 0.045) {
    return { deliveryType: 'wide', runs: 0, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  if (roll < 0.065) {
    const bat = Math.random() < 0.4 ? 1 : Math.random() < 0.75 ? 4 : 0;
    return { deliveryType: 'no_ball', runs: bat, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  if (roll < 0.085) {
    return { deliveryType: 'leg_bye', runs: 1, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  if (roll < 0.095) {
    return { deliveryType: 'bye', runs: 1, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  if (roll < 0.145) {
    const wType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
    return {
      deliveryType: 'normal',
      runs: 0,
      isWicket: true,
      wicketType: wType,
      dismissedRole: wType === 'run_out' && Math.random() < 0.35 ? 'non_striker' : 'striker',
    };
  }
  if (roll < 0.36) {
    return { deliveryType: 'normal', runs: 0, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  if (roll < 0.68) {
    return { deliveryType: 'normal', runs: 1, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  if (roll < 0.8) {
    return { deliveryType: 'normal', runs: 2, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  if (roll < 0.83) {
    return { deliveryType: 'normal', runs: 3, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  if (roll < 0.945) {
    return { deliveryType: 'normal', runs: 4, isWicket: false, wicketType: null, dismissedRole: 'striker' };
  }
  return { deliveryType: 'normal', runs: 6, isWicket: false, wicketType: null, dismissedRole: 'striker' };
}

async function tryAcquireSimulatorLock(): Promise<boolean> {
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + LOCK_TTL_MS);

  const [acquired] = await db
    .insert(simulatorLocks)
    .values({
      matchId: DEMO_MATCH_ID,
      ownerId: OWNER_ID,
      lockedUntil,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: simulatorLocks.matchId,
      set: {
        ownerId: OWNER_ID,
        lockedUntil,
        updatedAt: now,
      },
      setWhere: sql`${simulatorLocks.ownerId} = ${OWNER_ID} OR ${simulatorLocks.lockedUntil} < ${now}`,
    })
    .returning();

  return acquired?.ownerId === OWNER_ID;
}

async function runSimulatorTick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    if (!demoSeeded) {
      await withTransientRetry(() => ensureDemoMatchSeeded());
      demoSeeded = true;
    }

    const hasLock = await withTransientRetry(() => tryAcquireSimulatorLock());
    if (!hasLock) {
      return;
    }

    const [demoMatch] = await withTransientRetry(() =>
      db
        .select({ status: matches.status })
        .from(matches)
        .where(eq(matches.id, DEMO_MATCH_ID))
        .limit(1)
    );

    if (!demoMatch) {
      demoSeeded = false;
      await withTransientRetry(() => ensureDemoMatchSeeded());
      demoSeeded = true;
      return;
    }

    // Zero-pause reset: immediately reset AND bowl ball 1 in the same tick so ball gap stays <= 3s
    if (demoMatch.status === 'completed') {
      await withTransientRetry(() => resetDemoMatch());
    }

    const outcome = generateRandomDelivery();
    const clientEventId = `demo-${OWNER_ID}-${Date.now()}`;
    const aiCommentaryEnabled = process.env['DEMO_AI_COMMENTARY'] !== 'false';
    await withTransientRetry(() =>
      recordDeliveryWithoutSnapshot({
        matchId: DEMO_MATCH_ID,
        ...outcome,
        clientEventId,
        allowAiCommentary: aiCommentaryEnabled,
      })
    );
  } catch (error) {
    if (isTransientDbError(error)) {
      console.log('Demo simulator tick deferred after transient DB disconnect; will continue next tick.');
      return;
    }
    console.warn('Demo simulator tick skipped:', error instanceof Error ? error.message : error);
  } finally {
    ticking = false;
  }
}

export function startDemoSimulator(): void {
  if (timer) return;
  // Delay initial tick briefly so HTTP server & Vite are ready before first DB access
  setTimeout(() => {
    void runSimulatorTick();
    timer = setInterval(() => {
      void runSimulatorTick();
    }, TICK_MS);
  }, 1500);
}

export function stopDemoSimulator(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
