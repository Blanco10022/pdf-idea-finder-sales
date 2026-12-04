// Stripe webhook: keeps tool access in sync with the subscription.
//   - subscription canceled / unpaid / expired  -> revoke the key + log the user out
//   - subscription active / trialing again       -> restore the key
//   - checkout.session.completed                 -> link the subscription to the key
//
// Stripe signs each event; we verify the signature against STRIPE_WEBHOOK_SECRET
// using the RAW request body, so body parsing must be OFF for this route.
import Stripe from 'stripe';
import { revokeBySubscription, reactivateBySubscription, linkSubscriptionForSession } from '../lib/db.js';

export const config = { api: { bodyParser: false } };

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Statuses that mean "no longer entitled" vs "entitled".
const DEAD = new Set(['canceled', 'unpaid', 'incomplete_expired']);
const LIVE = new Set(['active', 'trialing', 'past_due']); // past_due still has a grace window

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.STRIPE_SECRET_KEY) return res.status(500).json({ error: 'Stripe is not configured.' });
  if (!process.env.STRIPE_WEBHOOK_SECRET) return res.status(500).json({ error: 'Webhook secret is not configured.' });

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  let event;
  try {
    const raw = await readRawBody(req);
    const sig = req.headers['stripe-signature'];
    event = stripe.webhooks.constructEvent(raw, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    // Bad signature or malformed body — tell Stripe it failed so it retries/logs.
    return res.status(400).json({ error: `Webhook signature verification failed: ${e.message}` });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const s = event.data.object;
        if (s.mode === 'subscription' && s.subscription) {
          const subId = typeof s.subscription === 'string' ? s.subscription : s.subscription.id;
          const custId = typeof s.customer === 'string' ? s.customer : s.customer?.id || null;
          await linkSubscriptionForSession(s.id, subId, custId);
        }
        break;
      }
      case 'customer.subscription.deleted': {
        // Subscription fully ended (canceled and period over). Revoke.
        await revokeBySubscription(event.data.object.id);
        break;
      }
      case 'customer.subscription.updated': {
        const sub = event.data.object;
        if (DEAD.has(sub.status)) {
          await revokeBySubscription(sub.id);
        } else if (LIVE.has(sub.status)) {
          // Back in good standing (or a scheduled cancel was resumed) -> restore.
          await reactivateBySubscription(sub.id);
        }
        break;
      }
      case 'invoice.payment_failed': {
        // A renewal charge failed. Stripe also emits subscription.updated with a
        // dunning status; we revoke here too once the subscription is unpaid.
        const inv = event.data.object;
        const subId = typeof inv.subscription === 'string' ? inv.subscription : inv.subscription?.id;
        if (subId) {
          const sub = await stripe.subscriptions.retrieve(subId);
          if (DEAD.has(sub.status)) await revokeBySubscription(subId);
        }
        break;
      }
      default:
        break; // ignore everything else
    }
    return res.status(200).json({ received: true });
  } catch (e) {
    // Return 500 so Stripe retries the delivery.
    return res.status(500).json({ error: e.message });
  }
}
