/**
 * Bindings and secrets available to the Worker.
 *
 * Both are optional so that a fresh `wrangler deploy` works with no setup —
 * the site renders, and the contact form tells you what is missing rather than
 * failing silently.
 */
interface Env {
  /** Signs contact-form tokens. `wrangler secret put FORM_SECRET` */
  FORM_SECRET?: string;
  /** Optional KV namespace for storing enquiries. */
  ENQUIRIES?: KVNamespace;
}
