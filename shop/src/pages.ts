import {
  formatPrice,
  type Product,
  shop,
  STATUS_LABELS
} from "./content";
import { escapeHtml } from "./security";

/** A product tile for the home page and shop grid. */
function card(product: Product): string {
  return `<li class="card">
    <a href="/shop/${escapeHtml(product.slug)}">
      <div class="thumb">${thumb(product)}</div>
      <h3>${escapeHtml(product.name)}${statusTag(product)}</h3>
      <p class="short">${escapeHtml(product.short)}</p>
      <p class="price">${escapeHtml(formatPrice(product.price))}</p>
    </a>
  </li>`;
}

function thumb(product: Product): string {
  if (product.image) {
    return `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy">`;
  }
  // No photo yet — show the initial rather than a broken image icon.
  return `<span class="placeholder" aria-hidden="true">${escapeHtml(
    product.name.trim().charAt(0).toUpperCase() || "?"
  )}</span>`;
}

function statusTag(product: Product): string {
  if (product.status === "available") return "";
  const className = product.status === "sold-out" ? "tag sold" : "tag";
  return `<span class="${className}">${escapeHtml(STATUS_LABELS[product.status])}</span>`;
}

export function homePage(): string {
  const featured = shop.products.filter((product) => product.featured);
  const shown = featured.length > 0 ? featured : shop.products.slice(0, 3);

  return `<div class="wrap">
  <section class="hero">
    <h1>${escapeHtml(shop.hero.headline)}</h1>
    <p>${escapeHtml(shop.hero.body)}</p>
    <a class="btn" href="/shop">See what's available</a>
  </section>

  <div class="section-head">
    <h2>Featured</h2>
    <a href="/shop">All products →</a>
  </div>
  <ul class="grid">
    ${shown.map(card).join("\n    ")}
  </ul>

  <div class="section-head">
    <h2>${escapeHtml(shop.about.heading)}</h2>
  </div>
  <div class="narrow">
    ${shop.about.paragraphs
      .map((text) => `<p>${escapeHtml(text)}</p>`)
      .join("\n    ")}
  </div>
</div>`;
}

export function shopPage(): string {
  if (shop.products.length === 0) {
    return `<div class="wrap prose">
  <h1>Shop</h1>
  <p>Nothing listed at the moment. Check back soon.</p>
</div>`;
  }

  return `<div class="wrap">
  <div class="section-head">
    <h2>Everything</h2>
    <span>${shop.products.length} item${shop.products.length === 1 ? "" : "s"}</span>
  </div>
  <ul class="grid">
    ${shop.products.map(card).join("\n    ")}
  </ul>
</div>`;
}

export function productPage(product: Product): string {
  const soldOut = product.status === "sold-out";

  return `<div class="wrap">
  <article class="product">
    <div class="media">${thumb(product)}</div>
    <div>
      <h1>${escapeHtml(product.name)}${statusTag(product)}</h1>
      <p class="price">${escapeHtml(formatPrice(product.price))}</p>
      ${product.description.map((text) => `<p>${escapeHtml(text)}</p>`).join("\n      ")}

      <div class="btn-row">
        ${
          soldOut
            ? `<button class="btn" type="button" disabled>Sold out</button>`
            : `<a class="btn" href="/contact?product=${encodeURIComponent(product.slug)}">Enquire about this</a>`
        }
        <a class="btn secondary" href="/shop">Back to shop</a>
      </div>

      ${
        product.details.length > 0
          ? `<dl class="details">
        ${product.details
          .map(
            (detail) =>
              `<div><dt>${escapeHtml(detail.label)}</dt><dd>${escapeHtml(detail.value)}</dd></div>`
          )
          .join("\n        ")}
      </dl>`
          : ""
      }
    </div>
  </article>

  <section class="narrow prose">
    <h2>${escapeHtml(shop.shipping.heading)}</h2>
    ${shop.shipping.paragraphs
      .map((text) => `<p>${escapeHtml(text)}</p>`)
      .join("\n    ")}
  </section>
</div>`;
}

