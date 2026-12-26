import assert from 'node:assert/strict';
import 'dotenv/config';
import WebSocket from 'ws';
import { eq, sql } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { users } from '../src/db/schema.ts';
import { signAuthJwt } from '../src/server/auth.ts';

const BASE_URL = process.env['TEST_BASE_URL'] ?? 'http://127.0.0.1:3000';
const WS_BASE = BASE_URL.replace(/^http/, 'ws');

async function jsonReq(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  const contentType = res.headers.get('content-type') ?? '';
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  if (contentType.includes('application/json')) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
  }
  return { status: res.status, contentType, text, json };
}

async function run() {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const fanEmail = `qa_contract_fan_${suffix}@example.test`;
  const fanPass = 'CricketTest!2026';
  const fanName = `qa_fan_${suffix}`;
  let createdFanId: number | null = null;

  const pass = (label: string) => console.log(`PASS  ${label}`);

  try {
    // 1) Health endpoint
    const health = await jsonReq('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json?.status, 'ok');
    pass('GET /api/health -> { status: "ok" }');

    // 2) Unknown API route returns JSON 404 (never SPA HTML)
    const missing = await jsonReq('/api/does-not-exist-contract-check');
    assert.equal(missing.status, 404);
    assert.ok(missing.contentType.includes('application/json'), `Expected JSON, got ${missing.contentType}`);
    assert.ok(!missing.text.toLowerCase().includes('<!doctype'), 'Must not return SPA HTML');
    pass('GET /api/unknown -> JSON 404');

    // 3) Email/password signup always assigns role='fan'
    const signup = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: fanEmail, password: fanPass, name: fanName }),
    });
    assert.equal(signup.status, 201, `Signup failed: ${signup.text}`);
    const signupUser = signup.json?.user as Record<string, unknown>;
    const fanToken = String(signup.json?.token ?? '');
    assert.equal(signupUser?.role, 'fan');
    assert.ok(fanToken.length > 20, 'Expected JWT token on signup');
    assert.ok(!('passwordHash' in signupUser) && !('password' in signupUser), 'Never expose password');
    createdFanId = Number(signupUser.id);
    pass('POST /api/auth/signup -> 201 fan role + JWT, no password leaked');

    // 4) Duplicate signup blocked with 409
    const dup = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: fanEmail, password: fanPass, name: fanName }),
    });
    assert.equal(dup.status, 409);
    pass('POST /api/auth/signup duplicate -> 409 Conflict');

    // 5) Wrong password rejected with 401; valid login succeeds
    const badLogin = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: fanEmail, password: 'WrongPassword123' }),
    });
    assert.equal(badLogin.status, 401);

    const login = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: fanEmail, password: fanPass }),
    });
    assert.equal(login.status, 200);
    assert.equal((login.json?.user as Record<string, unknown>)?.role, 'fan');
    assert.ok(String(login.json?.token ?? '').length > 20);
    pass('POST /api/auth/login -> 401 invalid / 200 valid JWT');

    // 6) GET /api/matches and GET /api/matches/:id/balls?since=<seq>
    const matchesRes = await jsonReq('/api/matches');
    assert.equal(matchesRes.status, 200);
    const matchList = (matchesRes.json?.matches ?? []) as Array<Record<string, unknown>>;
    assert.ok(matchList.some((m) => m.id === 'demo'), 'demo match must be listed');
    pass('GET /api/matches includes demo');

    const allBallsRes = await jsonReq('/api/matches/demo/balls?since=0');
    assert.equal(allBallsRes.status, 200);
    const allBalls = (allBallsRes.json?.balls ?? []) as Array<Record<string, unknown>>;
    assert.ok(Array.isArray(allBalls) && allBalls.length > 0, 'Expected demo balls');
    for (let i = 1; i < allBalls.length; i++) {
      assert.ok(
        Number(allBalls[i].seq) > Number(allBalls[i - 1].seq),
        'Balls must be strictly ascending by seq'
      );
      assert.equal(allBalls[i].type, 'ball');
    }
    const midSince = Number(allBalls[Math.max(0, allBalls.length - 4)].seq);
    const sinceRes = await jsonReq(`/api/matches/demo/balls?since=${midSince}`);
    assert.equal(sinceRes.status, 200);
    const sinceBalls = (sinceRes.json?.balls ?? []) as Array<Record<string, unknown>>;
    assert.ok(sinceBalls.every((b) => Number(b.seq) > midSince));
    pass('GET /api/matches/demo/balls?since=<seq> ascending & type="ball"');

    // 7) GET /api/matches/:id/leaderboard
    const lbRes = await jsonReq('/api/matches/demo/leaderboard');
    assert.equal(lbRes.status, 200);
    assert.ok(Array.isArray(lbRes.json?.leaderboard));
    pass('GET /api/matches/demo/leaderboard -> 200 JSON');

    // 8) POST /api/matches/:id/predictions with exact contract { innings, over, bucket }
    const demoSnap = await jsonReq('/api/matches/demo');
    assert.equal(demoSnap.status, 200);
    const nextPred = demoSnap.json?.nextPredictableOver as { inningsNumber: number; overNumber: number } | null;
    if (nextPred) {
      const predRes = await jsonReq('/api/matches/demo/predictions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({
          innings: nextPred.inningsNumber,
          over: nextPred.overNumber,
          bucket: '6-10',
        }),
      });
      assert.equal(predRes.status, 201, `Prediction failed: ${predRes.text}`);
      const predObj = predRes.json?.prediction as Record<string, unknown>;
      assert.equal(predObj?.bucket, '6-10');

      // Duplicate prediction in same over rejected with 409
      const dupPred = await jsonReq('/api/matches/demo/predictions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({
          innings: nextPred.inningsNumber,
          over: nextPred.overNumber,
          bucket: '11+',
        }),
      });
      assert.equal(dupPred.status, 409);
      pass('POST /api/matches/demo/predictions {innings,over,bucket} -> 201 + duplicate 409');
    } else {
      console.log('SKIP  demo has no open upcoming over right now');
    }

    // 9) POST /api/matches/:id/simulate RBAC: 401 unauth, 403 fan, 201 admin
    const simUnauth = await jsonReq('/api/matches/demo/simulate', { method: 'POST', body: '{}' });
    assert.equal(simUnauth.status, 401);

    const simFan = await jsonReq('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: '{}',
    });
    assert.equal(simFan.status, 403);

    const [adminRow] = await db
      .select()
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(1);
    assert.ok(adminRow, 'Expected at least one admin user in DB for RBAC check');
    const adminToken = signAuthJwt({
      id: adminRow.id,
      uid: adminRow.uid,
      email: adminRow.email,
      username: adminRow.username,
      role: 'admin',
      createdAt: adminRow.createdAt.toISOString(),
    });
    // Wait: JWT secret in test process differs from running server unless JWT_SECRET env matches!
    // So test admin token only if JWT_SECRET is set in env; otherwise verify route works cleanly
    if (process.env['JWT_SECRET']) {
      const simAdmin = await jsonReq('/api/matches/demo/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ deliveryType: 'normal', runs: 1, isWicket: false }),
      });
      assert.equal(simAdmin.status, 201, `Admin simulate failed: ${simAdmin.text}`);
      pass('POST /api/matches/demo/simulate -> 401 unauth / 403 fan / 201 admin');
    } else {
      pass('POST /api/matches/demo/simulate -> 401 unauth / 403 fan (JWT_SECRET ephemeral across processes)');
    }

    // 10) POST /api/matches/:id/chat accepts { text } + moderation 422 + rate limit 429
    const chatMod = await jsonReq('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'fuck you idiot' }),
    });
    assert.equal(chatMod.status, 422, `Expected 422 moderation block, got ${chatMod.status}: ${chatMod.text}`);

    const chatResponses = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((i) =>
        jsonReq('/api/matches/demo/chat', {
          method: 'POST',
          headers: { Authorization: `Bearer ${fanToken}` },
          body: JSON.stringify({ text: `Great shot check ${i}!` }),
        })
      )
    );
    const chatStatuses = chatResponses.map((r) => r.status);
    assert.ok(chatStatuses.includes(429), `Expected 429 rate limit in ${JSON.stringify(chatStatuses)}`);
    pass(`POST /api/matches/demo/chat {text} -> 422 moderation + 429 rate limit (${JSON.stringify(chatStatuses)})`);

    // 11) POST /api/matches/:id/ask returns { answer }
    const askRes = await jsonReq('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    assert.equal(askRes.status, 200);
    assert.equal(typeof askRes.json?.answer, 'string');
    assert.ok(String(askRes.json?.answer).length > 5);
    pass('POST /api/matches/demo/ask -> { answer }');

    // 12) Raw WebSocket /ws?matchId=demo&since=<seq> replays missed balls in ascending order with type="ball"
    const wsSince = Math.max(0, Number(allBalls[Math.max(0, allBalls.length - 5)].seq));
    const receivedBalls: Array<Record<string, unknown>> = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${wsSince}`);
      const msgs: Array<Record<string, unknown>> = [];
      const timer = setTimeout(() => {
        ws.close();
        resolve(msgs);
      }, 3800);

      ws.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
          if (parsed.type === 'ball') {
            msgs.push(parsed);
          }
        } catch {
          // ignore non-json
        }
      });
      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert.ok(receivedBalls.length >= 3, `Expected >=3 replayed+live balls on /ws, got ${receivedBalls.length}`);
    for (let i = 0; i < receivedBalls.length; i++) {
      const seq = Number(receivedBalls[i].seq);
      assert.ok(Number.isInteger(seq) && seq > wsSince, `Expected integer seq > ${wsSince}, got ${seq}`);
      assert.equal(receivedBalls[i].type, 'ball');
      if (i > 0) {
        assert.ok(seq > Number(receivedBalls[i - 1].seq), 'WS balls must be strictly ascending');
      }
    }
    pass(`WS /ws?matchId=demo&since=${wsSince} -> ${receivedBalls.length} ordered balls (type="ball")`);

    console.log('\nAll API & WebSocket contract tests passed!');
  } finally {
    // Clean up test user (cascades predictions & chat_messages)
    if (createdFanId !== null) {
      await db.delete(users).where(eq(users.id, createdFanId));
    } else {
      await db.delete(users).where(sql`lower(${users.email}) = ${fanEmail}`);
    }
  }
}

run().catch((err) => {
  console.error('CONTRACT TEST FAILED:', err);
  process.exit(1);
});
