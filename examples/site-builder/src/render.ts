import { escapeHtml } from "./security";
import {
  formatMoney,
  paypalSupports,
  type Product,
  type SiteContent
} from "./site-spec";

const THEMES = {
  slate: { bg: "#0f172a", panel: "#1e293b", ink: "#e2e8f0", accent: "#38bdf8" },
  emerald: {
    bg: "#052e2b",
    panel: "#064e3b",
    ink: "#d1fae5",
    accent: "#34d399"
  },
  violet: {
    bg: "#1e1b3a",
    panel: "#2e2a55",
    ink: "#ede9fe",
    accent: "#a78bfa"
  },
  amber: { bg: "#26200f", panel: "#3f3218", ink: "#fef3c7", accent: "#fbbf24" }
} as const;

export type CheckoutBanner = "success" | "cancelled" | null;

export type RenderOptions = {
  siteId: string;
  content: SiteContent;
  catalog: Product[];
  csrfToken: string;
  nonce: string;
  banner: CheckoutBanner;
};

/**
 * Turn validated content plus an operator catalog into a page.
 *
 * Every interpolation goes through `escapeHtml`. There is no path by which
 * model output reaches the browser as markup — the model produced strings, and
 * strings are all that come out the other side.
 */
export function renderSite(options: RenderOptions): string {
  const { siteId, content, catalog, csrfToken, nonce, banner } = options;
  const theme = THEMES[content.theme];
  const blurbs = new Map(
    content.productCopy.map((copy) => [copy.productId, copy.blurb])
  );

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(content.siteName)}</title>
<meta name="description" content="${escapeHtml(content.tagline)}">
<style nonce="${nonce}">
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font: 16px/1.6 ui-sans-serif, system-ui, -apple-system, sans-serif;
    background: ${theme.bg};
    color: ${theme.ink};
  }
  .wrap { max-width: 60rem; margin: 0 auto; padding: 0 1.5rem; }
  header { padding: 4.5rem 0 3rem; text-align: center; }
  h1 { font-size: clamp(2rem, 5vw, 3.25rem); line-height: 1.15; margin: 0 0 1rem; }
  .tagline { opacity: .7; text-transform: uppercase; letter-spacing: .12em; font-size: .75rem; margin: 0 0 1.5rem; }
  .lede { font-size: 1.125rem; opacity: .85; max-width: 40rem; margin: 0 auto; }
  h2 { font-size: 1.5rem; margin: 3.5rem 0 1.5rem; }
  .grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); }
  .card { background: ${theme.panel}; border-radius: .875rem; padding: 1.5rem; }
  .card h3 { margin: 0 0 .5rem; font-size: 1.0625rem; }
  .card p { margin: 0; opacity: .8; font-size: .9375rem; }
  .price { font-size: 2rem; font-weight: 700; color: ${theme.accent}; margin: .75rem 0; }
  .buy { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: 1.25rem; }
  button {
    font: inherit; font-weight: 600; cursor: pointer;
    border: 0; border-radius: .5rem; padding: .6875rem 1.125rem;
    background: ${theme.accent}; color: ${theme.bg};
  }
  button.alt { background: transparent; color: ${theme.ink}; box-shadow: inset 0 0 0 1px currentColor; }
  form { margin: 0; }
  .faq dt { font-weight: 600; margin-top: 1.25rem; }
  .faq dd { margin: .375rem 0 0; opacity: .8; }
  .banner { border-radius: .625rem; padding: .875rem 1.125rem; margin: 1.5rem 0 0; background: ${theme.panel}; }
  footer { margin: 4rem 0 3rem; padding-top: 1.5rem; border-top: 1px solid rgba(255,255,255,.12); font-size: .8125rem; opacity: .6; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <p class="tagline">${escapeHtml(content.tagline)}</p>
    <h1>${escapeHtml(content.heroHeadline)}</h1>
    <p class="lede">${escapeHtml(content.heroBody)}</p>
    ${renderBanner(banner)}
  </header>

  <h2>Why ${escapeHtml(content.siteName)}</h2>
  <div class="grid">
    ${content.features
      .map(
        (feature) => `<div class="card">
      <h3>${escapeHtml(feature.title)}</h3>
      <p>${escapeHtml(feature.body)}</p>
    </div>`
      )
      .join("\n    ")}
  </div>

  <h2>Pricing</h2>
  <div class="grid">
    ${catalog
      .map((product) =>
        renderProduct(product, blurbs.get(product.id), siteId, csrfToken)
      )
      .join("\n    ")}
  </div>

  ${renderFaq(content.faq)}

  <footer>${escapeHtml(content.footerNote)}</footer>
</div>
</body>
</html>`;
}

function renderBanner(banner: CheckoutBanner): string {
  if (banner === "success") {
    return `<p class="banner">Payment received — thank you. A receipt is on its way.</p>`;
  }
  if (banner === "cancelled") {
    return `<p class="banner">Checkout cancelled. Nothing was charged.</p>`;
  }
  return "";
}

function renderProduct(
  product: Product,
  blurb: string | undefined,
  siteId: string,
  csrfToken: string
): string {
  // Two submit buttons sharing one `name` — the browser sends whichever was
  // clicked. No JavaScript is involved in taking a payment.
  const paypalButton = paypalSupports(product)
    ? `<button class="alt" type="submit" name="provider" value="paypal">PayPal</button>`
    : "";

  return `<div class="card">
      <h3>${escapeHtml(product.name)}</h3>
      <p class="price">${escapeHtml(formatMoney(product))}</p>
      <p>${escapeHtml(blurb ?? product.description)}</p>
      <form class="buy" method="POST" action="/api/checkout">
        <input type="hidden" name="site" value="${escapeHtml(siteId)}">
        <input type="hidden" name="product" value="${escapeHtml(product.id)}">
        <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">
        <button type="submit" name="provider" value="stripe">Pay with card</button>
        ${paypalButton}
      </form>
    </div>`;
}

function renderFaq(faq: SiteContent["faq"]): string {
  if (faq.length === 0) return "";
  return `<h2>Questions</h2>
  <dl class="faq">
    ${faq
      .map(
        (entry) => `<dt>${escapeHtml(entry.question)}</dt>
    <dd>${escapeHtml(entry.answer)}</dd>`
      )
      .join("\n    ")}
  </dl>`;
}
