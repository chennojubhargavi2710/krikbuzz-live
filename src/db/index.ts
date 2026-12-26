
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],

      // SSL support for Neon PostgreSQL
      ssl: { rejectUnauthorized: false },

      max: 8,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    global._postgresPool.on('error', (err) => {
      const code = (err as { code?: string }).code ?? '';
      const message = err?.message ?? String(err);

      const isTransientIdleDrop =
        /connection terminated unexpectedly|server closed the connection unexpectedly|econnreset|etimedout/i.test(
          message
        ) ||
        ['ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P01', '57P02', '57P03'].includes(code);

      if (isTransientIdleDrop) {
        console.log(
          `Idle SQL pool client closed (${code || message}); pool will reconnect automatically.`
        );
        return;
      }

      console.error(
        `Unexpected error on idle SQL pool client: ${code ? `${code} ` : ''}${message}`
      );
    });
  }

  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
