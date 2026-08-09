import { shop } from "./content";

export type Enquiry = {
  name: string;
  email: string;
  message: string;
  /** Product slug, or "" for a general enquiry. */
  product: string;
};

export type ValidationResult =
  | { ok: true; enquiry: Enquiry }
  | { ok: false; reason: "honeypot" | "invalid" };

/**
 * Deliberately strict. Everything here ends up in your inbox or your KV store,
 * so length caps are as much about keeping that readable as about safety.
 */
export function validateEnquiry(form: FormData): ValidationResult {
  // A person never sees this field, so anything in it is a bot. Fail quietly —
  // telling a bot why it was rejected only helps it try again.
  if (String(form.get("website") ?? "").trim() !== "") {
    return { ok: false, reason: "honeypot" };
  }

  const name = String(form.get("name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim();
  const message = String(form.get("message") ?? "").trim();
  const product = String(form.get("product") ?? "").trim();

  if (name.length < 1 || name.length > 80) return { ok: false, reason: "invalid" };
  if (email.length > 150 || !isEmail(email)) return { ok: false, reason: "invalid" };
  if (message.length < 1 || message.length > 2000) {
    return { ok: false, reason: "invalid" };
  }
  if (product !== "" && !shop.products.some((entry) => entry.slug === product)) {
    return { ok: false, reason: "invalid" };
  }

  return { ok: true, enquiry: { name, email, message, product } };
}

/**
 * Not RFC 5322 — that regex is famously unusable. This rejects the shapes that
 * are obviously not addresses and lets the rest through, which is the right
 * trade for a contact form.
 */
function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(value);
}

/**
 * Persist an enquiry.
 *
 * Writes to KV when the `ENQUIRIES` binding exists, and always logs so the
 * message is visible in `wrangler tail` even before you create the namespace.
 * Read them back with `wrangler kv key list --binding ENQUIRIES`.
 */
export async function storeEnquiry(
  env: Env,
  enquiry: Enquiry,
  meta: { country: string; userAgent: string }
): Promise<void> {
  const record = {
    ...enquiry,
    receivedAt: new Date().toISOString(),
    country: meta.country,
    userAgent: meta.userAgent.slice(0, 200)
  };

  console.log("enquiry", JSON.stringify(record));

  if (!env.ENQUIRIES) return;

  // Timestamp-prefixed so `kv key list` comes back in order.
  const key = `enquiry:${record.receivedAt}:${crypto.randomUUID().slice(0, 8)}`;
  await env.ENQUIRIES.put(key, JSON.stringify(record));
}
