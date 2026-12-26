import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { eq, sql } from 'drizzle-orm';

import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import type { AuthUser, UserRole } from '../shared/types.ts';

// Session JWT secret: read from environment or generate ephemeral in-memory CSPRNG secret
const JWT_SECRET = process.env['JWT_SECRET'] || crypto.randomBytes(32).toString('hex');
const JWT_EXPIRES_IN = '7d';
const BCRYPT_ROUNDS = 10;

interface AppJwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  typ: 'krikbuzz_jwt';
}

export interface AuthRequest extends Request {
  dbUser?: AuthUser;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signAuthJwt(user: AuthUser): string {
  const payload: AppJwtPayload = {
    sub: user.uid,
    email: user.email,
    role: user.role,
    typ: 'krikbuzz_jwt',
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function verifyAuthJwt(token: string): AppJwtPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as Partial<AppJwtPayload>;
    if (decoded && decoded.typ === 'krikbuzz_jwt' && typeof decoded.sub === 'string') {
      return decoded as AppJwtPayload;
    }
    return null;
  } catch {
    return null;
  }
}

function makeBaseUsername(email: string, name?: string | null): string {
  const raw = (name && name.trim()) || email.split('@')[0] || 'cricketfan';
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 18);
  return cleaned.length >= 3 ? cleaned : `fan_${cleaned || 'user'}`;
}

async function pickUniqueUsername(email: string, name: string | null | undefined, uidHint: string): Promise<string> {
  const base = makeBaseUsername(email, name);
  const collision = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, base))
    .limit(1);
  if (collision.length === 0) {
    return base;
  }
  const suffix = uidHint.slice(-4).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  const candidate = `${base}_${suffix}`;
  const collision2 = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, candidate))
    .limit(1);
  if (collision2.length === 0) {
    return candidate;
  }
  return `${base.slice(0, 14)}_${crypto.randomBytes(3).toString('hex')}`;
}

function toAuthUser(row: typeof users.$inferSelect): AuthUser {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    username: row.username,
    role: row.role as UserRole,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createEmailPasswordUser(params: {
  email: string;
  password: string;
  name: string;
}): Promise<{ user: AuthUser; token: string }> {
  const normalizedEmail = params.email.trim().toLowerCase();

  // Prevent hijacking existing Google or local accounts with the same email
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizedEmail}`)
    .limit(1);

  if (existing.length > 0) {
    const err = new Error('An account with that email already exists.') as Error & { status?: number };
    err.status = 409;
    throw err;
  }

  const uid = `local_${crypto.randomUUID()}`;
  const passwordHash = await hashPassword(params.password);
  const username = await pickUniqueUsername(normalizedEmail, params.name, uid);

  // Public email/password signup ALWAYS receives the 'fan' role
  const [created] = await db
    .insert(users)
    .values({
      uid,
      email: normalizedEmail,
      username,
      role: 'fan',
      passwordHash,
    })
    .returning();

  const user = toAuthUser(created);
  const token = signAuthJwt(user);
  return { user, token };
}

export async function authenticateEmailPasswordUser(params: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string } | null> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizedEmail}`)
    .limit(1);

  const row = rows[0];
  if (!row || !row.passwordHash) {
    return null;
  }

  const valid = await verifyPassword(params.password, row.passwordHash);
  if (!valid) {
    return null;
  }

  const user = toAuthUser(row);
  const token = signAuthJwt(user);
  return { user, token };
}

async function resolveAuthUser(req: AuthRequest): Promise<AuthUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return null;
  }

  // 1) Try app-issued JWT (email/password auth)
  const localClaims = verifyAuthJwt(token);
  if (localClaims) {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.uid, localClaims.sub))
      .limit(1);
    return rows[0] ? toAuthUser(rows[0]) : null;
  }

  return null;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
      return;
    }
    req.dbUser = user;
    next();
  } catch (error) {
    console.error('Token verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

export async function optionalAuth(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthUser(req);
    if (user) {
      req.dbUser = user;
    }
  } catch {
    // Public routes continue unauthenticated if token is invalid/absent
  }
  next();
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.dbUser.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden: Administrator role required.' });
    return;
  }
  next();
}
