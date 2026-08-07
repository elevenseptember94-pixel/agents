import { getAgentByName, routeAgentRequest } from "agents";

import { SiteBuilderAgent } from "./agent";
import {
  apiSecurityHeaders,
  isSameOrigin,
  verifyCsrfToken,
  withHeaders
} from "./security";
import { verifyStripeSignature, type StripeEvent } from "./payments/stripe";
import {
  capturePaypalOrder,
  verifyPaypalWebhook,
  type PaypalEvent
} from "./payments/paypal";

export { SiteBuilderAgent };
export type { Order, SiteState, SiteStatus } from "./agent";

const SITE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

function json(body: unknown, status = 200): Response {
  return withHeaders(Response.json(body, { status }), apiSecurityHeaders());
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/checkout" && request.method === "POST") {
      return handleCheckout(request, env, url);
    }
    if (url.pathname === "/api/webhooks/stripe" && request.method === "POST") {
      return handleStripeWebhook(request, env);
    }
    if (url.pathname === "/api/webhooks/paypal" && request.method === "POST") {
      return handlePaypalWebhook(request, env);
    }
    if (url.pathname.startsWith("/preview/") && request.method === "GET") {
      return handlePreview(env, url);
    }

    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;

/** Serve a generated storefront. */
async function handlePreview(env: Env, url: URL): Promise<Response> {
  const siteId = url.pathname.slice("/preview/".length);
  if (!SITE_ID.test(siteId)) {
    return new Response("Not found", { status: 404 });
  }

  const checkout = url.searchParams.get("checkout");
  const agent = await getAgentByName(env.SiteBuilderAgent, siteId);
  return agent.renderPage(
    checkout === "success" || checkout === "cancelled" ? checkout : null
  );
}

/**
 * Handle the storefront's checkout form.
 *
 * Three gates before any money API is touched: same-origin, a valid CSRF token,
 * and a product id that exists in the site's own catalog. The request body
 * carries no price — see `SiteBuilderAgent.startCheckout`.
 */
async function handleCheckout(
  request: Request,
  env: Env,
  url: URL
): Promise<Response> {
  if (!isSameOrigin(request)) {
    return json({ error: "Cross-origin checkout rejected" }, 403);
  }

  const form = await request.formData();
  const siteId = String(form.get("site") ?? "");
  const productId = String(form.get("product") ?? "");
  const provider = String(form.get("provider") ?? "");
  const csrf = String(form.get("csrf") ?? "");

  if (!SITE_ID.test(siteId)) {
    return json({ error: "Unknown site" }, 400);
  }
  if (provider !== "stripe" && provider !== "paypal") {
    return json({ error: "Unknown payment provider" }, 400);
  }
  if (!env.SITE_SECRET) {
    return json({ error: "Server is missing SITE_SECRET" }, 500);
  }
  if (!(await verifyCsrfToken(env.SITE_SECRET, siteId, csrf))) {
    return json({ error: "Invalid or expired form token" }, 403);
  }

  try {
    const agent = await getAgentByName(env.SiteBuilderAgent, siteId);
    const { redirectUrl } = await agent.startCheckout({
      productId,
      provider,
      origin: env.PUBLIC_ORIGIN || url.origin
    });

    // 303 so the browser follows with GET rather than re-POSTing.
    return withHeaders(
      new Response(null, { status: 303, headers: { Location: redirectUrl } }),
      apiSecurityHeaders()
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("checkout failed", message);
    // Don't echo the provider's error text back to a buyer.
    return json({ error: "Could not start checkout" }, 502);
  }
}

/** `${siteId}:${orderId}` — set when the checkout was created. */
function siteIdFromReference(
  reference: string | null | undefined
): string | null {
  const siteId = reference?.split(":")[0];
  return siteId && SITE_ID.test(siteId) ? siteId : null;
}

async function handleStripeWebhook(
  request: Request,
  env: Env
): Promise<Response> {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return json({ error: "Server is missing STRIPE_WEBHOOK_SECRET" }, 500);
  }

  // Read the body as text and verify before parsing. Parsing first would mean
  // acting on bytes nobody has authenticated.
  const rawBody = await request.text();
  const verified = await verifyStripeSignature({
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    rawBody,
    signatureHeader: request.headers.get("Stripe-Signature")
  });

  if (!verified) {
    return json({ error: "Invalid signature" }, 400);
  }

  const event = JSON.parse(rawBody) as StripeEvent;

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const siteId =
      siteIdFromReference(session.client_reference_id) ??
      siteIdFromReference(session.metadata?.site_id);

    if (siteId && session.id && session.payment_status === "paid") {
      const agent = await getAgentByName(env.SiteBuilderAgent, siteId);
      await agent.markPaid("stripe", session.id);
    }
  }

  // Acknowledge every verified event, including ones we ignore — a non-2xx puts
  // the endpoint into Stripe's retry loop for no reason.
  return json({ received: true });
}

async function handlePaypalWebhook(
  request: Request,
  env: Env
): Promise<Response> {
  if (
    !env.PAYPAL_CLIENT_ID ||
    !env.PAYPAL_CLIENT_SECRET ||
    !env.PAYPAL_WEBHOOK_ID
  ) {
    return json({ error: "Server is missing PayPal credentials" }, 500);
  }

  const config = {
    clientId: env.PAYPAL_CLIENT_ID,
    clientSecret: env.PAYPAL_CLIENT_SECRET,
    webhookId: env.PAYPAL_WEBHOOK_ID,
    environment: env.PAYPAL_ENV
  };

  const rawBody = await request.text();
  const verified = await verifyPaypalWebhook({
    config,
    headers: request.headers,
    rawBody
  });

  if (!verified) {
    return json({ error: "Invalid signature" }, 400);
  }

  const event = JSON.parse(rawBody) as PaypalEvent;
  const siteId = siteIdFromReference(event.resource.custom_id);

  if (siteId) {
    const agent = await getAgentByName(env.SiteBuilderAgent, siteId);

    switch (event.event_type) {
      // Approval is consent, not money. Capture, then settle on the result.
      case "CHECKOUT.ORDER.APPROVED": {
        if (event.resource.id) {
          const { captured } = await capturePaypalOrder(
            config,
            event.resource.id
          );
          if (captured) await agent.markPaid("paypal", event.resource.id);
        }
        break;
      }
      case "PAYMENT.CAPTURE.COMPLETED": {
        const orderId =
          event.resource.supplementary_data?.related_ids?.order_id;
        if (orderId) await agent.markPaid("paypal", orderId);
        break;
      }
      case "BILLING.SUBSCRIPTION.ACTIVATED": {
        if (event.resource.id) {
          await agent.markPaid("paypal", event.resource.id);
        }
        break;
      }
    }
  }

  return json({ received: true });
}
