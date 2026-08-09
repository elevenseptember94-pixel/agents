import { findProduct, shop } from "./content";
import { renderPage } from "./layout";
import {
  aboutPage,
  type ContactState,
  contactPage,
  homePage,
  notFoundPage,
  productPage,
  shopPage
} from "./pages";
import { storeEnquiry, validateEnquiry } from "./enquiries";
import {
  isSameOrigin,
  issueFormToken,
  newNonce,
  securityHeaders,
  verifyFormToken,
  withinRateLimit
} from "./security";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = normalise(url.pathname);

    if (request.method === "POST" && path === "/contact") {
      return handleEnquiry(request, env, url);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD, POST" }
      });
    }

    if (path === "/robots.txt") {
      return new Response(`User-agent: *\nAllow: /\nSitemap: ${url.origin}/sitemap.xml\n`, {
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }
    if (path === "/sitemap.xml") {
      return sitemap(url.origin);
    }

    return renderRoute(path, env, url);
  }
} satisfies ExportedHandler<Env>;

/** Collapse a trailing slash so /shop/ and /shop are the same page. */
function normalise(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

async function renderRoute(
  path: string,
  env: Env,
  url: URL
): Promise<Response> {
  if (path === "/") {
    return page("Home", shop.hero.body, path, homePage());
  }
  if (path === "/shop") {
    return page("Shop", `Everything currently available from ${shop.name}.`, path, shopPage());
  }
  if (path.startsWith("/shop/")) {
    const product = findProduct(path.slice("/shop/".length));
    if (!product) return page("Not found", "Page not found", path, notFoundPage(), 404);
    return page(product.name, product.short, path, productPage(product));
  }
  if (path === "/about") {
    return page(shop.about.heading, shop.about.paragraphs[0] ?? "", path, aboutPage());
  }
  if (path === "/contact") {
    const state: ContactState = {
      token: env.FORM_SECRET ? await issueFormToken(env.FORM_SECRET) : null,
      notice: null,
      product: url.searchParams.get("product")
    };
    return page("Contact", `Get in touch with ${shop.name}.`, path, contactPage(state));
  }

  return page("Not found", "Page not found", path, notFoundPage(), 404);
}

function page(
  title: string,
  description: string,
  path: string,
  body: string,
  status = 200
): Response {
  const nonce = newNonce();
  return new Response(
    renderPage({ title, description, path, body, nonce }),
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        ...securityHeaders(nonce)
      }
    }
  );
}

/**
 * Handle a contact form submission.
 *
 * Four gates, cheapest first: same-origin, rate limit, signed form token,
 * then field validation with a honeypot.
 */
async function handleEnquiry(
  request: Request,
  env: Env,
  url: URL
): Promise<Response> {
  const respond = async (
    notice: ContactState["notice"],
    values?: ContactState["values"],
    status = 200
  ) => {
    const state: ContactState = {
      token: env.FORM_SECRET ? await issueFormToken(env.FORM_SECRET) : null,
      notice,
      product: url.searchParams.get("product"),
      values
    };
    return page("Contact", `Get in touch with ${shop.name}.`, "/contact", contactPage(state), status);
  };

  if (!isSameOrigin(request)) {
    return new Response("Cross-origin form posts are not accepted", {
      status: 403
    });
  }
  if (!env.FORM_SECRET) {
    return respond("error", undefined, 500);
  }

  // CF-Connecting-IP is set by the edge and cannot be spoofed by the client.
  const clientKey = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!withinRateLimit(clientKey)) {
    return respond("rate-limited", undefined, 429);
  }

  const form = await request.formData();

  if (!(await verifyFormToken(env.FORM_SECRET, String(form.get("token") ?? "")))) {
    // Usually a stale tab rather than an attack, so say something useful.
    return respond("error", undefined, 403);
  }

  const result = validateEnquiry(form);
  if (!result.ok) {
    // A honeypot hit gets the success page. The bot logs a 200 and moves on.
    if (result.reason === "honeypot") return respond("sent");

    return respond(
      "error",
      {
        name: String(form.get("name") ?? ""),
        email: String(form.get("email") ?? ""),
        message: String(form.get("message") ?? "")
      },
      400
    );
  }

  await storeEnquiry(env, result.enquiry, {
    country: request.headers.get("CF-IPCountry") ?? "??",
    userAgent: request.headers.get("User-Agent") ?? ""
  });

  return respond("sent");
}

function sitemap(origin: string): Response {
  const paths = [
    "/",
    "/shop",
    "/about",
    "/contact",
    ...shop.products.map((product) => `/shop/${product.slug}`)
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join("\n")}
</urlset>`;

  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8" }
  });
}
