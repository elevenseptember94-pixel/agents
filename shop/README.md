# Your shop

A small shop site that runs on Cloudflare Workers. Server-rendered HTML, no JavaScript sent to the browser, no build step, no framework.

Pages: home, shop, one page per product, about, contact. Plus `robots.txt` and a `sitemap.xml` generated from your product list.

## Make it yours

**Everything lives in one file: [`src/content.ts`](src/content.ts).** Shop name, tagline, email, about text, shipping policy, and the full product list. Edit that file and the whole site updates — you should not need to touch anything else.

```ts
export const shop: Shop = {
  name: "Your Shop Name",
  tagline: "A short line about what you make",
  email: "hello@example.com",
  ...
  products: [
    {
      slug: "sample-product-one",   // becomes /shop/sample-product-one
      name: "Sample Product One",
      price: 3800,                  // £38.00 — minor units, whole numbers
      status: "available",          // available | made-to-order | sold-out
      featured: true                // shows on the home page
      ...
    }
  ]
};
```

Prices are integers in pence (or cents). `3800` is £38.00. Never write `38.00` — floats and money do not mix, and this is also the format Stripe expects when you add checkout.

### Product photos

Drop image files into `public/images/`, then point at them:

```ts
image: "/images/my-product.jpg"
```

Products with no `image` show a lettered placeholder tile, so the site looks finished before your photos are.

## Run it locally

```sh
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

Open http://localhost:8787.

## Put it online

```sh
npx wrangler login
npm run deploy
```

That gives you `shop.<your-subdomain>.workers.dev`. Change `name` in `wrangler.jsonc` to change that first part.

Then turn on the contact form:

```sh
openssl rand -hex 32              # copy the output
npx wrangler secret put FORM_SECRET
```

Until you do, the contact page says the form is off and shows your email instead. That is deliberate — it fails closed rather than accepting unsigned submissions.

### Your own domain

Cloudflare dashboard → Workers & Pages → your worker → Settings → Domains & Routes → Add custom domain. The certificate is issued automatically.

### Keeping the enquiries

By default, contact messages go to the logs (`npx wrangler tail`). To keep them:

```sh
npx wrangler kv namespace create ENQUIRIES
```

Paste the id it prints into the commented-out `kv_namespaces` block in `wrangler.jsonc`, redeploy, and read them back with:

```sh
npx wrangler kv key list --binding ENQUIRIES --remote
```

## Adding payments later

The site is built so this is an addition, not a rewrite:

1. Prices are already integers in minor units — pass `product.price` straight to Stripe.
2. Add a checkout route in `src/index.ts` that takes a **product slug**, looks the price up via `findProduct()`, and creates a Checkout Session server-side. Never accept an amount from the browser.
3. Swap the product page's "Enquire about this" link for a `<form method="POST" action="/checkout">` with a hidden slug — the same shape as the contact form.
4. Add the checkout origin to `form-action` in `src/security.ts`, e.g. `form-action 'self' https://checkout.stripe.com`.
5. Settle orders from a **signature-verified webhook**, not from the success redirect. A buyer can visit the success URL without paying.

## What's already hardened

- **No JavaScript is served.** Every page is plain HTML and CSS, which is what makes `script-src 'none'` a real guarantee rather than a stated intention.
- **Escaping.** Every value from `content.ts` goes through `escapeHtml` on the way into the page.
- **Headers.** CSP with a per-request nonce, HSTS with preload, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrer-Policy`, `Permissions-Policy`, COOP and CORP.
- **The contact form** has four gates, cheapest first: a same-origin check, a rate limit, a signed and expiring form token, then field validation with a honeypot. Bots that fill the hidden field get a success page and are silently discarded.
- **A typo'd link can't become a script.** Social URLs in `content.ts` are restricted to `https:` and `mailto:`.

The rate limiter is per-isolate and in memory, so under heavy distributed traffic it is a speed bump rather than a hard cap — the honeypot and the signed token do the real work. If you ever need a strict limit, move the counter into the `ENQUIRIES` KV namespace.

## Files

```
src/
  content.ts     ← EDIT THIS. Shop details, products, prices, copy.
  index.ts       Routing, the contact POST handler, sitemap
  pages.ts       Page bodies: home, shop, product, about, contact, 404
  layout.ts      Header, footer, <head>
  styles.ts      The stylesheet
  enquiries.ts   Contact form validation and storage
  security.ts    Headers, escaping, CSRF tokens, rate limit
public/
  favicon.ico    Replace with your own
  images/        Product photos go here
```
