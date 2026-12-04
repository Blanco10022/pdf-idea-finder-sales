# PDF Idea Finder — Sales Page

A premium landing page + Stripe checkout for the PDF Idea Finder app. Deploys on **Vercel** (static page + serverless functions). On payment it issues a single-use **license key** into the **same Turso database** the app reads, then sends the buyer to the app's registration with the key pre-filled.

## Flow (no webhook needed)
1. Buyer clicks **Get access** → `/api/checkout` creates a Stripe Checkout Session → redirect to Stripe.
2. After paying, Stripe redirects to `/success.html?session_id=…`.
3. `success.html` calls `/api/redeem`, which **verifies the payment server-side with Stripe**, mints a key into Turso (`license_keys`), and returns it.
4. Buyer is sent to `TOOL_URL/?key=…` → registers → using the app.

Payment is verified via the Stripe API (not a client redirect), so keys can't be faked. Issuance is idempotent per Stripe session.

## Deploy on Vercel
1. Push this repo to GitHub.
2. In Vercel: **New Project** → import the repo (framework preset: **Other**).
3. Add environment variables:

| Var | Value |
|---|---|
| `STRIPE_SECRET_KEY` | your Stripe secret key (`sk_live_…` or `sk_test_…`) |
| `STRIPE_PRICE_ID` | the Price ID of your product (`price_…`) |
| `TURSO_DATABASE_URL` | **same** as the app's Turso DB |
| `TURSO_AUTH_TOKEN` | same Turso token |
| `TOOL_URL` | the live app URL, e.g. `https://pdf-idea-finder.onrender.com` |

4. Deploy. (Static assets in `public/`, functions in `api/`.)

## Monthly billing note

Billing is monthly (`BILLING=monthly`). Checkout starts a Stripe subscription and issues an access key. **To fully manage monthly access, the next tweak is subscription-lifecycle handling** — a Stripe webhook (`customer.subscription.deleted`, `invoice.payment_failed`) that marks the account inactive so access ends on cancel/non-payment. Until then, access does not auto-revoke on cancellation.

## Customise
- `public/index.html` — copy, add your demo video embed (replace the placeholder), real reviews, and the price.
- Price shown is display-only; the real charge comes from `STRIPE_PRICE_ID`.
