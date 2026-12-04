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

// Adds a column only if it isn't there yet (SQLite has no ADD COLUMN IF NOT EXISTS).
async function ensureColumn(c, table, column, decl) {
  const info = await c.execute(`PRAGMA table_info(${table})`);
  if (!info.rows.some((r) => r.name === column)) {
    await c.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
  }
}

let ready;
function init() {
  ready ??= (async () => {
    const c = db();
    // Matches the tool's table; CREATE IF NOT EXISTS is a no-op when it exists.
    await c.execute(`CREATE TABLE IF NOT EXISTS license_keys (key TEXT PRIMARY KEY, created_at INTEGER NOT NULL, note TEXT, redeemed_by TEXT, redeemed_at INTEGER)`);
    // Maps a paid Stripe session to its issued key (idempotency + success lookup).
    await c.execute(`CREATE TABLE IF NOT EXISTS purchases (session_id TEXT PRIMARY KEY, email TEXT, license_key TEXT NOT NULL, created_at INTEGER NOT NULL)`);
    // Subscription lifecycle: a non-null revoked_at means the key (and its account)
    // is suspended. Link each purchase to its Stripe subscription/customer so the
    // webhook can find the right key when a subscription is canceled or lapses.
    await ensureColumn(c, 'license_keys', 'revoked_at', 'INTEGER');
    await ensureColumn(c, 'purchases', 'subscription_id', 'TEXT');
    await ensureColumn(c, 'purchases', 'customer_id', 'TEXT');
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
// Also records the subscription/customer ids so the webhook can map lifecycle
// events (cancel, payment failure, renewal) back to this key.
export async function issueKeyForSession(sessionId, email, subscriptionId, customerId) {
  await init();
  const c = db();
  const existing = await c.execute({ sql: 'SELECT license_key FROM purchases WHERE session_id = ?', args: [sessionId] });
  if (existing.rows[0]) {
    // Backfill sub/customer ids if a later retrieve learned them (e.g. async sub).
    if (subscriptionId || customerId) {
      await c.execute({
        sql: 'UPDATE purchases SET subscription_id = COALESCE(subscription_id, ?), customer_id = COALESCE(customer_id, ?) WHERE session_id = ?',
        args: [subscriptionId || null, customerId || null, sessionId],
      });
    }
    return existing.rows[0].license_key;
  }

  const key = generateKeyString();
  const now = Date.now();
  await c.execute({ sql: 'INSERT INTO license_keys (key, created_at, note) VALUES (?, ?, ?)', args: [key, now, `stripe:${email || ''}`] });
  await c.execute({
    sql: 'INSERT INTO purchases (session_id, email, license_key, created_at, subscription_id, customer_id) VALUES (?, ?, ?, ?, ?, ?)',
    args: [sessionId, email || null, key, now, subscriptionId || null, customerId || null],
  });
  return key;
}

// Links a subscription/customer to the purchase for a session, without issuing a
// key (used by the webhook's checkout.session.completed as a safety net).
export async function linkSubscriptionForSession(sessionId, subscriptionId, customerId) {
  await init();
  await db().execute({
    sql: 'UPDATE purchases SET subscription_id = COALESCE(subscription_id, ?), customer_id = COALESCE(customer_id, ?) WHERE session_id = ?',
    args: [subscriptionId || null, customerId || null, sessionId],
  });
}

// Finds the license key(s) tied to a Stripe subscription id.
async function keysForSubscription(subscriptionId) {
  const c = db();
  const r = await c.execute({ sql: 'SELECT license_key FROM purchases WHERE subscription_id = ?', args: [subscriptionId] });
  return r.rows.map((row) => row.license_key);
}

// Suspends access for a subscription: marks its key revoked AND deletes the
// account's active sessions so the cut-off is immediate (not after the cookie TTL).
// Returns the number of keys affected.
export async function revokeBySubscription(subscriptionId, when = Date.now()) {
  await init();
  const c = db();
  const keys = await keysForSubscription(subscriptionId);
  for (const key of keys) {
    await c.execute({ sql: 'UPDATE license_keys SET revoked_at = ? WHERE key = ?', args: [when, key] });
    // Log the account out now. redeemed_by is the user id in the tool's users table.
    const lic = await c.execute({ sql: 'SELECT redeemed_by FROM license_keys WHERE key = ?', args: [key] });
    const userId = lic.rows[0]?.redeemed_by;
    if (userId) {
      try {
        await c.execute({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [userId] });
      } catch {
        /* sessions table is owned by the tool; ignore if not present yet */
      }
    }
  }
  return keys.length;
}

// Restores access for a subscription (e.g. a lapsed payment is paid, or a
// scheduled cancel is resumed): clears revoked_at. The user logs in again.
export async function reactivateBySubscription(subscriptionId) {
  await init();
  const c = db();
  const keys = await keysForSubscription(subscriptionId);
  for (const key of keys) {
    await c.execute({ sql: 'UPDATE license_keys SET revoked_at = NULL WHERE key = ?', args: [key] });
  }
  return keys.length;
}
