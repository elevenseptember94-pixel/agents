import { Agent, callable } from "agents";

import { generateSiteContent } from "./generate";
import { renderSite, type CheckoutBanner } from "./render";
import { issueCsrfToken, newNonce, siteSecurityHeaders } from "./security";
import {
  catalogSchema,
  DEFAULT_CATALOG,
  type Product,
  type SiteContent
} from "./site-spec";
import { createStripeCheckout } from "./payments/stripe";
import {
  createPaypalCheckout,
  paypalCheckoutOrigin,
  type PaypalConfig
} from "./payments/paypal";

export type SiteStatus = "empty" | "generating" | "ready" | "error";

export type SiteState = {
  brief: string;
  content: SiteContent | null;
  catalog: Product[];
  status: SiteStatus;
  error: string | null;
  updatedAt: string | null;
};

export type Order = {
  id: string;
  provider: "stripe" | "paypal";
  providerRef: string | null;
  productId: string;
  amount: number;
  currency: string;
  status: "pending" | "paid" | "failed";
  createdAt: string;
  paidAt: string | null;
};

/** Builds and generation are expensive; checkouts touch a payment API. */
const RATE_LIMITS = {
  build: { limit: 5, windowMs: 60_000 },
  checkout: { limit: 20, windowMs: 60_000 }
} as const;

/**
 * One agent per site. Holds the brief, the generated copy, the operator's
 * catalog, and the order ledger — all of it durable, all of it scoped to a
 * single site so one tenant's traffic can't touch another's.
 */
export class SiteBuilderAgent extends Agent<Env, SiteState> {
  initialState: SiteState = {
    brief: "",
    content: null,
    catalog: DEFAULT_CATALOG,
    status: "empty",
    error: null,
    updatedAt: null
  };

  async onStart() {
    this.sql`
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        provider_ref TEXT,
        product_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        paid_at TEXT
      )
    `;
    // Makes webhook replays a no-op instead of a duplicate order.
    this.sql`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_provider_ref
        ON orders(provider, provider_ref)
    `;
    this.sql`
      CREATE TABLE IF NOT EXISTS rate_events (
        bucket TEXT NOT NULL,
        at INTEGER NOT NULL
      )
    `;
  }

  // ---------------------------------------------------------------- builder

  @callable()
  async setCatalog(catalog: unknown) {
    const parsed = catalogSchema.safeParse(catalog);
    if (!parsed.success) {
      throw new Error(`Invalid catalog: ${parsed.error.issues[0]?.message}`);
    }

    const ids = new Set(parsed.data.map((product) => product.id));
    if (ids.size !== parsed.data.length) {
      throw new Error("Invalid catalog: duplicate product ids");
    }
    for (const product of parsed.data) {
      if (product.model === "subscription" && !product.interval) {
        throw new Error(`Product "${product.id}" needs a billing interval`);
      }
    }

    this.setState({ ...this.state, catalog: parsed.data });
    return parsed.data;
  }

  @callable()
  async build(brief: string) {
    const trimmed = brief.trim();
    if (trimmed.length < 10 || trimmed.length > 2000) {
      throw new Error("Brief must be between 10 and 2000 characters");
    }
    this.assertWithinRate("build");

    this.setState({
      ...this.state,
      brief: trimmed,
      status: "generating",
      error: null
    });

    try {
      const content = await generateSiteContent({
        brief: trimmed,
        catalog: this.state.catalog
      });

      this.setState({
        ...this.state,
        brief: trimmed,
        content,
        status: "ready",
        error: null,
        updatedAt: new Date().toISOString()
      });
      return content;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setState({ ...this.state, status: "error", error: message });
      throw error;
    }
  }

  @callable()
  async listOrders(): Promise<Order[]> {
    const rows = [
      ...this.sql<{
        id: string;
        provider: string;
        provider_ref: string | null;
        product_id: string;
        amount: number;
        currency: string;
        status: string;
        created_at: string;
        paid_at: string | null;
      }>`SELECT * FROM orders ORDER BY created_at DESC LIMIT 50`
    ];

    return rows.map((row) => ({
      id: row.id,
      provider: row.provider as Order["provider"],
      providerRef: row.provider_ref,
      productId: row.product_id,
      amount: row.amount,
      currency: row.currency,
      status: row.status as Order["status"],
      createdAt: row.created_at,
      paidAt: row.paid_at
    }));
  }

  // ------------------------------------------------------------- rendering

