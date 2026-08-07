import { hmacSha256, timingSafeEqual, toHex } from "../security";
import type { Product } from "../site-spec";

const STRIPE_API = "https://api.stripe.com/v1";
const STRIPE_API_VERSION = "2024-06-20";

export type StripeCheckout = { redirectUrl: string; providerRef: string };

/**
 * Create a Checkout Session.
 *
 * The price is built from the operator catalog, on the server. The browser
 * sends a product id; it never sends an amount, so it can never choose one.
 *
 * `Idempotency-Key` is the order id: a double-submitted form produces one
 * session, not two.
 */
export async function createStripeCheckout(options: {
  secretKey: string;
  product: Product;
  siteId: string;
  orderId: string;
  origin: string;
}): Promise<StripeCheckout> {
  const { secretKey, product, siteId, orderId, origin } = options;
  const subscription = product.model === "subscription";

  const body = new URLSearchParams({
    mode: subscription ? "subscription" : "payment",
    success_url: `${origin}/preview/${siteId}?checkout=success`,
    cancel_url: `${origin}/preview/${siteId}?checkout=cancelled`,
    client_reference_id: `${siteId}:${orderId}`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": product.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]": String(product.amount),
    "line_items[0][price_data][product_data][name]": product.name,
    "metadata[site_id]": siteId,
    "metadata[order_id]": orderId
  });

  if (subscription) {
    body.set(
      "line_items[0][price_data][recurring][interval]",
      product.interval ?? "month"
    );
    body.set("subscription_data[metadata][site_id]", siteId);
    body.set("subscription_data[metadata][order_id]", orderId);
  }

  const response = await fetch(`${STRIPE_API}/checkout/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": STRIPE_API_VERSION,
      "Idempotency-Key": orderId
    },
    body
  });

  const payload = await response.json<{
    id?: string;
    url?: string;
    error?: { message?: string };
  }>();

  if (!response.ok || !payload.url || !payload.id) {
    throw new Error(
      payload.error?.message ?? `Stripe returned ${response.status}`
    );
  }

  return { redirectUrl: payload.url, providerRef: payload.id };
}

/** Reject webhooks whose timestamp is more than five minutes off. */
const REPLAY_TOLERANCE_SECONDS = 300;

/**
 * Verify a `Stripe-Signature` header against the raw request body.
 *
 * Two things matter and both are easy to get wrong: the body must be the exact
 * bytes Stripe sent (parse *after* verifying, never before), and the compare
 * must be constant-time.
 */
export async function verifyStripeSignature(options: {
  webhookSecret: string;
  rawBody: string;
  signatureHeader: string | null;
  now?: number;
}): Promise<boolean> {
  const { webhookSecret, rawBody, signatureHeader } = options;
  if (!signatureHeader) return false;

  let timestamp: string | null = null;
  const signatures: string[] = [];

  for (const part of signatureHeader.split(",")) {
    const [key, value] = part.trim().split("=", 2);
    if (key === "t") timestamp = value;
    else if (key === "v1" && value) signatures.push(value);
  }

  if (!timestamp || signatures.length === 0) return false;

  const now = options.now ?? Math.floor(Date.now() / 1000);
  const age = now - Number.parseInt(timestamp, 10);
  if (!Number.isFinite(age) || Math.abs(age) > REPLAY_TOLERANCE_SECONDS) {
    return false;
  }

  const expected = toHex(
    await hmacSha256(webhookSecret, `${timestamp}.${rawBody}`)
  );

  // Compare against every v1 so key rotation doesn't drop live events.
  return signatures.some((signature) => timingSafeEqual(expected, signature));
}

export type StripeEvent = {
  id: string;
  type: string;
  data: {
    object: {
      id?: string;
      client_reference_id?: string | null;
      payment_status?: string;
      amount_total?: number | null;
      currency?: string | null;
      metadata?: Record<string, string> | null;
    };
  };
};
