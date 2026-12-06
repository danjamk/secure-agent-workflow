/// <reference lib="dom" />
/**
 * The only way the console builds DOM (W1-3). Titles, questions and notes are
 * written by agents, and a script injected into this page could call the stop
 * route. So data reaches the page only as `textContent` or as an attribute
 * value, never as markup, and a link's href must pass `githubHref` or `logHref`.
 */

export type Child = Node | string | null | undefined | false;

type Options = {
  class?: string;
  /** Attribute values, set with setAttribute. Null and undefined are skipped. */
  attrs?: Record<string, string | number | boolean | null | undefined>;
};

/** An HTML element. String children become text nodes, never markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: Options = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.class) node.className = options.class;
  setAttrs(node, options.attrs);
  append(node, ...children);
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** An SVG element, for glyphs and the Stop ring. Attributes are set one by one. */
export function svg(tag: string, attrs: Options["attrs"] = {}, ...children: Array<SVGElement>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag) as SVGElement;
  setAttrs(node, attrs);
  for (const child of children) node.appendChild(child);
  return node;
}

/** Not `Element`: workers-types merges its own HTMLRewriter Element into it. */
function setAttrs(node: { setAttribute(name: string, value: string): void }, attrs: Options["attrs"]): void {
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
}

/** Appends children, strings as text nodes. Not `node.append`, which workers-types retypes. */
export function append(node: Node, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
}

// ---- Links -----------------------------------------------------------------

const GITHUB = "https://github.com/";

/** The href if it's on https://github.com/, else null. Approve, reply and every link-out go here. */
export function githubHref(url: string | null | undefined): string | null {
  if (typeof url !== "string" || !url.startsWith(GITHUB)) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.host === "github.com" && !parsed.username && !parsed.password
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

/**
 * A run's `logUrl`: on GitHub, or a path relative to the page such as
 * `api/runs/<id>/log` (ADR-012). Never a scheme, a leading slash or `//`.
 */
const RELATIVE = /^[A-Za-z0-9._~-][A-Za-z0-9._~%/?=&+-]*$/;
export function logHref(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  if (url.startsWith(GITHUB)) return githubHref(url);
  return RELATIVE.test(url) && !url.includes("//") ? url : null;
}

/** Link-outs open in a new tab and send no referrer or opener. */
export const OUT_ATTRS = { target: "_blank", rel: "noopener noreferrer" } as const;

/** Tells boot.js (the startup guard, #202) that the first render is done. */
export function bootReady(): void {
  (globalThis as { ocBoot?: { ready?: () => void } }).ocBoot?.ready?.();
}
