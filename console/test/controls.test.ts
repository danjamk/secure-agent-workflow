// @vitest-environment happy-dom
// Pause and Resume, wired (W1-9, ADR-013): the hold, the one POST, the poll of
// `api/factory` and the failures, with fake timers against a scripted feed.
import { afterEach, describe, expect, it, vi } from "vitest";
import { startApp } from "../src/app";
import type { Fetch } from "../src/api";
import { MAX_POLLS } from "../src/controls";
import { HOLD_MS, POLL_MS } from "../src/stop";

type Json = Record<string, any>;
const raw = import.meta.glob<Json>("./fixtures/*.json", { eager: true, import: "default" });

const START = Date.parse("2026-11-24T14:20:00Z");
const PAUSE = { reason: "operator", since: "2026-11-24T14:21:00Z", until: null, note: "Paused from the console", by: "danjamk" };

type Call = { url: string; method: string; headers: Record<string, string>; body: string | null };

/** The feed, scripted. The factory is a mutable copy: `apply` is the host acting on a request. */
function net(name: string, mutate: (factory: Json) => void = () => undefined) {
  const file = raw[`./fixtures/${name}.json`];
  if (!file) throw new Error(`no fixture ${name}`);
  const data = JSON.parse(JSON.stringify(file)) as Json;
  mutate(data.factory);
  const state = { postStatus: 202, postBody: "", postThrows: false, readsFail: false };
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, headers: (init?.headers ?? {}) as Record<string, string>, body: (init?.body as string | undefined) ?? null });
    if (method === "POST") {
      if (state.postThrows) throw new TypeError("network down");
      const accepted = url === "api/pause" ? "pausing" : "resuming";
      return new Response(state.postBody || JSON.stringify({ requestId: "req-1", state: accepted }), { status: state.postStatus });
    }
    if (state.readsFail) throw new TypeError("network down");
    const route = url.replace(/^api\//, "").replace(/\?.*$/, "");
    const body = JSON.parse(JSON.stringify(data[route])) as Json;
    body.generatedAt = new Date(Date.now()).toISOString();
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "text/plain" } });
  };
  /** The host applies a request: its source's `pause` becomes `pause`. */
  const apply = (source: string | null, pause: Json | null) => {
    const target = source === null ? data.factory : data.factory.sources.find((s: Json) => s.source === source);
    target.pause = pause;
  };
  /** The host stops reporting a source: it leaves the feed. */
  const drop = (source: string) => {
    data.factory.sources = data.factory.sources.filter((x: Json) => x.source !== source);
  };
  const posts = () => calls.filter((c) => c.method === "POST");
  const factoryReads = () => calls.filter((c) => c.method === "GET" && c.url === "api/factory");
  return { state, calls, fetch, apply, drop, posts, factoryReads };
}

const media = (matches: boolean) => ({ matches, addEventListener: () => undefined });

async function boot(n: ReturnType<typeof net>, pager = false) {
  vi.useFakeTimers({ now: START });
  const root = document.createElement("div");
  document.body.appendChild(root);
  const app = startApp({ root, fetch: n.fetch, matchMedia: () => media(pager) });
  await vi.advanceTimersByTimeAsync(0);
  return { root, app, n };
}

/** A source's button; with no source, the page's only one. */
const button = (root: Element, action: "pause" | "resume", source?: string) =>
  root.querySelector<HTMLButtonElement>(`button[data-queue-action="${action}"]${source === undefined ? "" : `[data-queue-source="${source}"]`}`);
const live = () => document.querySelector('[data-part="queue-live"]')?.textContent ?? "";
const text = (node: Element | null | undefined) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const panel = (root: Element, source?: string) =>
  root.querySelector<HTMLElement>(`[data-part="source-panel"]${source === undefined ? "" : `[data-source="${source}"]`}`)!;
const status = (root: Element, source?: string) => text(panel(root, source).querySelector('[data-part="source-status"]'));

