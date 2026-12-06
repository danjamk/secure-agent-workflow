// Every request and asset URL is relative to the page (ADR-012), so the same
// build works at / and under a source's path such as /<source>/.
import { describe, expect, it } from "vitest";

const files = import.meta.glob<string>(["../index.html", "../history.html", "../public/boot.js", "../src/**/*.ts"], {
  eager: true,
  query: "?raw",
  import: "default",
});

/** fetch("/…"), src="/…", href="/…", and the same in template strings. */
const ROOTED = /\b(?:fetch\s*\(\s*|(?:src|href)\s*=\s*)["'`]\//g;

describe("URLs relative to the page", () => {
  it("reads the page and the client", () => {
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["../index.html", "../history.html", "../public/boot.js", "../src/api.ts"]));
  });

  it("catches a URL with a leading slash", () => {
    const bad = [`fetch("/api/waiting")`, `<script src="/app.js">`, `<link href='/tokens.css'>`, "fetch(`/api/${x}`)"];
    for (const line of bad) expect(line.match(ROOTED), line).not.toBeNull();
    expect(`fetch("api/waiting") <link href="tokens.css">`.match(ROOTED)).toBeNull();
  });

  for (const [path, text] of Object.entries(files)) {
    it(`has no fetch, src or href starting with / in ${path}`, () => {
      expect(text.match(ROOTED) ?? []).toEqual([]);
    });
  }

  it("loads the page's styles and script relative to it, into an empty root", () => {
    const html = files["../index.html"]!;
    for (const asset of ['href="tokens.css"', 'href="components.css"', 'src="app.js"']) expect(html).toContain(asset);
    expect(html).toMatch(/<div id="app"><\/div>/);
  });

  it("serves history.html like the cockpit, with the same assets and the history page's marker", () => {
    const html = files["../history.html"]!;
    for (const asset of ['href="tokens.css"', 'href="components.css"', 'src="app.js"']) expect(html).toContain(asset);
    expect(html).toMatch(/<div id="app" data-page="history"><\/div>/);
  });
});
