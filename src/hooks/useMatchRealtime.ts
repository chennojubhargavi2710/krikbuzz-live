import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { ChatMessageView, MatchEventEnvelope } from '../shared/types.ts';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface UseMatchRealtimeOptions {
  matchId: string;
  initialSequence: number;
  ready: boolean;
  onScoreRefresh: () => void;
  onPredictionEvaluated?: () => void;
  onChatMessage?: (message: ChatMessageView) => void;
  onDemoReset?: () => void;
}

/**
 * Manages Socket.IO connection for a match with:
 * - Room join on connect
 * - Ordered `since` sequence replay on reconnect (zero missed events)
 * - Batched/debounced invalidations so replay NEVER causes a request storm
 * - Deduplication via seen sequence Set
 */
export function useMatchRealtime({
  matchId,
  initialSequence,
  ready,
  onScoreRefresh,
  onPredictionEvaluated,
  onChatMessage,
  onDemoReset,
}: UseMatchRealtimeOptions) {
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [lastSequence, setLastSequence] = useState<number>(initialSequence);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);

  const lastSeqRef = useRef<number>(initialSequence);
  const seenSeqRef = useRef<Set<number>>(new Set());
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const callbacksRef = useRef({
    onScoreRefresh,
    onPredictionEvaluated,
    onChatMessage,
    onDemoReset,
  });

  useEffect(() => {
    callbacksRef.current = {
      onScoreRefresh,
      onPredictionEvaluated,
      onChatMessage,
      onDemoReset,
    };
  }, [onScoreRefresh, onPredictionEvaluated, onChatMessage, onDemoReset]);

  const scheduleScoreRefresh = () => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      callbacksRef.current.onScoreRefresh();
    }, 180);
  };

  // Reset tracking when switching matches
  useEffect(() => {
    lastSeqRef.current = initialSequence;
    seenSeqRef.current = new Set();
    setLastSequence(initialSequence);
    setLastLatencyMs(null);
  }, [matchId]);

  useEffect(() => {
    if (initialSequence > lastSeqRef.current) {
      lastSeqRef.current = initialSequence;
      setLastSequence(initialSequence);
    }
  }, [initialSequence]);

  useEffect(() => {
    if (!matchId || !ready) return;

    const recordEvent = (
      ev: MatchEventEnvelope
    ): { isNew: boolean; needsScore: boolean; needsPred: boolean; needsReset: boolean } => {
      if (ev.matchId !== matchId) {
        return { isNew: false, needsScore: false, needsPred: false, needsReset: false };
      }
      if (seenSeqRef.current.has(ev.sequenceNumber)) {
        return { isNew: false, needsScore: false, needsPred: false, needsReset: false };
      }

      seenSeqRef.current.add(ev.sequenceNumber);
      if (seenSeqRef.current.size > 400) {
        const sorted = Array.from(seenSeqRef.current).sort((a, b) => a - b);
        seenSeqRef.current = new Set(sorted.slice(-250));
      }

      if (ev.sequenceNumber > lastSeqRef.current) {
        lastSeqRef.current = ev.sequenceNumber;
        setLastSequence(ev.sequenceNumber);
      }

      const evTime = Date.parse(ev.createdAt);
      if (Number.isFinite(evTime)) {
        const delta = Math.max(0, Date.now() - evTime);
        if (delta < 15000) setLastLatencyMs(delta);
      }

      if (ev.eventType === 'chat_message') {
        callbacksRef.current.onChatMessage?.(ev.payload as unknown as ChatMessageView);
        return { isNew: true, needsScore: false, needsPred: false, needsReset: false };
      }
      if (ev.eventType === 'prediction_evaluated') {
        return { isNew: true, needsScore: true, needsPred: true, needsReset: false };
      }
      if (ev.eventType === 'demo_reset') {
        seenSeqRef.current.clear();
        seenSeqRef.current.add(ev.sequenceNumber);
        return { isNew: true, needsScore: true, needsPred: true, needsReset: true };
      }
      return { isNew: true, needsScore: true, needsPred: false, needsReset: false };
    };

    const socket: Socket = io({
      path: '/socket.io',
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    socketRef.current = socket;

    const syncMissed = () => {
      socket.emit('match:sync', { matchId, since: lastSeqRef.current });
    };

    socket.on('connect', () => {
      setConnectionState('connected');
      socket.emit('match:join', { matchId }, () => {
        syncMissed();
      });
    });

    socket.on('disconnect', () => {
      setConnectionState('disconnected');
    });

    socket.io.on('reconnect_attempt', () => {
      setConnectionState('reconnecting');
    });

    socket.on('connect_error', () => {
      setConnectionState('reconnecting');
    });

    socket.on('match:replay', (data: { matchId: string; events: MatchEventEnvelope[] }) => {
      if (data.matchId !== matchId || !Array.isArray(data.events) || data.events.length === 0) {
        return;
      }
      const ordered = [...data.events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
      let needsScore = false;
      let needsPred = false;
      let needsReset = false;

      for (const ev of ordered) {
        const res = recordEvent(ev);
        if (res.needsScore) needsScore = true;
        if (res.needsPred) needsPred = true;
        if (res.needsReset) needsReset = true;
      }

      if (needsReset) callbacksRef.current.onDemoReset?.();
      if (needsPred) callbacksRef.current.onPredictionEvaluated?.();
      if (needsScore) scheduleScoreRefresh();
    });

    socket.on('match:event', (ev: MatchEventEnvelope) => {
      const res = recordEvent(ev);
      if (!res.isNew) return;
      if (res.needsReset) callbacksRef.current.onDemoReset?.();
      if (res.needsPred) callbacksRef.current.onPredictionEvaluated?.();
      if (res.needsScore) scheduleScoreRefresh();
    });

    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      socket.emit('match:leave', { matchId });
      socket.disconnect();
      socketRef.current = null;
    };
  }, [matchId, ready]);

  return { connectionState, lastSequence, lastLatencyMs };
}