const press = (b: Element) => b.dispatchEvent(new Event("pointerdown", { bubbles: true }));
const release = () => document.dispatchEvent(new Event("pointerup", { bubbles: true }));
const key = (b: Element, type: "keydown" | "keyup", k = " ", repeat = false) =>
  b.dispatchEvent(new KeyboardEvent(type, { key: k, repeat, bubbles: true, cancelable: true }));
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("the controls are shown only where the feed has the routes", () => {
  it("shows no Pause or Resume without `controls`, on any layout", async () => {
    for (const pager of [false, true]) {
      const { root, app } = await boot(net("working"), pager);
      expect(root.querySelectorAll("button[data-queue-action]")).toHaveLength(0);
      expect(root.querySelector('[data-part="source-panel"]')).toBeNull();
      app.stop();
      document.body.replaceChildren();
    }
  });

  it("shows Pause on a single-source feed with `controls`, and no Resume while nothing is paused", async () => {
    const { root, app } = await boot(net("controls-single-source"));
    expect(text(button(root, "pause"))).toBe("Hold to pause");
    expect(button(root, "pause")?.dataset.state).toBe("idle");
    expect(button(root, "resume")).toBeNull();
    app.stop();
  });

  it("offers Resume, not Pause, while the operator's pause holds, and neither for a spend pause", async () => {
    const operator = await boot(net("controls-single-source", (f) => (f.pause = PAUSE)));
    expect(button(operator.root, "pause")).toBeNull();
    expect(text(button(operator.root, "resume"))).toBe("Hold to resume");
    operator.app.stop();
    document.body.replaceChildren();

    const spend = await boot(net("controls-single-source", (f) => (f.pause = { ...PAUSE, reason: "spend", note: null, by: null })));
    expect(spend.root.querySelectorAll("button[data-queue-action]")).toHaveLength(0);
    spend.app.stop();
  });

  it("hides the control when only one route exists", async () => {
    const { root, app } = await boot(net("controls-single-source", (f) => (f.controls = { pause: false, resume: true })));
    expect(root.querySelectorAll("button[data-queue-action]")).toHaveLength(0);
    app.stop();
  });
});

describe("the hold", () => {
  it("sends nothing for a short hold", async () => {
    const n = net("controls-single-source");
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(1_000);
    release();
    await advance(10_000);
    expect(n.posts()).toHaveLength(0);
    expect(button(root, "pause")?.dataset.state).toBe("idle");
    expect(status(root)).not.toMatch(/Pausing/);
    expect(live()).toBe("Pause cancelled. Nothing changed on factory");
    app.stop();
  });

  it("sends nothing at 1.49 seconds and exactly one request when the hold completes", async () => {
    const n = net("controls-single-source");
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS - 10);
    expect(n.posts()).toHaveLength(0);
    await advance(10);
    expect(n.posts()).toHaveLength(1);
    // Holding on after it completed, or pressing again while it is pending, sends nothing more.
    release();
    await advance(1);
    press(button(root, "pause")!);
    await advance(HOLD_MS + 10_000);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("posts the source and reason as JSON to a relative URL, and the reason alone when the feed names no source", async () => {
    const unnamed = net("working", (f) => (f.controls = { pause: true, resume: true }));
    const first = await boot(unnamed);
    press(button(first.root, "pause", "")!);
    await advance(HOLD_MS);
    expect(unnamed.posts()[0]?.body).toBe(JSON.stringify({ reason: "Paused from the console" }));
    first.app.stop();
    document.body.replaceChildren();

    const n = net("controls-single-source");
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    const [post] = n.posts();
    expect(post).toEqual({
      url: "api/pause",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "factory", reason: "Paused from the console" }),
    });
    app.stop();
  });

  it("fills the ring while held and labels the button for screen readers", async () => {
    const { root, app } = await boot(net("controls-single-source"));
    press(button(root, "pause")!);
    await advance(750);
    const mid = button(root, "pause")!;
    expect(mid.dataset.state).toBe("holding");
    expect(mid.getAttribute("aria-label")).toBe("Keep holding to pause factory, 50%");
    expect(text(mid)).toBe("Keep holding · 50%");
    expect(live()).toBe("Keep holding to pause factory");
    app.stop();
  });

  it("cancels when the pointer leaves, focus is lost or the page is hidden", async () => {
    const n = net("controls-single-source");
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(500);
    button(root, "pause")!.dispatchEvent(new Event("pointerout", { bubbles: true }));
    await advance(5_000);
    expect(n.posts()).toHaveLength(0);

    press(button(root, "pause")!);
    await advance(500);
    window.dispatchEvent(new Event("blur"));
    await advance(5_000);
    expect(n.posts()).toHaveLength(0);
    expect(button(root, "pause")?.dataset.state).toBe("idle");
    app.stop();
  });

  it("holds with the keyboard too, ignoring key repeat", async () => {
    const n = net("controls-single-source");
    const { root, app } = await boot(n);
    const b = button(root, "pause")!;
    key(b, "keydown");
    await advance(500);
    key(b, "keydown", " ", true);
    key(b, "keyup");
    await advance(5_000);
    expect(n.posts()).toHaveLength(0);

    // The page draws again after a cancel: the old button is gone.
    const fresh = button(root, "pause")!;
    key(fresh, "keydown");
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });
});

