import type { Product } from "../site-spec";

export type PaypalConfig = {
  clientId: string;
  clientSecret: string;
  webhookId: string;
  /** "sandbox" (default) or "live". */
  environment: string | undefined;
};

export type PaypalCheckout = { redirectUrl: string; providerRef: string };

export function paypalApiBase(config: PaypalConfig): string {
  return config.environment === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

/** The origin the buyer is redirected to — needed for the site's `form-action`. */
export function paypalCheckoutOrigin(config: PaypalConfig): string {
  return config.environment === "live"
    ? "https://www.paypal.com"
    : "https://www.sandbox.paypal.com";
}

async function accessToken(config: PaypalConfig): Promise<string> {
  const basic = btoa(`${config.clientId}:${config.clientSecret}`);
  const response = await fetch(`${paypalApiBase(config)}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });

  const payload = await response.json<{
    access_token?: string;
    error_description?: string;
  }>();

  if (!response.ok || !payload.access_token) {
    throw new Error(
      payload.error_description ?? `PayPal auth returned ${response.status}`
    );
  }
  return payload.access_token;
}

type PaypalLink = { rel: string; href: string };

function approveLink(links: PaypalLink[] | undefined): string {
  const link = links?.find((entry) => entry.rel === "approve");
  if (!link) throw new Error("PayPal did not return an approval link");
  return link.href;
}

/**
 * Start a PayPal checkout.
 *
 * One-time purchases use Orders v2 with an inline amount. Subscriptions use
 * Billing Subscriptions against a plan the operator created ahead of time —
 * PayPal has no inline recurring price, which is why `paypalPlanId` exists on
 * the product. As with Stripe, the amount comes from the catalog.
 */
export async function createPaypalCheckout(options: {
  config: PaypalConfig;
  product: Product;
  siteId: string;
  orderId: string;
  origin: string;
}): Promise<PaypalCheckout> {
  const { config, product, siteId, orderId, origin } = options;
  const token = await accessToken(config);
  const base = paypalApiBase(config);

  const returnUrl = `${origin}/preview/${siteId}?checkout=success`;
  const cancelUrl = `${origin}/preview/${siteId}?checkout=cancelled`;

  if (product.model === "subscription") {
    if (!product.paypalPlanId) {
      throw new Error(
        `Product "${product.id}" has no paypalPlanId — PayPal cannot bill it`
      );
    }

    const response = await fetch(`${base}/v1/billing/subscriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "PayPal-Request-Id": orderId
      },
      body: JSON.stringify({
        plan_id: product.paypalPlanId,
        custom_id: `${siteId}:${orderId}`,
        application_context: {
          return_url: returnUrl,
          cancel_url: cancelUrl,
          user_action: "SUBSCRIBE_NOW"
        }
      })
    });

    const payload = await response.json<{
      id?: string;
      links?: PaypalLink[];
      message?: string;
    }>();

    if (!response.ok || !payload.id) {
      throw new Error(
        payload.message ?? `PayPal subscription returned ${response.status}`
      );
    }
    return {
      redirectUrl: approveLink(payload.links),
      providerRef: payload.id
    };
  }

  const response = await fetch(`${base}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      // PayPal's idempotency key. Same role as Stripe's.
      "PayPal-Request-Id": orderId
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: orderId,
          custom_id: `${siteId}:${orderId}`,
          description: product.name.slice(0, 127),
          amount: {
            currency_code: product.currency,
            value: (product.amount / 100).toFixed(2)
          }
        }
      ],
      application_context: {
        return_url: returnUrl,
        cancel_url: cancelUrl,
        shipping_preference: "NO_SHIPPING",
        user_action: "PAY_NOW"
      }
    })
  });

  const payload = await response.json<{
    id?: string;
    links?: PaypalLink[];
    message?: string;
  }>();

  if (!response.ok || !payload.id) {
    throw new Error(
      payload.message ?? `PayPal order returned ${response.status}`
    );
  }

  return { redirectUrl: approveLink(payload.links), providerRef: payload.id };
}

/** Capture an approved order. Idempotent on PayPal's side via the order id. */
export async function capturePaypalOrder(
  config: PaypalConfig,
  paypalOrderId: string
): Promise<{ captured: boolean; status: string }> {
  const token = await accessToken(config);
  const response = await fetch(
    `${paypalApiBase(config)}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "PayPal-Request-Id": `capture-${paypalOrderId}`
      }
    }
  );

  const payload = await response.json<{ status?: string; message?: string }>();
  if (!response.ok) {
    throw new Error(
      payload.message ?? `PayPal capture returned ${response.status}`
    );
  }
  return {
    captured: payload.status === "COMPLETED",
    status: payload.status ?? "UNKNOWN"
  };
}

export type PaypalEvent = {
  id: string;
  event_type: string;
  resource: {
    id?: string;
    custom_id?: string;
    status?: string;
    supplementary_data?: { related_ids?: { order_id?: string } };
  };
};

/**
 * Verify a PayPal webhook.
 *
 * Unlike Stripe, PayPal signs with a rotating certificate rather than a shared
 * secret, so verification is a server-to-server call rather than a local HMAC.
 * The event body still has to be forwarded byte-for-byte, hence the parsed
 * object plus the raw text.
 */
export async function verifyPaypalWebhook(options: {
  config: PaypalConfig;
  headers: Headers;
  rawBody: string;
}): Promise<boolean> {
  const { config, headers, rawBody } = options;

  const transmissionId = headers.get("paypal-transmission-id");
  const transmissionTime = headers.get("paypal-transmission-time");
  const transmissionSig = headers.get("paypal-transmission-sig");
  const certUrl = headers.get("paypal-cert-url");
  const authAlgo = headers.get("paypal-auth-algo");

  if (
    !transmissionId ||
    !transmissionTime ||
    !transmissionSig ||
    !certUrl ||
    !authAlgo
  ) {
    return false;
  }

  // The cert always comes from PayPal. Refusing anything else stops an attacker
  // pointing verification at a certificate they control.
  const certHost = new URL(certUrl).hostname;
  if (certHost !== "api.paypal.com" && !certHost.endsWith(".paypal.com")) {
    return false;
  }

  const token = await accessToken(config);
  const response = await fetch(
    `${paypalApiBase(config)}/v1/notifications/verify-webhook-signature`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        auth_algo: authAlgo,
        cert_url: certUrl,
        transmission_id: transmissionId,
        transmission_sig: transmissionSig,
        transmission_time: transmissionTime,
        webhook_id: config.webhookId,
        webhook_event: JSON.parse(rawBody)
      })
    }
  );

  if (!response.ok) return false;
  const payload = await response.json<{ verification_status?: string }>();
  return payload.verification_status === "SUCCESS";
}
