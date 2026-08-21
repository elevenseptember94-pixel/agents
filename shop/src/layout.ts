import { shop } from "./content";
import { escapeHtml } from "./security";
import { STYLES } from "./styles";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/shop", label: "Shop" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" }
];

export type PageOptions = {
  title: string;
  description: string;
  /** Current path, used to mark the active nav item. */
  path: string;
  /** Already-escaped HTML for the page body. */
  body: string;
  nonce: string;
};

/** Wrap a page body in the site shell. */
export function renderPage(options: PageOptions): string {
  const { title, description, path, body, nonce } = options;
  const fullTitle =
    path === "/" ? shop.name : `${title} — ${shop.name}`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(fullTitle)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:title" content="${escapeHtml(fullTitle)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:type" content="website">
<link rel="icon" href="/favicon.ico">
<style nonce="${nonce}">${STYLES}</style>
</head>
<body>
<header class="site-head">
  <div class="wrap">
    <a class="brand" href="/">
      <strong>${escapeHtml(shop.name)}</strong>
      <span>${escapeHtml(shop.tagline)}</span>
    </a>
    <nav>
      <ul>
        ${NAV.map(
          (item) =>
            `<li><a href="${item.href}"${
              isActive(path, item.href) ? ' aria-current="page"' : ""
            }>${escapeHtml(item.label)}</a></li>`
        ).join("\n        ")}
      </ul>
    </nav>
  </div>
</header>

<main>
${body}
</main>

<footer class="site-foot">
  <div class="wrap">
    <div>
      <div>${escapeHtml(shop.name)} — ${escapeHtml(shop.location)}</div>
      <div><a href="mailto:${escapeHtml(shop.email)}">${escapeHtml(shop.email)}</a></div>
    </div>
    ${
      shop.links?.length
        ? `<ul>${shop.links
            .map(
              (link) =>
                `<li><a href="${escapeHtml(safeExternal(link.href))}" rel="noopener noreferrer">${escapeHtml(link.label)}</a></li>`
            )
            .join("")}</ul>`
        : ""
    }
  </div>
</footer>
</body>
</html>`;
}

function isActive(path: string, href: string): boolean {
  if (href === "/") return path === "/";
  return path === href || path.startsWith(`${href}/`);
}

/**
 * Social links come from content.ts, which a human edits — but a typo'd
 * `javascript:` URL should still not become a clickable script.
 */
function safeExternal(href: string): string {
  try {
    const url = new URL(href);
    if (url.protocol === "https:" || url.protocol === "mailto:") return href;
  } catch {
    /* fall through */
  }
  return "#";
}
