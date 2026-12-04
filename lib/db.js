// Shared Turso DB access for the sales page. Issues license keys into the SAME
// `license_keys` table the tool validates against, so a paid key unlocks the app.
import { createClient } from '@libsql/client';
import { randomBytes } from 'node:crypto';

let client;
function db() {
  if (!client) {
    client = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
  }
  return client;
}

let ready;
function init() {
  ready ??= (async () => {
    const c = db();
    // Matches the tool's table; CREATE IF NOT EXISTS is a no-op when it exists.
    await c.execute(`CREATE TABLE IF NOT EXISTS license_keys (key TEXT PRIMARY KEY, created_at INTEGER NOT NULL, note TEXT, redeemed_by TEXT, redeemed_at INTEGER)`);
    // Maps a paid Stripe session to its issued key (idempotency + success lookup).
    await c.execute(`CREATE TABLE IF NOT EXISTS purchases (session_id TEXT PRIMARY KEY, email TEXT, license_key TEXT NOT NULL, created_at INTEGER NOT NULL)`);
  })();
  return ready;
}

// Same readable format the tool uses: PDF-XXXX-XXXX-XXXX.
function generateKeyString() {
  const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = () => Array.from(randomBytes(4)).map((b) => alpha[b % alpha.length]).join('');
  return `PDF-${block()}-${block()}-${block()}`;
}

// Idempotent: one Stripe session -> exactly one key (safe to call on every refresh).
export async function issueKeyForSession(sessionId, email) {
  await init();
  const c = db();
  const existing = await c.execute({ sql: 'SELECT license_key FROM purchases WHERE session_id = ?', args: [sessionId] });
  if (existing.rows[0]) return existing.rows[0].license_key;

  const key = generateKeyString();
  const now = Date.now();
  await c.execute({ sql: 'INSERT INTO license_keys (key, created_at, note) VALUES (?, ?, ?)', args: [key, now, `stripe:${email || ''}`] });
  await c.execute({ sql: 'INSERT INTO purchases (session_id, email, license_key, created_at) VALUES (?, ?, ?, ?)', args: [sessionId, email || null, key, now] });
  return key;
}
