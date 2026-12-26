import type { Server as HttpServer, IncomingMessage } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { and, asc, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { matchEvents } from '../db/schema.ts';
import type { MatchEventEnvelope } from '../shared/types.ts';

interface ClientState {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  lastSentSeq: number;
  buffer: Record<string, unknown>[];
}

let wssInstance: WebSocketServer | null = null;
const matchClients = new Map<string, Set<ClientState>>();

function eventToBallMessage(ev: MatchEventEnvelope): Record<string, unknown> {
  const payload = ev.payload ?? {};
  return {
    type: 'ball',
    seq: ev.sequenceNumber,
    sequenceNumber: ev.sequenceNumber,
    matchId: ev.matchId,
    eventType: ev.eventType,
    createdAt: ev.createdAt,
    ...payload,
  };
}

function eventToRawMessage(ev: MatchEventEnvelope): Record<string, unknown> {
  if (ev.eventType === 'delivery') {
    return eventToBallMessage(ev);
  }
  return {
    type: ev.eventType,
    seq: ev.sequenceNumber,
    sequenceNumber: ev.sequenceNumber,
    matchId: ev.matchId,
    eventType: ev.eventType,
    payload: ev.payload,
    createdAt: ev.createdAt,
  };
}

function safeSend(ws: WebSocket, obj: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

export function initRawWebSocketServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    try {
      const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      // Only handle exact /ws path; leave /socket.io upgrades to Socket.IO
      if (reqUrl.pathname !== '/ws') {
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (ws: WebSocket, req: IncomingMessage) => {
    let matchId = '';
    let since = 0;

    try {
      const reqUrl = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
      matchId = (reqUrl.searchParams.get('matchId') ?? '').trim();
      const sinceRaw = Number(reqUrl.searchParams.get('since') ?? 0);
      since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;
    } catch {
      ws.close(1008, 'Invalid WebSocket URL');
      return;
    }

    if (!matchId) {
      ws.close(1008, 'Missing matchId query parameter');
      return;
    }

    const state: ClientState = {
      ws,
      matchId,
      replaying: true,
      lastSentSeq: since,
      buffer: [],
    };

    let set = matchClients.get(matchId);
    if (!set) {
      set = new Set();
      matchClients.set(matchId, set);
    }
    set.add(state);

    ws.on('close', () => {
      const currentSet = matchClients.get(matchId);
      if (currentSet) {
        currentSet.delete(state);
        if (currentSet.size === 0) {
          matchClients.delete(matchId);
        }
      }
    });

    ws.on('error', () => {
      // Handled by close listener
    });

    try {
      // Replay every missed delivery event strictly in ascending sequence order BEFORE live messages
      const missedRows = await db
        .select()
        .from(matchEvents)
        .where(
          and(
            eq(matchEvents.matchId, matchId),
            eq(matchEvents.eventType, 'delivery'),
            gt(matchEvents.sequenceNumber, since)
          )
        )
        .orderBy(asc(matchEvents.sequenceNumber));

      if (ws.readyState !== WebSocket.OPEN) {
        state.replaying = false;
        state.buffer = [];
        return;
      }

      for (const row of missedRows) {
        const envelope: MatchEventEnvelope = {
          id: row.id,
          matchId: row.matchId,
          sequenceNumber: row.sequenceNumber,
          eventType: 'delivery',
          payload: row.payload,
          createdAt: row.createdAt.toISOString(),
        };
        safeSend(ws, eventToBallMessage(envelope));
        if (row.sequenceNumber > state.lastSentSeq) {
          state.lastSentSeq = row.sequenceNumber;
        }
      }

      // Flush any live events buffered during async DB replay, deduplicated and ordered
      const buffered = state.buffer.sort(
        (a, b) => Number(a['seq'] ?? 0) - Number(b['seq'] ?? 0)
      );
      state.buffer = [];
      state.replaying = false;

      for (const msg of buffered) {
        const seq = Number(msg['seq'] ?? 0);
        if (seq > state.lastSentSeq) {
          safeSend(ws, msg);
          state.lastSentSeq = seq;
        }
      }
    } catch (error) {
      state.replaying = false;
      state.buffer = [];
      console.warn('Raw WebSocket replay failed:', error instanceof Error ? error.message : error);
      safeSend(ws, { type: 'error', error: 'Replay unavailable' });
    }
  });

  wssInstance = wss;
  return wss;
}

export function broadcastRawWsEvent(event: MatchEventEnvelope): void {
  const clients = matchClients.get(event.matchId);
  if (!clients || clients.size === 0) return;

  const message = eventToRawMessage(event);
  const seq = event.sequenceNumber;

  for (const state of clients) {
    if (state.ws.readyState !== WebSocket.OPEN) continue;
    if (state.replaying) {
      state.buffer.push(message);
      continue;
    }
    if (event.eventType === 'delivery') {
      if (seq > state.lastSentSeq) {
        safeSend(state.ws, message);
        state.lastSentSeq = seq;
      }
    } else {
      safeSend(state.ws, message);
    }
  }
}

export function getRawWebSocketServer(): WebSocketServer | null {
  return wssInstance;
}
