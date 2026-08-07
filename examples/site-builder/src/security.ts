/**
 * Security primitives shared by the builder API and every generated site.
 *
 * Nothing in here is model-generated. The agent writes copy; this file writes
 * the guarantees. Keeping them separate is the whole point of the example — an
 * LLM that can emit arbitrary HTML or arbitrary Worker code can also emit an
 * XSS payload or a route that leaks your Stripe key.
 */

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

/** Escape a string for interpolation into HTML text or a quoted attribute. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/** 128 bits of randomness, base64url — one per response, never reused. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Headers for a generated storefront.
 *
 * Generated pages ship zero JavaScript — the checkout is a plain HTML form — so
 * `script-src 'none'` is not aspirational, it holds. Styles are nonced rather
 * than `'unsafe-inline'`, which means injected `<style>` blocks are inert too.
 */
export function siteSecurityHeaders(
  nonce: string,
  paymentOrigins: string[]
): Record<string, string> {
  const formAction = ["'self'", ...paymentOrigins].join(" ");

  return {
    "Content-Security-Policy": [
      "default-src 'none'",
      `style-src 'nonce-${nonce}'`,
      "img-src https: data:",
      "font-src 'none'",
      "connect-src 'none'",
      "script-src 'none'",
      `form-action ${formAction}`,
      "base-uri 'none'",
      // 'self' so the builder UI can preview the site in an iframe. A real
      // deployment would use 'none'.
      "frame-ancestors 'self'"
    ].join("; "),
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy":
      "geolocation=(), camera=(), microphone=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin"
  };
}

/** Headers for the JSON builder API. Nothing here is ever rendered. */
export function apiSecurityHeaders(): Record<string, string> {
  return {
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store"
  };
}

export function withHeaders(
  response: Response,
  headers: Record<string, string>
): Response {
  const merged = new Headers(response.headers);
  for (const [key, value] of Object.entries(headers)) merged.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: merged
  });
}

const encoder = new TextEncoder();

export async function hmacSha256(
  secret: string,
  payload: string
): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", key, encoder.encode(payload));
}

export function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Constant-time string compare. A `===` on a signature leaks its prefix through
 * timing, which is enough to forge one given patience.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Stateless CSRF token: `<issuedAt>.<hmac>`. No storage, no session lookup, and
 * it expires on its own.
 */
export async function issueCsrfToken(
  secret: string,
  siteId: string
): Promise<string> {
  const issuedAt = Date.now().toString(36);
  const mac = toHex(await hmacSha256(secret, `${siteId}.${issuedAt}`));
  return `${issuedAt}.${mac}`;
}

const CSRF_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export async function verifyCsrfToken(
  secret: string,
  siteId: string,
  token: string
): Promise<boolean> {
  const [issuedAt, mac] = token.split(".");
  if (!issuedAt || !mac) return false;

  const age = Date.now() - Number.parseInt(issuedAt, 36);
  if (!Number.isFinite(age) || age < 0 || age > CSRF_MAX_AGE_MS) return false;

  const expected = toHex(await hmacSha256(secret, `${siteId}.${issuedAt}`));
  return timingSafeEqual(expected, mac);
}

/**
 * Reject cross-site state-changing requests outright. Belt to the CSRF token's
 * braces — a request with neither Origin nor Referer is not a browser form post.
 */
export function isSameOrigin(request: Request): boolean {
  const target = new URL(request.url).origin;
  const origin = request.headers.get("Origin");
  if (origin) return origin === target;

  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin === target;
    } catch {
      return false;
    }
  }
  return false;
}