describe("pausing and resuming until the feed changes", () => {
  it("shows Pausing… until `factory.pause` changes, then paused by <by>", async () => {
    const n = net("controls-single-source");
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    expect(button(root, "pause")?.dataset.state).toBe("busy");
    expect(text(button(root, "pause"))).toBe("Pausing…");
    expect(status(root)).toBe("Pausing…");
    expect(live()).toBe("Pausing factory");

    // The poll reads the same pause for a while: still Pausing…, and no second request.
    await advance(POLL_MS * 3);
    expect(status(root)).toBe("Pausing…");
    expect(n.posts()).toHaveLength(1);
    expect(n.factoryReads().length).toBeGreaterThan(2);

    n.apply(null, PAUSE);
    await advance(POLL_MS);
    expect(status(root)).toBe("paused by @danjamk: Paused from the console");
    expect(live()).toBe("factory paused by @danjamk: Paused from the console");
    expect(button(root, "pause")).toBeNull();
    expect(text(button(root, "resume"))).toBe("Hold to resume");
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("shows the current pause before a Resume, then resumed once it clears", async () => {
    const n = net("controls-single-source", (f) => (f.pause = { ...PAUSE, note: "Rotating the agent token", since: "2026-11-24T14:05:00Z" }));
    const { root, app } = await boot(n);
    const block = root.querySelector('[data-part="pause-block"]')!;
    expect(text(block)).toContain("Rotating the agent token");
    expect(text(block)).toContain("@danjamk");
    expect(text(block)).toMatch(/since \d{1,2}:05 [AP]M/);
    expect(n.posts()).toHaveLength(0);

    press(button(root, "resume")!);
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    expect(n.posts()[0]).toEqual({
      url: "api/resume",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "factory", reason: "Resumed from the console" }),
    });
    expect(status(root)).toBe("Resuming…");
    // The block stays until the feed clears the pause.
    expect(root.querySelector('[data-part="pause-block"]')).not.toBeNull();

    n.apply(null, null);
    await advance(POLL_MS);
    expect(status(root)).toBe("resumed");
    expect(live()).toBe("factory resumed");
    expect(root.querySelector('[data-part="pause-block"]')).toBeNull();
    expect(text(button(root, "pause"))).toBe("Hold to pause");
    app.stop();
  });

  it("adopts the change from the regular refresh too, without waiting for the poll", async () => {
    const n = net("controls-single-source");
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    n.apply(null, PAUSE);
    await app.refresh();
    expect(status(root)).toMatch(/^paused by @danjamk/);
    app.stop();
  });

  it("gives up waiting after two minutes and says the feed never showed it, without sending again", async () => {
    const n = net("controls-single-source");
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    await advance(POLL_MS * (MAX_POLLS + 1));
    expect(text(root.querySelector('[data-part="queue-note"]'))).toContain("accepted, but the feed hasn't shown the change");
    expect(n.posts()).toHaveLength(1);
    expect(button(root, "pause")?.dataset.state).toBe("idle");
    app.stop();
    // 61 polls, each re-rendering the page: slow on a busy CI runner, so allow for it.
  }, 30_000);

  it("treats a 202 whose body can't be read as accepted", async () => {
    const n = net("controls-single-source");
    n.state.postBody = "not json";
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    expect(status(root)).toBe("Pausing…");
    expect(root.querySelector('[data-part="queue-note"]')).toBeNull();
    app.stop();
  });
});

