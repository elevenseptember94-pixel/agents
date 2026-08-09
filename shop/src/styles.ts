/**
 * The whole stylesheet, inlined into every page under the CSP nonce.
 *
 * It is ~5KB and it saves a round trip, which on a shop is the difference
 * between the first paint being the page and the first paint being nothing.
 * Colours follow the visitor's system theme.
 */
export const STYLES = `
:root {
  --bg: #fbfaf8;
  --surface: #ffffff;
  --ink: #1c1a17;
  --muted: #6b6560;
  --line: #e5e0d8;
  --accent: #1c1a17;
  --accent-ink: #ffffff;
  --sold: #9a3412;
  --radius: 10px;
  --measure: 34rem;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #14130f;
    --surface: #1c1a17;
    --ink: #f2ede5;
    --muted: #a49c92;
    --line: #322e29;
    --accent: #f2ede5;
    --accent-ink: #14130f;
    --sold: #fca5a5;
  }
}

*, *::before, *::after { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font: 16px/1.65 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased;
}

img { max-width: 100%; display: block; }
a { color: inherit; }

.wrap { max-width: 68rem; margin: 0 auto; padding: 0 1.25rem; }
.narrow { max-width: var(--measure); }

/* ---------------------------------------------------------------- header */

.site-head {
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}
.site-head .wrap {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  padding-block: 1.125rem;
}
.brand { text-decoration: none; }
.brand strong { display: block; font-size: 1.0625rem; letter-spacing: -0.01em; }
.brand span { display: block; font-size: .8125rem; color: var(--muted); }

nav ul {
  display: flex;
  gap: 1.5rem;
  list-style: none;
  margin: 0;
  padding: 0;
  font-size: .9375rem;
}
nav a { text-decoration: none; color: var(--muted); }
nav a:hover, nav a[aria-current="page"] { color: var(--ink); }

/* ------------------------------------------------------------------ hero */

.hero { padding: 4.5rem 0 3rem; }
.hero h1 {
  font-size: clamp(2rem, 5.5vw, 3.25rem);
  line-height: 1.1;
  letter-spacing: -0.025em;
  margin: 0 0 1rem;
  max-width: 18ch;
}
.hero p { font-size: 1.125rem; color: var(--muted); margin: 0 0 2rem; max-width: var(--measure); }

/* -------------------------------------------------------------- products */

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  margin: 3.5rem 0 1.5rem;
}
.section-head h2 { font-size: 1.375rem; letter-spacing: -0.015em; margin: 0; }
.section-head a { font-size: .9375rem; color: var(--muted); }

.grid {
  display: grid;
  gap: 1.75rem 1.5rem;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  padding: 0;
  margin: 0;
  list-style: none;
}

.card a { text-decoration: none; display: block; }
.card .thumb {
  aspect-ratio: 4 / 5;
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background: var(--surface);
  overflow: hidden;
  display: grid;
  place-items: center;
  margin-bottom: .875rem;
}
.card .thumb img { width: 100%; height: 100%; object-fit: cover; }
.card .thumb .placeholder {
  font-size: 2.5rem;
  font-weight: 600;
  color: var(--line);
  letter-spacing: .05em;
}
.card h3 { margin: 0; font-size: 1rem; font-weight: 600; }
.card .short { margin: .25rem 0 .5rem; font-size: .875rem; color: var(--muted); }
.card .price { font-variant-numeric: tabular-nums; font-weight: 600; }

.tag {
  display: inline-block;
  font-size: .6875rem;
  text-transform: uppercase;
  letter-spacing: .08em;
  padding: .1875rem .5rem;
  border-radius: 999px;
  border: 1px solid var(--line);
  color: var(--muted);
  vertical-align: 2px;
  margin-left: .5rem;
}
.tag.sold { color: var(--sold); border-color: currentColor; }

/* ------------------------------------------------------------- product page */

.product {
  display: grid;
  gap: 2.5rem;
  grid-template-columns: 1fr;
  padding: 3rem 0;
}
@media (min-width: 52rem) {
  .product { grid-template-columns: 1fr 1fr; gap: 3.5rem; align-items: start; }
}
.product .media {
  aspect-ratio: 4 / 5;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  overflow: hidden;
  display: grid;
  place-items: center;
}
.product .media img { width: 100%; height: 100%; object-fit: cover; }
.product .media .placeholder { font-size: 4rem; font-weight: 600; color: var(--line); }
.product h1 { font-size: 1.875rem; letter-spacing: -0.02em; margin: 0 0 .5rem; }
.product .price { font-size: 1.5rem; font-weight: 600; font-variant-numeric: tabular-nums; margin: 0 0 1.5rem; }
.product p { color: var(--muted); }
.product p:first-of-type { color: var(--ink); }

dl.details {
  border-top: 1px solid var(--line);
  margin: 2rem 0 0;
  padding: 0;
  font-size: .9375rem;
}
dl.details > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: .75rem 0;
  border-bottom: 1px solid var(--line);
}
dl.details dt { color: var(--muted); margin: 0; }
dl.details dd { margin: 0; text-align: right; }

/* ---------------------------------------------------------------- buttons */

.btn {
  display: inline-block;
  font: inherit;
  font-weight: 600;
  text-decoration: none;
  text-align: center;
  cursor: pointer;
  border: 1px solid var(--accent);
  border-radius: var(--radius);
  padding: .75rem 1.5rem;
  background: var(--accent);
  color: var(--accent-ink);
}
.btn:hover { opacity: .88; }
.btn.secondary { background: transparent; color: var(--ink); border-color: var(--line); }
.btn[disabled] { opacity: .45; cursor: not-allowed; }
.btn-row { display: flex; flex-wrap: wrap; gap: .75rem; margin-top: 1.75rem; }

/* ------------------------------------------------------------------ prose */

.prose { padding: 3rem 0; }
.prose h1 { font-size: 1.875rem; letter-spacing: -0.02em; margin: 0 0 1.25rem; }
.prose h2 { font-size: 1.125rem; margin: 2.5rem 0 .75rem; }
.prose p { max-width: var(--measure); color: var(--muted); }
.prose p.lead { color: var(--ink); font-size: 1.0625rem; }

/* ------------------------------------------------------------------- form */

form.enquiry { max-width: var(--measure); margin-top: 2rem; }
.field { margin-bottom: 1.125rem; }
.field label { display: block; font-size: .875rem; font-weight: 600; margin-bottom: .375rem; }
.field input, .field textarea, .field select {
  font: inherit;
  width: 100%;
  padding: .625rem .75rem;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.field textarea { min-height: 8rem; resize: vertical; }
.field input:focus, .field textarea:focus, .field select:focus {
  outline: 2px solid var(--ink);
  outline-offset: 1px;
}
/* Honeypot: hidden from people, present for bots that fill every input. */
.trap {
  position: absolute;
  left: -9999px;
  width: 1px;
  height: 1px;
  overflow: hidden;
}

.notice {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 1rem 1.125rem;
  background: var(--surface);
  max-width: var(--measure);
  margin: 1.5rem 0;
}
.notice.bad { border-color: var(--sold); color: var(--sold); }

/* ----------------------------------------------------------------- footer */

.site-foot {
  border-top: 1px solid var(--line);
  margin-top: 5rem;
  padding: 2.5rem 0 3.5rem;
  font-size: .875rem;
  color: var(--muted);
  background: var(--surface);
}
.site-foot .wrap { display: flex; flex-wrap: wrap; gap: 1rem 2rem; justify-content: space-between; }
.site-foot ul { list-style: none; display: flex; gap: 1.25rem; margin: 0; padding: 0; }
`;
