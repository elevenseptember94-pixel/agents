/* ==========================================================================
 * EDIT THIS FILE.
 *
 * Everything on the site — shop name, products, prices, about text, contact
 * details — comes from here. Nothing else needs touching to make this your
 * shop. Every value below is a placeholder.
 *
 * Prices are in minor units (pence/cents) as whole numbers, never decimals.
 * `1200` is £12.00. Keeping money as integers avoids rounding bugs and means
 * Stripe can read these values directly when you add checkout later.
 * ========================================================================== */

export type ProductStatus = "available" | "made-to-order" | "sold-out";

export type Product = {
  /** URL segment: /shop/<slug>. Lowercase, dashes, no spaces. */
  slug: string;
  name: string;
  /** Minor units. 3800 = £38.00 */
  price: number;
  /** One line for the grid. */
  short: string;
  /** Full description, one string per paragraph. */
  description: string[];
  /** Spec rows on the product page. */
  details: { label: string; value: string }[];
  /** Optional. Put the file in public/images/ and reference it as "/images/foo.jpg". */
  image?: string;
  status: ProductStatus;
  /** Show on the home page. */
  featured?: boolean;
};

export type Shop = {
  name: string;
  tagline: string;
  /** ISO 4217. Drives the currency symbol used everywhere. */
  currency: "GBP" | "USD" | "EUR";
  email: string;
  location: string;
  /** Optional social links. Leave a field out to hide it. */
  links?: { label: string; href: string }[];
  hero: { headline: string; body: string };
  about: { heading: string; paragraphs: string[] };
  /** Shown on product pages and the contact page. */
  shipping: { heading: string; paragraphs: string[] };
  products: Product[];
};

export const shop: Shop = {
  name: "Your Shop Name",
  tagline: "A short line about what you make",
  currency: "GBP",
  email: "hello@example.com",
  location: "Your town, UK",
  links: [{ label: "Instagram", href: "https://instagram.com/yourhandle" }],

  hero: {
    headline: "Replace this with what you actually make",
    body: "Two or three sentences explaining what you sell, who makes it, and why someone should care. Specific beats clever — materials, method, where it's made."
  },

  about: {
    heading: "About",
    paragraphs: [
      "Replace this with your story. Who you are, how you started, what you make and how.",
      "A second paragraph about your process or materials. People buying handmade or small-batch goods read this section — it is doing real work, so write it properly."
    ]
  },

  shipping: {
    heading: "Shipping & returns",
    paragraphs: [
      "Orders are posted within X working days, tracked, from Your Location.",
      "If something arrives damaged, email a photo within 14 days and it will be replaced or refunded."
    ]
  },

  products: [
    {
      slug: "sample-product-one",
      name: "Sample Product One",
      price: 3800,
      short: "A one-line description that shows up under the name in the grid.",
      description: [
        "Replace this with a real description. Two or three paragraphs is plenty.",
        "Say what it is, what it is made of, how big it is, and what makes this one different from the cheaper version someone could buy elsewhere."
      ],
      details: [
        { label: "Material", value: "Replace me" },
        { label: "Size", value: "Replace me" },
        { label: "Care", value: "Replace me" }
      ],
      status: "available",
      featured: true
    },
    {
      slug: "sample-product-two",
      name: "Sample Product Two",
      price: 6500,
      short: "Another one-line description.",
      description: [
        "Replace this with a real description.",
        "Made to order items should say how long they take, so nobody has to ask."
      ],
      details: [
        { label: "Material", value: "Replace me" },
        { label: "Lead time", value: "2–3 weeks" }
      ],
      status: "made-to-order",
      featured: true
    },
    {
      slug: "sample-product-three",
      name: "Sample Product Three",
      price: 2200,
      short: "A third one, to show how the grid fills out.",
      description: [
        "Replace this with a real description.",
        "Sold-out items stay on the site with the button disabled, so returning customers can still find them."
      ],
      details: [{ label: "Material", value: "Replace me" }],
      status: "sold-out"
    }
  ]
};

const SYMBOLS: Record<Shop["currency"], string> = {
  GBP: "£",
  USD: "$",
  EUR: "€"
};

/** 3800 -> "£38", 3850 -> "£38.50". Whole amounts drop the ".00". */
export function formatPrice(minorUnits: number): string {
  const symbol = SYMBOLS[shop.currency];
  const major = minorUnits / 100;
  return `${symbol}${major % 1 === 0 ? major.toFixed(0) : major.toFixed(2)}`;
}

export function findProduct(slug: string): Product | undefined {
  return shop.products.find((product) => product.slug === slug);
}

export const STATUS_LABELS: Record<ProductStatus, string> = {
  available: "In stock",
  "made-to-order": "Made to order",
  "sold-out": "Sold out"
};