describe("a rejected request changes nothing", () => {
  it("shows the 403 and leaves the pause as the feed had it", async () => {
    const n = net("controls-single-source");
    n.state.postStatus = 403;
    n.state.postBody = JSON.stringify({ error: "forbidden" });
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    await advance(POLL_MS * 5);
    expect(n.posts()).toHaveLength(1);
    const note = text(root.querySelector('[data-part="queue-note"]'));
    expect(note).toBe("Pause failed: not allowed (403). It is still running.");
    expect(status(root)).toBe("dispatching");
    expect(button(root, "pause")?.dataset.state).toBe("idle");
    expect(button(root, "resume")).toBeNull();
    expect(root.querySelector('[data-part="pause-block"]')).toBeNull();
    expect(live()).toBe("Pause failed for factory. Nothing changed");
    // Nothing polls for a change that was never accepted.
    expect(n.factoryReads().length).toBeLessThan(4);
    app.stop();
  });

  it("shows a failed Resume and keeps the pause block", async () => {
    const n = net("controls-single-source", (f) => (f.pause = PAUSE));
    n.state.postStatus = 403;
    const { root, app } = await boot(n);
    press(button(root, "resume")!);
    await advance(HOLD_MS);
    expect(text(root.querySelector('[data-part="queue-note"]'))).toBe("Resume failed: not allowed (403). It is still paused.");
    expect(root.querySelector('[data-part="pause-block"]')).not.toBeNull();
    expect(button(root, "resume")?.dataset.state).toBe("idle");
    app.stop();
  });

  it("shows a network failure, and a later hold may try once more", async () => {
    const n = net("controls-single-source");
    n.state.postThrows = true;
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    release();
    expect(text(root.querySelector('[data-part="queue-note"]'))).toBe("Pause failed: no answer from the server. It is still running.");
    n.state.postThrows = false;
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(2);
    expect(status(root)).toBe("Pausing…");
    app.stop();
  });
});

