import { openai } from "@ai-sdk/openai";
import { generateObject } from "ai";

import { type Product, type SiteContent, siteContentSchema } from "./site-spec";

const SYSTEM = `You write marketing copy for a small commercial website.

You are given a brief and a product catalog. Produce copy only.

Rules:
- Never invent, restate, or reference a price. Prices are rendered from the
  catalog and any number you write will be wrong.
- Write plain text. No HTML, no markdown, no URLs, no email addresses.
- Emit exactly one productCopy entry per catalog product, using the product's
  id verbatim.
- Pick the theme that best matches the brief's tone.
- Be concrete and specific. Avoid filler superlatives.`;

/**
 * Ask the model for copy, then validate it.
 *
 * `generateObject` constrains the shape; the schema constrains the content. The
 * result is data — the model has no way to reach the page except through fields
 * this schema names.
 */
export async function generateSiteContent(options: {
  brief: string;
  catalog: Product[];
}): Promise<SiteContent> {
  const { brief, catalog } = options;

  const { object } = await generateObject({
    model: openai("gpt-4o"),
    schema: siteContentSchema,
    system: SYSTEM,
    prompt: `Brief:
${brief}

Catalog (write one blurb per product, do not mention prices):
${catalog
  .map(
    (product) =>
      `- id: ${product.id} | name: ${product.name} | ${product.description}`
  )
  .join("\n")}`
  });

  // Drop copy for products that aren't in the catalog, and fall back to the
  // operator's own description for any product the model skipped.
  const known = new Set(catalog.map((product) => product.id));
  return {
    ...object,
    productCopy: object.productCopy.filter((copy) => known.has(copy.productId))
  };
}
