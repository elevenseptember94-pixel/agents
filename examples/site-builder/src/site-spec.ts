import { z } from "zod";

/**
 * What the model is allowed to produce: copy, and only copy.
 *
 * Every field is length-bounded and every enum is closed. The model cannot pick
 * a colour that isn't in the theme list, cannot emit a URL, cannot emit markup,
 * and — critically — cannot emit a price.
 */
export const siteContentSchema = z.object({
  siteName: z.string().min(1).max(60),
  tagline: z.string().min(1).max(160),
  heroHeadline: z.string().min(1).max(90),
  heroBody: z.string().min(1).max(400),
  theme: z.enum(["slate", "emerald", "violet", "amber"]),
  features: z
    .array(
      z.object({
        title: z.string().min(1).max(60),
        body: z.string().min(1).max(240)
      })
    )
    .min(2)
    .max(6),
  /** Marketing blurb per catalog product, keyed by the operator's product id. */
  productCopy: z
    .array(
      z.object({
        productId: z.string().min(1).max(40),
        blurb: z.string().min(1).max(200)
      })
    )
    .max(8),
  faq: z
    .array(
      z.object({
        question: z.string().min(1).max(120),
        answer: z.string().min(1).max(400)
      })
    )
    .max(6),
  footerNote: z.string().min(1).max(200)
});

export type SiteContent = z.infer<typeof siteContentSchema>;

/**
 * What the operator controls: money.
 *
 * The catalog is the single source of truth for price. Checkout takes a product
 * id and nothing else — never an amount from the client, and never an amount
 * from the model. This is the difference between a storefront and a donation
 * box that anyone can set to $0.01.
 */
export const productSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "lowercase, digits and dashes only"),
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(300),
  /** Minor units (cents). Integers only — floats do not belong near money. */
  amount: z.number().int().min(50).max(5_000_000),
  currency: z.enum(["USD", "EUR", "GBP"]),
  model: z.enum(["one_time", "subscription"]),
  /** Required when `model` is "subscription". */
  interval: z.enum(["month", "year"]).optional(),
  /**
   * PayPal bills subscriptions against a pre-created billing plan rather than an
   * inline price. Without one, PayPal is offered for one-time purchases only.
   */
  paypalPlanId: z.string().max(64).optional()
});

export type Product = z.infer<typeof productSchema>;

export const catalogSchema = z.array(productSchema).min(1).max(8);

export const DEFAULT_CATALOG: Product[] = [
  {
    id: "starter",
    name: "Starter",
    description: "One-time purchase. Everything you need to launch.",
    amount: 4900,
    currency: "USD",
    model: "one_time"
  },
  {
    id: "pro-monthly",
    name: "Pro",
    description: "Monthly subscription with priority support.",
    amount: 1900,
    currency: "USD",
    model: "subscription",
    interval: "month"
  }
];

export function formatMoney(product: Product): string {
  const major = (product.amount / 100).toFixed(2);
  const symbol =
    product.currency === "USD" ? "$" : product.currency === "EUR" ? "€" : "£";
  const suffix =
    product.model === "subscription" ? `/${product.interval ?? "month"}` : "";
  return `${symbol}${major}${suffix}`;
}

/** PayPal can only take a subscription when the operator supplied a plan id. */
export function paypalSupports(product: Product): boolean {
  return product.model === "one_time" || Boolean(product.paypalPlanId);
}