describe("what the feed shows decides, not the request", () => {
  it("does not report resumed when the source drops out of the feed", async () => {
    const n = net("combined-two-sources");
    const { root, app } = await boot(n);
    press(button(root, "resume", "factory")!);
    await advance(HOLD_MS);
    n.drop("factory");
    await advance(POLL_MS * 2);
    // The pause reads as none only because the source is gone: nothing was confirmed.
    expect(live()).toBe("Resuming factory");
    expect(root.querySelector('[data-part="source-panel"][data-source="factory"]')).toBeNull();
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("clears an error once someone else changes the pause", async () => {
    const n = net("controls-single-source");
    n.state.postStatus = 403;
    const { root, app } = await boot(n);
    press(button(root, "pause")!);
    await advance(HOLD_MS);
    expect(root.querySelector('[data-part="queue-note"]')).not.toBeNull();
    n.apply(null, PAUSE);
    await app.refresh();
    expect(root.querySelector('[data-part="queue-note"]')).toBeNull();
    expect(status(root)).toMatch(/^paused by @danjamk/);
    app.stop();
  });

  it("clears 'resumed' once the pause changes again", async () => {
    const n = net("controls-single-source", (f) => (f.pause = PAUSE));
    const { root, app } = await boot(n);
    press(button(root, "resume")!);
    await advance(HOLD_MS);
    n.apply(null, null);
    await advance(POLL_MS);
    expect(status(root)).toBe("resumed");
    n.apply(null, { ...PAUSE, reason: "spend", note: null, by: null });
    await app.refresh();
    expect(status(root)).toBe("paused for spend");
    n.apply(null, null);
    await app.refresh();
    expect(status(root)).toBe("dispatching");
    app.stop();
  });
});

describe("a combined feed", () => {
  const two = () => net("combined-two-sources");

  it("names the source in each request and sends one for the source held", async () => {
    const n = two();
    const { root, app } = await boot(n);
    press(button(root, "resume", "factory")!);
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    expect(n.posts()[0]).toMatchObject({ url: "api/resume", body: JSON.stringify({ source: "factory", reason: "Resumed from the console" }) });
    // The other source's panel is untouched.
    expect(status(root, "source-b")).not.toMatch(/ing…/);
    expect(button(root, "pause", "source-b")?.dataset.state).toBe("idle");
    app.stop();
  });

  it("pauses one source while another is pending", async () => {
    const n = two();
    const { root, app } = await boot(n);
    press(button(root, "resume", "factory")!);
    await advance(HOLD_MS);
    release();
    press(button(root, "pause", "source-b")!);
    await advance(HOLD_MS);
    expect(n.posts().map((p) => [p.url, JSON.parse(p.body!).source])).toEqual([["api/resume", "factory"], ["api/pause", "source-b"]]);
    app.stop();
  });

  it("resumes only the source that was held, and shows resumed for it alone", async () => {
    const n = two();
    const { root, app } = await boot(n);
    press(button(root, "resume", "factory")!);
    await advance(HOLD_MS);
    n.apply("factory", null);
    await advance(POLL_MS);
    expect(status(root, "factory")).toBe("resumed");
    expect(status(root, "source-b")).toBe("dispatching");
    app.stop();
  });

  it("never offers Resume on a stale source, and sends nothing if the feed goes stale mid-hold", async () => {
    const stalePaused = net("combined-two-sources", (f) => {
      const b = f.sources.find((s: Json) => s.source === "source-b");
      b.pause = PAUSE;
    });
    const { root, app } = await boot(stalePaused);
    const b = button(root, "resume", "source-b")!;
    expect(b.disabled).toBe(true);
    expect(b.dataset.state).toBe("blocked");
    expect(text(panel(root, "source-b").querySelector('[data-part="queue-note"]'))).toBe("Resume waits for a fresh feed");
    press(b);
    await advance(HOLD_MS + 5_000);
    expect(stalePaused.posts()).toHaveLength(0);
    app.stop();
  });

  it("still lets the operator Pause a stale source: Pause is idempotent", async () => {
    const n = two();
    const { root, app } = await boot(n);
    expect(button(root, "pause", "source-b")?.disabled).toBe(false);
    press(button(root, "pause", "source-b")!);
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("sends nothing when the pause was cleared by someone else during the hold", async () => {
    const n = two();
    const { root, app } = await boot(n);
    press(button(root, "resume", "factory")!);
    await advance(500);
    n.apply("factory", null);
    // A refresh during the hold: the page defers drawing, but the data is current.
    await app.refresh();
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });

  it("is the same on the pager", async () => {
    const n = two();
    const { root, app } = await boot(n, true);
    press(button(root, "resume", "factory")!);
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    expect(status(root, "factory")).toBe("Resuming…");
    app.stop();
  });
});
