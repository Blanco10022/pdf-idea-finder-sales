# PDF Idea Finder — Sales Page

A premium landing page + Stripe checkout for the PDF Idea Finder app. Deploys on **Vercel** (static page + serverless functions). On payment it issues a single-use **license key** into the **same Turso database** the app reads, then sends the buyer to the app's registration with the key pre-filled.

## Flow
1. Buyer clicks **Get access** → `/api/checkout` creates a Stripe Checkout Session → redirect to Stripe.
2. After paying, Stripe redirects to `/success.html?session_id=…`.
3. `success.html` calls `/api/redeem`, which **verifies the payment server-side with Stripe**, mints a key into Turso (`license_keys`), records the subscription id in `purchases`, and returns the key.
4. Buyer is sent to `TOOL_URL/?key=…` → registers → using the app.

Key **issuance** is webhook-free (verified via the Stripe API on the success page, not a client redirect, so keys can't be faked; idempotent per Stripe session). Ongoing **access** for monthly subscriptions is kept in sync by a Stripe webhook — see below.

## Deploy on Vercel
1. Push this repo to GitHub.
2. In Vercel: **New Project** → import the repo (framework preset: **Other**).
3. Add environment variables:

| Var | Value |
|---|---|
| `STRIPE_SECRET_KEY` | your Stripe secret key (`sk_live_…` or `sk_test_…`) |
| `STRIPE_WEBHOOK_SECRET` | signing secret from the Stripe webhook (`whsec_…`) — see below |
| `PRICE_AMOUNT` | charge in the smallest unit (e.g. `900` = $9.00) |
| `PRICE_CURRENCY` | `usd`, `gbp`, `eur`, … |
| `PRODUCT_NAME` | shown on Stripe checkout, e.g. `PDF Idea Finder Monthly` |
| `BILLING` | `monthly` (subscription) or `one_time` |
| `PRICE_LABEL` | display-only text on the page, e.g. `$9/month` |
| `TURSO_DATABASE_URL` | **same** as the app's Turso DB |
| `TURSO_AUTH_TOKEN` | same Turso token |
| `TOOL_URL` | the live app URL, e.g. `https://pdf-idea-finder.onrender.com` |

The price is set **inline in code** (`price_data`) from `PRICE_AMOUNT`/`PRICE_CURRENCY`/`PRODUCT_NAME` — there is no product/price to create in the Stripe dashboard.

4. Deploy. (Static assets in `public/`, functions in `api/`.)

## Subscription lifecycle (monthly) — the webhook

`BILLING=monthly` starts a Stripe **subscription**. `api/webhook.js` keeps app access in sync with it:

| Stripe event | Action |
|---|---|
| `checkout.session.completed` | links the subscription id to the issued key (safety net) |
| `customer.subscription.deleted` | **revokes** the key (`license_keys.revoked_at`) and deletes the account's sessions → immediate logout |
| `customer.subscription.updated` → `canceled`/`unpaid`/`incomplete_expired` | **revokes** access |
| `customer.subscription.updated` → `active`/`trialing`/`past_due` | **restores** access |
| `invoice.payment_failed` | re-checks the subscription; revokes once it is unpaid |

The tool reads `license_keys.revoked_at`: a revoked key fails `hasActiveAccess`, so `/api/ideas` and `/api/guide` return **402** and the UI shows a "Renew subscription" screen (links to `SALES_URL` on the tool). Renewing flips `revoked_at` back to null.

**Set up the webhook (one time):**
1. Stripe dashboard → **Developers → Webhooks → Add endpoint**.
2. Endpoint URL: `https://YOUR-SALES-DOMAIN/api/webhook`.
3. Select events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`.
4. Copy the **Signing secret** (`whsec_…`) → set `STRIPE_WEBHOOK_SECRET` in Vercel → redeploy.
5. Do this in **both** test and live mode (each has its own signing secret).

## Customise
- `public/index.html` — copy, add your demo video embed (replace the placeholder), real reviews, and the price.
- Price shown (`PRICE_LABEL`) is display-only; the real charge comes from `PRICE_AMOUNT`/`PRICE_CURRENCY`.
