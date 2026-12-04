// Creates a Stripe hosted Checkout Session and returns its URL.
// Price is set INLINE (price_data) so there's no product/price to create in the
// Stripe dashboard — just reuse your Stripe secret key. Supports one-time or
// monthly via the BILLING env var.
import Stripe from 'stripe';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    if (!process.env.STRIPE_SECRET_KEY) return res.status(500).json({ error: 'Stripe is not configured yet.' });
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const origin = `https://${req.headers.host}`;

    const amount = Math.round(Number(process.env.PRICE_AMOUNT || 1500)); // smallest unit (e.g. cents)
    const currency = (process.env.PRICE_CURRENCY || 'usd').toLowerCase();
    const name = process.env.PRODUCT_NAME || 'PDF Idea Finder — Lifetime Access';
    const monthly = String(process.env.BILLING || 'one_time').toLowerCase() === 'monthly';

    const session = await stripe.checkout.sessions.create({
      mode: monthly ? 'subscription' : 'payment',
      line_items: [
        {
          price_data: {
            currency,
            product_data: { name },
            unit_amount: amount,
            ...(monthly ? { recurring: { interval: 'month' } } : {}),
          },
          quantity: 1,
        },
      ],
      success_url: `${origin}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?canceled=1`,
      allow_promotion_codes: true,
      // Only ask for a card when a payment is actually due now or in future. With a
      // 100%-off-forever coupon the checkout completes card-free (for comps / live
      // tests); normal paid signups still collect a card as usual.
      ...(monthly ? { payment_method_collection: 'if_required' } : {}),
    });
    return res.status(200).json({ url: session.url });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
