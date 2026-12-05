// @vitest-environment happy-dom
// Refresh and Check now (#179): the header's Refresh, a source's Check now,
// with fake timers against a scripted feed.
import { afterEach, describe, expect, it, vi } from "vitest";
import { REFRESH_MS, startApp } from "../src/app";
import type { Fetch } from "../src/api";
import { MAX_POLLS } from "../src/check";
import { POLL_MS } from "../src/stop";

type Json = Record<string, any>;
const raw = import.meta.glob<Json>("./fixtures/*.json", { eager: true, import: "default" });
const START = Date.parse("2026-11-24T14:20:00Z");

type Call = { url: string; method: string; body: string | null };

function net(name: string, mutate: (factory: Json) => void = () => undefined) {
  const data = JSON.parse(JSON.stringify(raw[`./fixtures/${name}.json`])) as Json;
  mutate(data.factory);
  const state = { postStatus: 202, postThrows: false, bump: false };
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: (init?.body as string | undefined) ?? null });
    if (method === "POST") {
      if (state.postThrows) throw new TypeError("network down");
      return new Response(state.postStatus === 202 ? JSON.stringify({ requestId: "r1", state: "checking" }) : "{}", { status: state.postStatus });
    }
    const route = url.replace(/^api\//, "").replace(/\?.*$/, "");
    const body = JSON.parse(JSON.stringify(data[route])) as Json;
    body.generatedAt = new Date(Date.now()).toISOString();
    if (route === "factory") {
      if (state.bump) for (const s of body.sources ?? []) s.generatedAt = new Date(Date.now()).toISOString();
      else for (const s of body.sources ?? []) s.generatedAt = data.factory.generatedAt;
    }
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const posts = () => calls.filter((c) => c.method === "POST");
  const reads = () => calls.filter((c) => c.method === "GET" && c.url === "api/factory");
  return { state, fetch, posts, reads };
}

const media = (matches: boolean) => ({ matches, addEventListener: () => undefined });
async function boot(n: ReturnType<typeof net>) {
  vi.useFakeTimers({ now: START });
  const root = document.createElement("div");
  document.body.appendChild(root);
  const app = startApp({ root, fetch: n.fetch, matchMedia: () => media(false) });
  await vi.advanceTimersByTimeAsync(0);
  return { root, app };
}
const refreshButton = (root: Element) => root.querySelector<HTMLButtonElement>('button[data-part="refresh"]')!;
const checkButton = (root: Element, source?: string) =>
  root.querySelector<HTMLButtonElement>(`button[data-check-source]${source === undefined ? "" : `[data-check-source="${source}"]`}`);
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const withCheck = (f: Json) => {
  f.controls = { ...f.controls, check: true };
  for (const s of f.sources ?? []) s.controls = { ...s.controls, check: true };
};

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("Refresh", () => {
  it("reloads the three feeds now and resets the 15 s timer", async () => {
    const n = net("working");
    const { root, app } = await boot(n);
    const first = n.reads().length;
    await advance(REFRESH_MS - 5_000);
    refreshButton(root).click();
    await advance(0);
    expect(n.reads().length).toBe(first + 1);
    // The old timer would have fired here.
    await advance(6_000);
    expect(n.reads().length).toBe(first + 1);
    await advance(REFRESH_MS - 6_000);
    expect(n.reads().length).toBe(first + 2);
    app.stop();
  });

  it("is disabled while a refresh is in flight, and a second click sends nothing", async () => {
    const n = net("working");
    let gate: Promise<void> | null = null;
    const inner = n.fetch;
    const slow: Fetch = async (url, init) => {
      if (gate) await gate;
      return inner(url, init);
    };
    vi.useFakeTimers({ now: START });
    const root = document.createElement("div");
    document.body.appendChild(root);
    const app = startApp({ root, fetch: slow, matchMedia: () => media(false) });
    await advance(0);
    const first = n.reads().length;
    let release: () => void = () => undefined;
    gate = new Promise<void>((r) => (release = r));
    refreshButton(root).click();
    await advance(0);
    expect(refreshButton(root).disabled).toBe(true);
    refreshButton(root).click();
    release();
    await advance(0);
    expect(refreshButton(root).disabled).toBe(false);
    expect(n.reads().length).toBe(first + 1);
    app.stop();
  });
});

