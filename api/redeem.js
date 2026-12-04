// Verifies the Stripe session was PAID (server-side), then issues a single-use
// license key into the shared Turso DB and returns it with the tool URL.
// Idempotent: refreshing the success page returns the same key.
import Stripe from 'stripe';
import { issueKeyForSession } from '../lib/db.js';

export default async function handler(req, res) {
  try {
    const sessionId = req.query.session_id;
    if (!sessionId) return res.status(400).json({ error: 'Missing session_id' });
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== 'paid') {
      return res.status(402).json({ error: 'Payment not completed', status: session.payment_status });
    }
    const email = session.customer_details?.email || session.customer_email || '';
    // For subscriptions these let the webhook map cancel/renewal events to this key.
    const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id || null;
    const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id || null;
    const key = await issueKeyForSession(sessionId, email, subscriptionId, customerId);
    return res.status(200).json({ key, toolUrl: process.env.TOOL_URL || '' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
