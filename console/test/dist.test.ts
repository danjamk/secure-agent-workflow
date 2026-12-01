// The browser build in dist/ (#147). `pnpm test` builds first; running vitest
// alone needs a `pnpm build` before it.
import { describe, expect, it } from "vitest";

const files = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../dist/*", { eager: true, query: "?raw", import: "default" }),
  ).map(([path, text]) => [path.replace("../dist/", ""), text]),
);

/** Every src="…" and href="…" in a page. */
const REFERENCES = /\b(?:src|href)\s*=\s*"([^"]*)"/g;
/** A leading-slash fetch, src, href or module specifier. */
const ROOTED = /\b(?:fetch\s*\(\s*|(?:src|href)\s*=\s*|from\s+|import\s*\(?\s*)["'`]\//g;
/** The relative module specifiers in compiled JavaScript: `from "./a.js"`, `import "./a.js"` and `import("./a.js")`. */
const IMPORTS = /(?:\bfrom\s+|\bimport\s*\(?\s*)"(\.[^"]*)"/g;

const all = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => m[1]!);

describe("dist/", () => {
  it("holds the page, its styles and script, and the headers", () => {
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(["index.html", "app.js", "tokens.css", "components.css", "_headers"]),
    );
  });

  it("leaves the Worker out", () => {
    expect(Object.keys(files).filter((name) => name.startsWith("worker"))).toEqual([]);
  });

  it("has every src and href of index.html", () => {
    const references = all(REFERENCES, files["index.html"] ?? "");
    expect(references).toEqual(expect.arrayContaining(["tokens.css", "components.css", "app.js"]));
    for (const reference of references) expect(Object.keys(files), reference).toContain(reference);
  });

  it("has every module that a module imports", () => {
    for (const [name, text] of Object.entries(files).filter(([n]) => n.endsWith(".js"))) {
      for (const specifier of all(IMPORTS, text)) {
        expect(Object.keys(files), `${name} imports ${specifier}`).toContain(specifier.replace(/^\.\//, ""));
      }
    }
  });

  it("finds every kind of relative import", () => {
    const text = `import a from "./a.js"; import "./b.js"; import { c } from "./c.js"; await import("./d.js");`;
    expect(all(IMPORTS, text)).toEqual(["./a.js", "./b.js", "./c.js", "./d.js"]);
  });

  it("catches a path with a leading slash", () => {
    for (const line of [`fetch("/api/waiting")`, `<script src="/app.js">`, `import x from "/a.js"`]) {
      expect(line.match(ROOTED), line).not.toBeNull();
    }
    expect(`fetch("api/waiting") from "./a.js"`.match(ROOTED)).toBeNull();
  });

  it("references no path with a leading slash", () => {
    for (const [name, text] of Object.entries(files)) {
      expect(text.match(ROOTED) ?? [], name).toEqual([]);
    }
  });
});