describe("Check now", () => {
  it("is hidden without `controls.check`", async () => {
    const { root, app } = await boot(net("combined-two-sources"));
    expect(checkButton(root)).toBeNull();
    app.stop();
    const single = await boot(net("controls-single-source"));
    expect(checkButton(single.root)).toBeNull();
    single.app.stop();
  });

  it("shows on a source with `controls.check`, and only there", async () => {
    const n = net("combined-two-sources", (f) => {
      f.sources[0].controls = { ...f.sources[0].controls, check: true };
    });
    const { root, app } = await boot(n);
    expect(root.querySelectorAll("button[data-check-source]")).toHaveLength(1);
    expect(checkButton(root)?.dataset.checkSource).toBe("factory");
    app.stop();
  });

  it("sends exactly one request per click, says checking, and clears when generatedAt changes", async () => {
    const n = net("combined-two-sources", (f) => withCheck(f));
    const { root, app } = await boot(n);
    const b = checkButton(root, "factory")!;
    b.click();
    b.click();
    await advance(0);
    expect(n.posts()).toHaveLength(1);
    expect(n.posts()[0]).toMatchObject({ url: "api/check", method: "POST", body: JSON.stringify({ source: "factory" }) });
    expect(checkButton(root, "factory")?.textContent).toBe("Checking…");
    expect(checkButton(root, "factory")?.disabled).toBe(true);
    checkButton(root, "factory")!.click();
    await advance(0);
    expect(n.posts()).toHaveLength(1);
    n.state.bump = true;
    await advance(POLL_MS + 10);
    expect(checkButton(root, "factory")?.textContent).toBe("Check now");
    expect(checkButton(root, "factory")?.disabled).toBe(false);
    app.stop();
  });

  it("stops waiting after MAX_POLLS without a change", async () => {
    const n = net("combined-two-sources", (f) => withCheck(f));
    const { root, app } = await boot(n);
    checkButton(root, "factory")!.click();
    await advance(POLL_MS * (MAX_POLLS + 1));
    expect(checkButton(root, "factory")?.textContent).toBe("Check now");
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("shows a 403 and changes nothing", async () => {
    const n = net("combined-two-sources", (f) => withCheck(f));
    n.state.postStatus = 403;
    const { root, app } = await boot(n);
    checkButton(root, "factory")!.click();
    await advance(0);
    const panel = root.querySelector('[data-part="source-panel"][data-source="factory"]')!;
    expect(panel.querySelector('[data-part="check-note"]')?.textContent).toMatch(/not allowed \(403\)/);
    expect(checkButton(root, "factory")?.textContent).toBe("Check now");
    expect(checkButton(root, "factory")?.disabled).toBe(false);
    expect(panel.querySelector('[data-part="source-status"]')?.textContent).not.toMatch(/Check/);
    await advance(POLL_MS * 3);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("shows a network failure", async () => {
    const n = net("combined-two-sources", (f) => withCheck(f));
    n.state.postThrows = true;
    const { root, app } = await boot(n);
    checkButton(root, "factory")!.click();
    await advance(0);
    expect(root.querySelector('[data-part="check-note"]')?.textContent).toMatch(/no answer/);
    app.stop();
  });

  it("works on a single-source feed with only `controls.check`", async () => {
    const n = net("working", (f) => (f.controls = { pause: false, resume: false, check: true }));
    const { root, app } = await boot(n);
    checkButton(root)!.click();
    await advance(0);
    expect(n.posts()[0]?.body).toBe("{}");
    app.stop();
  });
});
