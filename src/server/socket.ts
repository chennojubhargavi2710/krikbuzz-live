import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { matchEvents } from '../db/schema.ts';
import type { MatchEventEnvelope } from '../shared/types.ts';
import { broadcastRawWsEvent } from './wsServer.ts';

let ioInstance: SocketIOServer | null = null;

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: true,
      credentials: true,
    },
    transports: ['polling', 'websocket'],
  });

  io.on('connection', (socket) => {
    socket.on(
      'match:join',
      (
        payload: { matchId?: string },
        ack?: (resp: { ok: boolean; matchId?: string }) => void
      ) => {
        const matchId = typeof payload?.matchId === 'string' ? payload.matchId.trim() : '';
        if (!matchId) {
          ack?.({ ok: false });
          return;
        }
        void Promise.resolve(socket.join(`match:${matchId}`)).then(() => {
          ack?.({ ok: true, matchId });
        });
      }
    );

    socket.on('match:leave', (payload: { matchId?: string }) => {
      const matchId = typeof payload?.matchId === 'string' ? payload.matchId.trim() : '';
      if (!matchId) return;
      socket.leave(`match:${matchId}`);
    });

    socket.on(
      'match:sync',
      async (
        payload: { matchId?: string; since?: number },
        ack?: (resp: { ok: boolean; events: MatchEventEnvelope[]; error?: string }) => void
      ) => {
        const matchId = typeof payload?.matchId === 'string' ? payload.matchId.trim() : '';
        const sinceRaw = Number(payload?.since ?? 0);
        const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;

        if (!matchId) {
          ack?.({ ok: false, events: [], error: 'Invalid matchId' });
          return;
        }

        try {
          await Promise.resolve(socket.join(`match:${matchId}`));
          let rows;
          if (since === 0) {
            const latest = await db
              .select()
              .from(matchEvents)
              .where(eq(matchEvents.matchId, matchId))
              .orderBy(desc(matchEvents.sequenceNumber))
              .limit(25);
            rows = latest.reverse();
          } else {
            rows = await db
              .select()
              .from(matchEvents)
              .where(and(eq(matchEvents.matchId, matchId), gt(matchEvents.sequenceNumber, since)))
              .orderBy(asc(matchEvents.sequenceNumber))
              .limit(100);
          }

          const events: MatchEventEnvelope[] = rows.map((row) => ({
            id: row.id,
            matchId: row.matchId,
            sequenceNumber: row.sequenceNumber,
            eventType: row.eventType as MatchEventEnvelope['eventType'],
            payload: row.payload,
            createdAt: row.createdAt.toISOString(),
          }));

          socket.emit('match:replay', { matchId, since, events });
          ack?.({ ok: true, events });
        } catch (error) {
          console.error('Socket sync replay failed:', error);
          ack?.({ ok: false, events: [], error: 'Replay unavailable' });
        }
      }
    );
  });

  ioInstance = io;
  return io;
}

export function broadcastMatchEvent(event: MatchEventEnvelope): void {
  // Broadcast to raw /ws clients as well as Socket.IO rooms
  broadcastRawWsEvent(event);
  if (!ioInstance) return;
  ioInstance.to(`match:${event.matchId}`).emit('match:event', event);
  ioInstance.emit('matches:tick', {
    matchId: event.matchId,
    sequenceNumber: event.sequenceNumber,
    eventType: event.eventType,
  });
}

export function getSocketIO(): SocketIOServer | null {
  return ioInstance;
}
