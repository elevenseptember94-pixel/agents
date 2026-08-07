# Site Builder

An agent that turns a one-paragraph brief into a working storefront with Stripe and PayPal checkout — where the model writes the copy and nothing else.

## The idea

Prompt-to-website tools usually have the model emit HTML, then serve it. That hands an LLM the ability to write `<script>` tags, forms, and links into a page you are about to show buyers. Add payments and it also hands it the ability to write a price.

This example splits the two:

|                                   | Who decides  | Enforced by                                                             |
| --------------------------------- | ------------ | ----------------------------------------------------------------------- |
| Copy, layout choice, theme        | The model    | `siteContentSchema` — closed enums, bounded strings, no URLs, no markup |
| Prices, currency, billing model   | The operator | `catalogSchema`, stored in agent state                                  |
| Page markup, CSP, checkout routes | Fixed code   | `render.ts`, `security.ts`, `payments/`                                 |

`generateObject` returns data. `renderSite` escapes every field on its way into HTML. There is no path from model output to executable markup.

## Run it

```sh
pnpm install
cp .env.example .env   # fill in at least OPENAI_API_KEY and SITE_SECRET
pnpm run start
```

The builder is at `http://localhost:5173`; generated sites are served from `/preview/<site-id>`.

Copy generation needs `OPENAI_API_KEY` and `SITE_SECRET`. Checkout additionally needs the Stripe or PayPal credentials below — you can generate and preview a site without them, the buttons just won't complete.

| Variable                                                                      | Needed for                                              |
| ----------------------------------------------------------------------------- | ------------------------------------------------------- |
| `OPENAI_API_KEY`                                                              | Generating copy                                         |
| `SITE_SECRET`                                                                 | Signing storefront CSRF tokens (`openssl rand -hex 32`) |
| `PUBLIC_ORIGIN`                                                               | Success/cancel URLs; falls back to the request origin   |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                  | Stripe checkout and webhooks                            |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, `PAYPAL_ENV` | PayPal checkout and webhooks                            |

For Stripe webhooks locally:

```sh
stripe listen --forward-to localhost:5173/api/webhooks/stripe
```

## The agent

One `SiteBuilderAgent` per site. It holds the brief, the generated copy, the catalog, and the order ledger in its own durable SQL store.

```ts
export class SiteBuilderAgent extends Agent<Env, SiteState> {
  @callable()
  async build(brief: string) {
    this.assertWithinRate("build");
    const content = await generateSiteContent({
      brief,
      catalog: this.state.catalog // prices the model never sees as editable
    });
    this.setState({ ...this.state, content, status: "ready" });
  }
}
```

## Security layers

Each of these is a separate file or function you can read on its own:

- **No script in generated pages.** Checkout is a plain `<form method="POST">` with two submit buttons, so `script-src 'none'` is real rather than aspirational. Styles are nonced — an injected `<style>` block is inert.
- **Escaping at the boundary.** `escapeHtml` on every interpolation in `render.ts`. The schema admits no URL fields at all, so there is no link for the model to point somewhere.
- **Full header set.** CSP with per-request nonce, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP, and a `form-action` allowlist naming only self plus the two payment origins.
- **Server-side price authority.** `POST /api/checkout` accepts `product`, `site`, `provider`, `csrf`. It does not accept an amount, so it cannot be given one.
- **Stateless CSRF tokens.** `<issuedAt>.<hmac>`, verified constant-time, two-hour expiry — plus a same-origin check that rejects requests with no `Origin` or `Referer` at all.
- **Verified webhooks.** Stripe's `t=...,v1=...` HMAC is checked against the _raw_ body before parsing, with a five-minute replay window and a constant-time compare. PayPal's certificate signature is verified server-to-server, with the cert URL pinned to `*.paypal.com`.
- **Idempotency.** `Idempotency-Key` / `PayPal-Request-Id` on creation, a unique index on `(provider, provider_ref)`, and `WHERE status != 'paid'` on settlement. Providers retry; the ledger doesn't care.
- **Rate limiting.** Sliding window per agent, in the agent's own SQL — 5 builds and 20 checkouts per minute.
- **Sandboxed preview.** The builder iframes the storefront with `sandbox="allow-forms allow-top-navigation-by-user-activation"`, on top of the page's own CSP.

Orders are only ever marked paid by a verified webhook. The success redirect shows a banner; it does not settle anything.

## Payment models

|              | Stripe                                                               | PayPal                                                        |
| ------------ | -------------------------------------------------------------------- | ------------------------------------------------------------- |
| One-time     | Checkout Session, `mode=payment`                                     | Orders v2, captured on `CHECKOUT.ORDER.APPROVED`              |
| Subscription | Checkout Session, `mode=subscription` with an inline recurring price | Billing Subscriptions — needs a `paypalPlanId` on the product |

PayPal has no inline recurring price, so a subscription product without `paypalPlanId` renders the card button only. That's `paypalSupports()` in `site-spec.ts`.

## Files

```
src/
  agent.ts        SiteBuilderAgent — state, catalog, orders, rate limits
  generate.ts     brief + catalog -> validated SiteContent
  site-spec.ts    zod schemas: what the model may write, what the operator owns
  render.ts       SiteContent -> escaped HTML
  security.ts     headers, escaping, HMAC, CSRF, constant-time compare
  payments/       stripe.ts, paypal.ts
  server.ts       routes: /api/checkout, /api/webhooks/*, /preview/*
```

## Related

- [`dynamic-workers`](../dynamic-workers) — running generated code in a sandboxed isolate, when you do want the model writing code
- [`github-webhook`](../github-webhook) — the same verify-then-parse webhook pattern
- [`x402`](../x402) — agent-to-agent payments over HTTP 402
