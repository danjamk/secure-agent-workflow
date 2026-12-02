/**
 * The version line (#168): "console 0.1.32-482c91d · installed Dec 2, 8:21 AM CST".
 * `version.json` sits next to the page; the host's installer writes it:
 * `{"version": "0.1.32-482c91d", "installedAt": "2026-12-02T14:21:48Z"}`.
 * Without one (a Worker deploy, an older host) the line shows the build's own
 * version, which the Worker serves at `health` as `<version>+<shortsha>`, and
 * leaves out the install time.
 */
import { append, el } from "./dom.js";
import { utcTitle } from "./view.js";

export type VersionInfo = { version: string; installedAt: string | null };

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

async function readJson(fetchFn: Fetch, url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchFn(url, { cache: "no-store" });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** The Worker's build id, or null: a host without /health may answer with the page itself. */
async function buildVersion(fetchFn: Fetch): Promise<string | null> {
  try {
    const res = await fetchFn("health", { cache: "no-store" });
    if (!res.ok) return null;
    const id = (await res.text()).trim();
    return /^\d+\.\d+\.\d+(\+[0-9a-f]+)?$/.test(id) ? id.replace("+", "-") : null;
  } catch {
    return null;
  }
}

/** The install's version, else the build's own, else null. Relative URLs, so it works under a source path. */
export async function loadVersion(fetchFn: Fetch): Promise<VersionInfo | null> {
  const installed = await readJson(fetchFn, "version.json");
  const version = text(installed?.version);
  if (version !== null) {
    const at = text(installed?.installedAt);
    return { version, installedAt: at !== null && !Number.isNaN(Date.parse(at)) ? at : null };
  }
  const build = await buildVersion(fetchFn);
  return build === null ? null : { version: build, installedAt: null };
}

/** "Dec 2, 8:21 AM CST", in the browser's time zone. */
export function installedText(at: string): string {
  const ms = Math.floor(Date.parse(at) / 60_000) * 60_000;
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(ms);
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(ms);
  return `${day}, ${time}`.replace(/ /g, " ");
}

export function versionLine(info: VersionInfo): string {
  return `console ${info.version}${info.installedAt === null ? "" : ` · installed ${installedText(info.installedAt)}`}`;
}

export function versionFooter(info: VersionInfo): HTMLElement {
  const footer = el("footer", { class: "oc-version", attrs: { "data-part": "version" } });
  const line = versionLine(info);
  if (info.installedAt === null) append(footer, line);
  else {
    const [head, tail] = [`console ${info.version} · installed `, installedText(info.installedAt)];
    append(footer, head, el("span", { attrs: { title: utcTitle(info.installedAt), tabindex: "0" } }, tail));
  }
  footer.style.setProperty("padding", "12px 28px");
  footer.style.setProperty("color", "var(--text-3)");
  footer.style.setProperty("font-size", "11px");
  return footer;
}