export function aboutPage(): string {
  return `<div class="wrap prose narrow">
  <h1>${escapeHtml(shop.about.heading)}</h1>
  ${shop.about.paragraphs
    .map(
      (text, index) =>
        `<p${index === 0 ? ' class="lead"' : ""}>${escapeHtml(text)}</p>`
    )
    .join("\n  ")}

  <h2>${escapeHtml(shop.shipping.heading)}</h2>
  ${shop.shipping.paragraphs
    .map((text) => `<p>${escapeHtml(text)}</p>`)
    .join("\n  ")}

  <h2>Get in touch</h2>
  <p>Email <a href="mailto:${escapeHtml(shop.email)}">${escapeHtml(shop.email)}</a>, or use the <a href="/contact">contact form</a>.</p>
</div>`;
}

export type ContactState = {
  /** Null when FORM_SECRET is unset — the form is disabled rather than unsafe. */
  token: string | null;
  notice: "sent" | "error" | "rate-limited" | null;
  /** Pre-selected product slug from /contact?product=… */
  product: string | null;
  /** Preserved on error so a long message isn't lost. */
  values?: { name: string; email: string; message: string };
};

export function contactPage(state: ContactState): string {
  const values = state.values ?? { name: "", email: "", message: "" };

  return `<div class="wrap prose narrow">
  <h1>Contact</h1>
  <p class="lead">Questions about an item, a commission, or an order — send a message and you'll get a reply from ${escapeHtml(shop.email)}.</p>

  ${notice(state.notice)}

  ${
    state.token === null
      ? `<div class="notice bad">
    <strong>The form is switched off.</strong>
    <p style="margin:.5rem 0 0">Set the <code>FORM_SECRET</code> value to enable it — see the README. Until then, email <a href="mailto:${escapeHtml(shop.email)}">${escapeHtml(shop.email)}</a> directly.</p>
  </div>`
      : renderForm(state, values)
  }
</div>`;
}

function notice(kind: ContactState["notice"]): string {
  if (kind === "sent") {
    return `<div class="notice"><strong>Message sent.</strong> You'll get a reply as soon as possible.</div>`;
  }
  if (kind === "rate-limited") {
    return `<div class="notice bad"><strong>Too many messages.</strong> Try again in a few minutes, or email directly.</div>`;
  }
  if (kind === "error") {
    return `<div class="notice bad"><strong>That didn't send.</strong> Check the fields below and try again.</div>`;
  }
  return "";
}

function renderForm(
  state: ContactState,
  values: NonNullable<ContactState["values"]>
): string {
  const options = shop.products
    .map(
      (product) =>
        `<option value="${escapeHtml(product.slug)}"${
          product.slug === state.product ? " selected" : ""
        }>${escapeHtml(product.name)}</option>`
    )
    .join("\n        ");

  return `<form class="enquiry" method="POST" action="/contact">
    <input type="hidden" name="token" value="${escapeHtml(state.token ?? "")}">

    <div class="field">
      <label for="name">Your name</label>
      <input id="name" name="name" type="text" required maxlength="80" autocomplete="name" value="${escapeHtml(values.name)}">
    </div>

    <div class="field">
      <label for="email">Email</label>
      <input id="email" name="email" type="email" required maxlength="150" autocomplete="email" value="${escapeHtml(values.email)}">
    </div>

    <div class="field">
      <label for="product">About</label>
      <select id="product" name="product">
        <option value=""${state.product ? "" : " selected"}>General enquiry</option>
        ${options}
      </select>
    </div>

    <div class="field">
      <label for="message">Message</label>
      <textarea id="message" name="message" required maxlength="2000">${escapeHtml(values.message)}</textarea>
    </div>

    <div class="trap" aria-hidden="true">
      <label for="website">Leave this field empty</label>
      <input id="website" name="website" type="text" tabindex="-1" autocomplete="off">
    </div>

    <button class="btn" type="submit">Send message</button>
  </form>`;
}

export function notFoundPage(): string {
  return `<div class="wrap prose narrow">
  <h1>Not found</h1>
  <p>That page doesn't exist. Try the <a href="/shop">shop</a> or the <a href="/">home page</a>.</p>
</div>`;
}