  /** Render the storefront with its own CSP, nonce, and a fresh CSRF token. */
  async renderPage(banner: CheckoutBanner): Promise<Response> {
    if (this.state.status !== "ready" || !this.state.content) {
      return new Response("This site has not been generated yet.", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }

    const nonce = newNonce();
    const html = renderSite({
      siteId: this.name,
      content: this.state.content,
      catalog: this.state.catalog,
      csrfToken: await issueCsrfToken(this.siteSecret(), this.name),
      nonce,
      banner
    });

    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        ...siteSecurityHeaders(nonce, [
          "https://checkout.stripe.com",
          paypalCheckoutOrigin(this.paypalConfig())
        ])
      }
    });
  }

  // -------------------------------------------------------------- payments

  /**
   * Start a checkout for a catalog product.
   *
   * Takes a product id. Not an amount, not a currency, not a plan — those are
   * read from state, which the browser cannot write.
   */
  async startCheckout(options: {
    productId: string;
    provider: "stripe" | "paypal";
    origin: string;
  }): Promise<{ redirectUrl: string }> {
    this.assertWithinRate("checkout");

    const product = this.state.catalog.find(
      (entry) => entry.id === options.productId
    );
    if (!product) throw new Error("Unknown product");

    const orderId = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    this.sql`
      INSERT INTO orders (id, provider, provider_ref, product_id, amount, currency, status, created_at, paid_at)
      VALUES (${orderId}, ${options.provider}, NULL, ${product.id}, ${product.amount}, ${product.currency}, 'pending', ${createdAt}, NULL)
    `;

    try {
      const checkout =
        options.provider === "stripe"
          ? await createStripeCheckout({
              secretKey: this.requireEnv("STRIPE_SECRET_KEY"),
              product,
              siteId: this.name,
              orderId,
              origin: options.origin
            })
          : await createPaypalCheckout({
              config: this.paypalConfig(),
              product,
              siteId: this.name,
              orderId,
              origin: options.origin
            });

      this.sql`
        UPDATE orders SET provider_ref = ${checkout.providerRef} WHERE id = ${orderId}
      `;
      return { redirectUrl: checkout.redirectUrl };
    } catch (error) {
      this.sql`UPDATE orders SET status = 'failed' WHERE id = ${orderId}`;
      throw error;
    }
  }

  /**
   * Settle an order from a verified webhook.
   *
   * Idempotent by construction: the `WHERE status != 'paid'` means a redelivered
   * event updates nothing. Providers retry, and they retry a lot.
   */
  async markPaid(
    provider: "stripe" | "paypal",
    providerRef: string
  ): Promise<boolean> {
    const rows = [
      ...this.sql<{
        id: string;
      }>`SELECT id FROM orders WHERE provider = ${provider} AND provider_ref = ${providerRef} AND status != 'paid'`
    ];
    if (rows.length === 0) return false;

    this.sql`
      UPDATE orders SET status = 'paid', paid_at = ${new Date().toISOString()}
      WHERE provider = ${provider} AND provider_ref = ${providerRef}
    `;
    return true;
  }

  paypalConfig(): PaypalConfig {
    return {
      clientId: this.requireEnv("PAYPAL_CLIENT_ID"),
      clientSecret: this.requireEnv("PAYPAL_CLIENT_SECRET"),
      webhookId: this.env.PAYPAL_WEBHOOK_ID ?? "",
      environment: this.env.PAYPAL_ENV
    };
  }

  siteSecret(): string {
    return this.requireEnv("SITE_SECRET");
  }

  // ----------------------------------------------------------------- misc

  private requireEnv(key: keyof Env): string {
    const value = this.env[key];
    if (typeof value !== "string" || value.length === 0) {
      throw new Error(`Missing ${String(key)} — see .env.example`);
    }
    return value;
  }

  /** Sliding-window limiter, per agent, in the agent's own SQL store. */
  private assertWithinRate(bucket: keyof typeof RATE_LIMITS) {
    const { limit, windowMs } = RATE_LIMITS[bucket];
    const now = Date.now();
    const cutoff = now - windowMs;

    this
      .sql`DELETE FROM rate_events WHERE bucket = ${bucket} AND at < ${cutoff}`;
    const [row] = [
      ...this.sql<{
        count: number;
      }>`SELECT COUNT(*) AS count FROM rate_events WHERE bucket = ${bucket}`
    ];

    if ((row?.count ?? 0) >= limit) {
      throw new Error(
        `Rate limit reached for "${bucket}" — ${limit} per ${windowMs / 1000}s`
      );
    }
    this.sql`INSERT INTO rate_events (bucket, at) VALUES (${bucket}, ${now})`;
  }
}
