/**
 * Security primitives. You should not need to edit this file to run the shop.
 *
 * The site serves no JavaScript at all, which is what makes `script-src 'none'`
 * below an actual guarantee rather than a wish. If you later add a script, take
 * the nonce from `renderPage` rather than opening the policy up to
 * `'unsafe-inline'` — that one change would undo most of this file.
 */

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

/** Escape for HTML text or a quoted attribute. Used on every dynamic value. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** 128 bits, base64url. One per response, never reused. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function securityHeaders(nonce: string): Record<string, string> {
  return {
    "Content-Security-Policy": [
      "default-src 'none'",
      `style-src 'nonce-${nonce}'`,
      // 'self' covers your product photos in public/images.
      "img-src 'self' https: data:",
      "script-src 'none'",
      "connect-src 'none'",
      "font-src 'none'",
      // Add your payment provider's checkout origin here when you wire up
      // payments, e.g. "form-action 'self' https://checkout.stripe.com".
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'"
    ].join("; "),
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy":
      "geolocation=(), camera=(), microphone=(), payment=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin"
  };
}

const encoder = new TextEncoder();

async function hmac(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payload)
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Constant-time compare. `===` on a token leaks its prefix through timing. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Stateless CSRF token: `<issuedAt>.<hmac>`. Nothing is stored, and it expires
 * on its own — no session table, no cleanup job.
 */
export async function issueFormToken(secret: string): Promise<string> {
  const issuedAt = Date.now().toString(36);
  return `${issuedAt}.${await hmac(secret, issuedAt)}`;
}

const TOKEN_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export async function verifyFormToken(
  secret: string,
  token: string
): Promise<boolean> {
  const [issuedAt, mac] = token.split(".");
  if (!issuedAt || !mac) return false;

  const age = Date.now() - Number.parseInt(issuedAt, 36);
  if (!Number.isFinite(age) || age < 0 || age > TOKEN_MAX_AGE_MS) return false;

  return timingSafeEqual(await hmac(secret, issuedAt), mac);
}

/** A form post from another site arrives without a matching Origin. Reject it. */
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

/**
 * Per-isolate sliding window. Cloudflare runs many isolates, so this is a speed
 * bump rather than a hard cap — it stops a single client hammering the form
 * without needing a KV namespace. The honeypot field catches the bots that
 * actually turn up.
 */
const submissions = new Map<string, number[]>();
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 10 * 60 * 1000;

export function withinRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const recent = (submissions.get(clientKey) ?? []).filter(
    (at) => now - at < RATE_WINDOW_MS
  );

  if (recent.length >= RATE_LIMIT) {
    submissions.set(clientKey, recent);
    return false;
  }

  recent.push(now);
  submissions.set(clientKey, recent);

  // Keep the map from growing without bound on a long-lived isolate.
  if (submissions.size > 5000) {
    for (const [key, times] of submissions) {
      if (times.every((at) => now - at >= RATE_WINDOW_MS)) {
        submissions.delete(key);
      }
    }
  }
  return true;
}
