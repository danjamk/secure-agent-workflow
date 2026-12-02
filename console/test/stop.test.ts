// @vitest-environment happy-dom
// Stop, wired (W1-7): the hold, the one POST, the poll and the failures, with
// fake timers against a scripted feed.
import { afterEach, describe, expect, it, vi } from "vitest";
import { startApp } from "../src/app";
import type { Fetch } from "../src/api";
import { HOLD_MS, PAINT_MS, POLL_MS } from "../src/stop";

const raw = import.meta.glob<Record<string, unknown>>("./fixtures/*.json", { eager: true, import: "default" });

function fixtureRoute(name: string, route: string): Record<string, unknown> & { generatedAt: string } {
  const f = raw[`./fixtures/${name}.json`];
  if (!f) throw new Error(`no fixture ${name}`);
  const body = JSON.parse(JSON.stringify(f[route])) as Record<string, unknown> & { generatedAt: string };
  body.generatedAt = new Date(Date.now()).toISOString();
  return body;
}

type Call = { url: string; method: string; headers: Record<string, string>; body: string | null };

/** The feed, scripted: which fixture `api/runs` shows, whether reads fail, and what the stop route answers. */
function net(feed = "working") {
  const state = {
    feed,
    /** What `api/runs` shows: the run reads running, stopping or stopped. */
    runs: feed === "working" ? "working" : feed,
    readsFail: false,
    stopStatus: 202,
    stopBody: JSON.stringify({ runId: "secure-agent-workflow-42-1402", state: "stopping" }),
    stopThrows: false,
  };
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, headers: (init?.headers ?? {}) as Record<string, string>, body: (init?.body as string | undefined) ?? null });
    if (method === "POST") {
      if (state.stopThrows) throw new TypeError("network down");
      return new Response(state.stopBody, { status: state.stopStatus });
    }
    if (state.readsFail) throw new TypeError("network down");
    const route = url.replace(/^api\//, "").replace(/\?.*$/, "");
    const source = route === "runs" ? state.runs : state.feed;
    return new Response(JSON.stringify(fixtureRoute(source, route)), { status: 200, headers: { "Content-Type": "text/plain" } });
  };
  const posts = () => calls.filter((c) => c.method === "POST");
  const runReads = () => calls.filter((c) => c.method === "GET" && c.url.startsWith("api/runs"));
  return { state, calls, fetch, posts, runReads };
}

const START = Date.parse("2026-11-24T14:20:00Z");
const STOP_URL = "api/runs/secure-agent-workflow/42/stop";

function media(matches: boolean) {
  return { matches, addEventListener: () => undefined };
}

async function boot(n = net(), pager = false) {
  vi.useFakeTimers({ now: START });
  const root = document.createElement("div");
  document.body.appendChild(root);
  const app = startApp({ root, fetch: n.fetch, matchMedia: () => media(pager) });
  await vi.advanceTimersByTimeAsync(0);
  return { root, app, n };
}

const stopButton = (root: Element) => root.querySelector<HTMLButtonElement>('button.oc-stop[data-stop-issue="42"]');
const live = () => document.querySelector('[data-part="stop-live"]')?.textContent ?? "";
const text = (node: Element | null | undefined) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const runRow = (root: Element) => root.querySelector<HTMLElement>('[data-section="runs"] [data-run="secure-agent-workflow-42-1402"], [data-run="secure-agent-workflow-42-1402"]:not([data-now])');

const press = (button: Element) => button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
const release = (target: Element | Document = document) => target.dispatchEvent(new Event("pointerup", { bubbles: true }));
const key = (button: Element, type: "keydown" | "keyup", k = " ", repeat = false) =>
  button.dispatchEvent(new KeyboardEvent(type, { key: k, repeat, bubbles: true, cancelable: true }));
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("Stop is shown only where the feed has a stop route", () => {
  it("renders no Stop on the snapshot feed", async () => {
    const { root, app } = await boot(net("paused-operator"));
    expect(root.querySelectorAll(".oc-stop")).toHaveLength(0);
    app.stop();
  });

  it("renders Stop on a running run when the feed has the route", async () => {
    const { root, app } = await boot();
    expect(stopButton(root)?.dataset.state).toBe("idle");
    expect(text(stopButton(root))).toBe("Hold to stop");
    app.stop();
  });
});

describe("the hold", () => {
  it("sends nothing for a 1-second hold", async () => {
    const { root, n, app } = await boot();
    press(stopButton(root)!);
    await advance(1_000);
    release();
    await advance(10_000);
    expect(n.posts()).toHaveLength(0);
    expect(stopButton(root)?.dataset.state).toBe("idle");
    app.stop();
  });

  it("sends exactly one POST for a 1.5-second hold", async () => {
    const { root, n, app } = await boot();
    press(stopButton(root)!);
    await advance(HOLD_MS);
    release();
    await advance(10_000);
    expect(n.posts()).toHaveLength(1);
    const [post] = n.posts();
    expect(post).toEqual({ url: STOP_URL, method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    app.stop();
  });

  it("sends nothing at 1.49 seconds and one request when the hold completes", async () => {
    const { root, n, app } = await boot();
    press(stopButton(root)!);
    await advance(HOLD_MS - 10);
    expect(n.posts()).toHaveLength(0);
    await advance(10);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("fills the ring while it is held, then shows Stopping", async () => {
    const { root, app } = await boot();
    press(stopButton(root)!);
    await advance(750);
    const mid = stopButton(root)!;
    expect(mid.dataset.state).toBe("holding");
    expect(mid.getAttribute("aria-label")).toBe("Keep holding to stop run 42, 50%");
    expect(text(mid)).toBe("Keep holding · 50%");
    await advance(HOLD_MS - 750);
    const done = stopButton(root)!;
    expect(done.dataset.state).toBe("stopping");
    expect(text(done)).toBe("Stopping…");
    expect(done.disabled).toBe(true);
    app.stop();
  });

  it("empties the ring on an early release", async () => {
    const { root, app } = await boot();
    press(stopButton(root)!);
    await advance(PAINT_MS * 10);
    expect(stopButton(root)?.dataset.state).toBe("holding");
    release();
    expect(stopButton(root)?.dataset.state).toBe("idle");
    expect(live()).toBe("Stop cancelled. Run 42 is still running");
    app.stop();
  });

  it("cancels when the pointer leaves the button", async () => {
    const { root, n, app } = await boot();
    const button = stopButton(root)!;
    press(button);
    await advance(500);
    button.dispatchEvent(new Event("pointerout", { bubbles: true }));
    await advance(5_000);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });

  it("keeps holding while the pointer moves inside the button", async () => {
    const { root, n, app } = await boot();
    const button = stopButton(root)!;
    press(button);
    await advance(500);
    const inner = new Event("pointerout", { bubbles: true }) as Event & { relatedTarget: EventTarget | null };
    Object.defineProperty(inner, "relatedTarget", { value: button.querySelector("svg") });
    button.querySelector("circle")!.dispatchEvent(inner);
    await advance(1_000);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("cancels when the page hides or the window loses focus", async () => {
    const { root, n, app } = await boot();
    press(stopButton(root)!);
    await advance(500);
    window.dispatchEvent(new Event("blur"));
    await advance(5_000);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });

  it("ignores a right click", async () => {
    const { root, n, app } = await boot();
    const down = new MouseEvent("pointerdown", { bubbles: true, button: 2 });
    stopButton(root)!.dispatchEvent(down);
    await advance(5_000);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });
});

describe("the keyboard hold", () => {
  for (const k of [" ", "Enter"]) {
    it(`sends one request when ${k === " " ? "Space" : k} is held for 1.5 seconds`, async () => {
      const { root, n, app } = await boot();
      const button = stopButton(root)!;
      expect(key(button, "keydown", k)).toBe(false); // default prevented: no click, no scroll
      for (let t = 0; t < HOLD_MS; t += 100) {
        await advance(100);
        // The key repeats while held. A repeat doesn't restart the hold.
        const held = stopButton(root);
        if (held && t < HOLD_MS - 100) key(held, "keydown", k, true);
      }
      key(stopButton(root)!, "keyup", k);
      await advance(10_000);
      expect(n.posts()).toHaveLength(1);
      app.stop();
    });
  }

  it("sends nothing when the key is released early", async () => {
    const { root, n, app } = await boot();
    key(stopButton(root)!, "keydown");
    await advance(1_000);
    key(stopButton(root)!, "keyup");
    await advance(10_000);
    expect(n.posts()).toHaveLength(0);
    expect(stopButton(root)?.dataset.state).toBe("idle");
    app.stop();
  });

  it("ignores other keys", async () => {
    const { root, n, app } = await boot();
    key(stopButton(root)!, "keydown", "a");
    await advance(5_000);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });

  it("ends a keyboard hold when focus leaves the button", async () => {
    const { root, n, app } = await boot();
    const button = stopButton(root)!;
    key(button, "keydown");
    await advance(500);
    button.dispatchEvent(new Event("focusout", { bubbles: true }));
    await advance(5_000);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });

  it("is not ended by a pointer release", async () => {
    const { root, n, app } = await boot();
    key(stopButton(root)!, "keydown");
    await advance(500);
    release();
    await advance(1_000);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });
});

describe("after the request", () => {
  async function stopIt(n = net(), pager = false) {
    const b = await boot(n, pager);
    press(stopButton(b.root)!);
    await advance(HOLD_MS);
    release();
    return b;
  }

  it("announces each state through the live region", async () => {
    const { root, n, app } = await boot();
    const region = document.querySelector('[data-part="stop-live"]')!;
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.getAttribute("role")).toBe("status");
    expect(root.contains(region)).toBe(false); // a render never replaces it
    press(stopButton(root)!);
    expect(live()).toBe("Keep holding to stop run 42");
    await advance(HOLD_MS);
    expect(live()).toBe("Stopping run 42");
    n.state.runs = "stopped";
    await advance(POLL_MS);
    expect(live()).toBe("Run 42 stopped by @danjamk at 8:21 AM CST");
    app.stop();
  });

  it("polls api/runs every 2 seconds while it stops, then stops polling", async () => {
    const { n, app } = await stopIt();
    const before = n.runReads().length;
    n.state.runs = "stopping";
    await advance(POLL_MS - 1);
    expect(n.runReads()).toHaveLength(before);
    await advance(1);
    expect(n.runReads()).toHaveLength(before + 1);
    await advance(POLL_MS);
    expect(n.runReads()).toHaveLength(before + 2);
    n.state.runs = "stopped";
    await advance(POLL_MS);
    expect(n.runReads()).toHaveLength(before + 3);
    // Nothing more once the run reads stopped, apart from the 15 s refresh.
    const after = n.runReads().length;
    await advance(POLL_MS * 3);
    expect(n.runReads()).toHaveLength(after);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("shows the stop steps as they arrive, then who stopped it and when", async () => {
    const { root, n, app } = await stopIt();
    expect(stopButton(root)?.dataset.state).toBe("stopping");
    n.state.runs = "stopping";
    await advance(POLL_MS);
    const log = text(runRow(root)?.nextElementSibling);
    expect(log).toContain("installation token revoked");
    expect(log).toContain("tearing down sandbox");
    expect(stopButton(root)?.dataset.state).toBe("stopping");

    n.state.runs = "stopped";
    await advance(POLL_MS);
    const row = runRow(root)!;
    expect(row.dataset.state).toBe("stopped");
    expect(root.querySelector('button.oc-stop[data-stop-issue="42"]')).toBeNull();
    expect(text(row.querySelector('[data-part="profile"]'))).toBe("@danjamk 8:21 AM CST");
    expect(text(row.nextElementSibling)).toContain("sandbox torn down");
    app.stop();
  });

  it("sends nothing for a repeated hold on a stopping run", async () => {
    const { root, n, app } = await stopIt();
    expect(n.posts()).toHaveLength(1);
    for (let i = 0; i < 3; i++) {
      press(stopButton(root)!);
      await advance(HOLD_MS);
      release();
      key(stopButton(root)!, "keydown");
      await advance(HOLD_MS);
      key(stopButton(root)!, "keyup");
    }
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("sends nothing for a hold on a run the feed already shows stopping", async () => {
    const { root, n, app } = await boot(net("stopping"));
    expect(stopButton(root)?.dataset.state).toBe("stopping");
    press(stopButton(root)!);
    await advance(HOLD_MS * 2);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });

  it("sends nothing when a refresh during the hold shows the run already stopping", async () => {
    const { root, n, app } = await boot();
    press(stopButton(root)!);
    await advance(500);
    n.state.runs = "stopping";
    await app.refresh();
    await advance(HOLD_MS);
    release();
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });

  it("works from the pager's full-width button", async () => {
    const { root, n, app } = await boot(net(), true);
    const button = stopButton(root)!;
    expect(button.style.getPropertyValue("height")).toBe("44px");
    press(button);
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    // The redraw keeps the pager's sizing.
    expect(stopButton(root)?.style.getPropertyValue("height")).toBe("44px");
    expect(stopButton(root)?.dataset.state).toBe("stopping");
    app.stop();
  });

  it("waits for the feed when the 202's body can't be read", async () => {
    const n = net();
    n.state.stopBody = "accepted";
    const { root, app } = await stopIt(n);
    expect(stopButton(root)?.dataset.state).toBe("stopping");
    expect(text(root)).not.toContain("Stop failed");
    n.state.runs = "stopped";
    await advance(POLL_MS);
    expect(runRow(root)?.dataset.state).toBe("stopped");
    app.stop();
  });

  it("stops watching when the run ends some other way", async () => {
    const { n, app } = await stopIt();
    n.state.runs = "stopped";
    await advance(POLL_MS);
    const reads = n.runReads().length;
    await advance(POLL_MS * 5);
    expect(n.runReads()).toHaveLength(reads);
    app.stop();
  });
});

describe("a failed request", () => {
  it("shows the error and leaves the row running on a 500", async () => {
    const n = net();
    n.state.stopStatus = 500;
    n.state.stopBody = "boom";
    const { root, app } = await boot(n);
    press(stopButton(root)!);
    await advance(HOLD_MS);
    release();
    await advance(0);
    expect(n.posts()).toHaveLength(1);
    expect(runRow(root)?.dataset.state).toBe("running");
    expect(stopButton(root)?.dataset.state).toBe("idle");
    expect(stopButton(root)?.disabled).toBe(false);
    expect(text(root.querySelector('[data-part="stop-note-text"]'))).toBe("Stop failed: the server answered 500. The run is still running.");
    expect(live()).toBe("Stop failed for run 42. It is still running");
    // Nothing polls for a stop that never started.
    const reads = n.runReads().length;
    await advance(POLL_MS * 3);
    expect(n.runReads()).toHaveLength(reads);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("names a 403 and a 404", async () => {
    for (const [status, words] of [
      [403, "not allowed (403)"],
      [404, "that run is no longer live (404)"],
    ] as const) {
      const n = net();
      n.state.stopStatus = status;
      const { root, app } = await boot(n);
      press(stopButton(root)!);
      await advance(HOLD_MS);
      expect(text(root.querySelector('[data-part="stop-note-text"]'))).toContain(words);
      app.stop();
      document.body.replaceChildren();
      vi.useRealTimers();
    }
  });

  it("shows the error when the request gets no answer", async () => {
    const n = net();
    n.state.stopThrows = true;
    const { root, app } = await boot(n);
    press(stopButton(root)!);
    await advance(HOLD_MS);
    expect(text(root.querySelector('[data-part="stop-note-text"]'))).toBe("Stop failed: no answer from the server. The run is still running.");
    expect(runRow(root)?.dataset.state).toBe("running");
    expect(stopButton(root)?.dataset.state).toBe("idle");
    app.stop();
  });

  it("shows the error on the pager too", async () => {
    const n = net();
    n.state.stopStatus = 500;
    const { root, app } = await boot(n, true);
    press(stopButton(root)!);
    await advance(HOLD_MS);
    expect(text(root.querySelector('[data-part="stop-note"]'))).toContain("Stop failed");
    app.stop();
  });

  it("lets the operator try again: the error stays until a new outcome replaces it", async () => {
    const n = net();
    n.state.stopStatus = 500;
    const { root, app } = await boot(n);
    press(stopButton(root)!);
    await advance(HOLD_MS);
    release();
    expect(root.querySelector('[data-part="stop-note-text"]')).not.toBeNull();

    n.state.stopStatus = 202;
    press(stopButton(root)!);
    await advance(500);
    release(); // released early: the earlier error is still the last outcome
    expect(root.querySelector('[data-part="stop-note-text"]')).not.toBeNull();
    press(stopButton(root)!);
    await advance(HOLD_MS);
    expect(root.querySelector('[data-part="stop-note-text"]')).toBeNull();
    expect(n.posts()).toHaveLength(2);
    expect(stopButton(root)?.dataset.state).toBe("stopping");
    app.stop();
  });

  it("rejects a 200 as not the stop route's answer", async () => {
    const n = net();
    n.state.stopStatus = 200;
    const { root, app } = await boot(n);
    press(stopButton(root)!);
    await advance(HOLD_MS);
    expect(text(root.querySelector('[data-part="stop-note-text"]'))).toContain("200");
    expect(stopButton(root)?.dataset.state).toBe("idle");
    app.stop();
  });
});

describe("while the feed is lost", () => {
  async function lose(n: ReturnType<typeof net>) {
    const b = await boot(n);
    n.state.readsFail = true;
    await advance(31_000);
    expect(b.root.querySelector(".oc-feed--lost")).not.toBeNull();
    return b;
  }

  it("still sends, and says it confirms when the feed returns", async () => {
    const n = net();
    const { root, app } = await lose(n);
    expect(stopButton(root)?.dataset.state).toBe("idle");
    press(stopButton(root)!);
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    expect(stopButton(root)?.dataset.state).toBe("stopping");
    expect(text(root.querySelector('[data-section="runs"] [data-part="stop-note"]'))).toBe("Stop sent. It confirms when the feed returns.");
    // Polling fails and keeps going; the note stays until the run reads stopped.
    await advance(POLL_MS * 4);
    expect(text(root)).toContain("confirms when the feed returns");
    expect(n.posts()).toHaveLength(1);

    n.state.readsFail = false;
    n.state.runs = "stopped";
    await advance(POLL_MS);
    expect(runRow(root)?.dataset.state).toBe("stopped");
    expect(text(root)).not.toContain("Stop sent. It confirms");
    expect(live()).toBe("Run 42 stopped by @danjamk at 8:21 AM CST");
    app.stop();
  });

  it("says it on the pager too", async () => {
    vi.useFakeTimers({ now: START });
    const n = net();
    const root = document.createElement("div");
    document.body.appendChild(root);
    const app = startApp({ root, fetch: n.fetch, matchMedia: () => media(true) });
    await advance(0);
    n.state.readsFail = true;
    await advance(31_000);
    press(stopButton(root)!);
    await advance(HOLD_MS);
    expect(text(root.querySelector('[data-part="stop-note"]'))).toBe("Stop sent. It confirms when the feed returns.");
    app.stop();
  });

  it("confirms from the 15-second refresh when the poll hasn't seen it", async () => {
    const n = net();
    const { root, app } = await lose(n);
    press(stopButton(root)!);
    await advance(HOLD_MS);
    n.state.readsFail = false;
    n.state.runs = "stopped";
    await advance(15_000);
    expect(runRow(root)?.dataset.state).toBe("stopped");
    const reads = n.runReads().length;
    await advance(POLL_MS * 5);
    // The 15 s refresh may run again; the stop's own poll does not.
    expect(n.runReads().length - reads).toBeLessThanOrEqual(1);
    app.stop();
  });
});

describe("a re-render while the hold is under way", () => {
  it("keeps the held button when the minute rolls over, and draws again when the hold ends", async () => {
    const { root, n, app } = await boot();
    await advance(59_000 - 1_000); // 14:20:58, with the 15 s refreshes still running
    const button = stopButton(root)!;
    press(button);
    await advance(1_000); // 14:20:59
    expect(stopButton(root)).toBe(button);
    await advance(400); // 14:21:00 has passed: the minute's render is due, and deferred
    expect(stopButton(root)).toBe(button);
    expect(button.dataset.state).toBe("holding");
    await advance(100);
    expect(n.posts()).toHaveLength(1);
    expect(stopButton(root)).not.toBe(button);
    expect(stopButton(root)?.dataset.state).toBe("stopping");
    app.stop();
  });

  it("stops the timers when the app stops", async () => {
    const { root, n, app } = await boot();
    press(stopButton(root)!);
    await advance(500);
    app.stop();
    await advance(10_000);
    expect(n.posts()).toHaveLength(0);
    expect(document.querySelector('[data-part="stop-live"]')).toBeNull();
  });
});
