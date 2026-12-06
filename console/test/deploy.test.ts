// @vitest-environment happy-dom
// The Deploy panel (plan C-7): rows, the press-and-hold Deploy key and Update all,
// the one POST, the steps until the state settles, and the failures, with fake
// timers against a scripted feed.
import { afterEach, describe, expect, it, vi } from "vitest";
import { startApp } from "../src/app";
import { requestDeploy, type Fetch } from "../src/api";
import { deployInScope, stepOf } from "../src/deploy-panel";
import { MAX_POLLS } from "../src/deploy";
import { HOLD_MS, POLL_MS } from "../src/stop";

type Json = Record<string, any>;
const raw = import.meta.glob<Json>("./fixtures/*.json", { eager: true, import: "default" });

const START = Date.parse("2026-11-24T14:20:00Z");

type Call = { url: string; method: string; headers: Record<string, string>; body: string | null };

/** The feed, scripted. `set` is the deployer acting: it changes a component in the next read. */
function net(fixture = "phase2-full", mutate: (deploy: Json) => void = () => undefined) {
  const file = raw[`./fixtures/${fixture}.json`];
  if (!file) throw new Error(`no fixture ${fixture}`);
  const data = JSON.parse(JSON.stringify(file)) as Json;
  if (data.factory.deploy) mutate(data.factory.deploy);
  const state = { postStatus: 202, postThrows: false, readsFail: false };
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, headers: (init?.headers ?? {}) as Record<string, string>, body: (init?.body as string | undefined) ?? null });
    if (method === "POST") {
      if (state.postThrows) throw new TypeError("network down");
      return new Response("{}", { status: state.postStatus });
    }
    if (state.readsFail) throw new TypeError("network down");
    const route = url.replace(/^api\//, "").replace(/\?.*$/, "");
    const body = JSON.parse(JSON.stringify(data[route])) as Json;
    body.generatedAt = new Date(Date.now()).toISOString();
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "text/plain" } });
  };
  const set = (key: string, patch: Json) => {
    const c = data.factory.deploy.components.find((x: Json) => x.key === key);
    Object.assign(c, patch);
  };
  const posts = () => calls.filter((c) => c.method === "POST");
  return { state, calls, fetch, set, posts, data };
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

const text = (node: Element | null | undefined) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const hold = (root: Element, key: string) => root.querySelector<HTMLButtonElement>(`button[data-deploy-hold="${key}"]`);
const holds = (root: Element) => [...root.querySelectorAll<HTMLButtonElement>("button[data-deploy-hold]")];
const stateOf = (root: Element, key: string) => text(root.querySelector(`[data-deploy-state="${key}"]`));
const noteOf = (root: Element, key: string) => text(root.querySelector(`[data-deploy-note="${key}"]`));
const stepsOf = (root: Element, key: string) =>
  [...root.querySelectorAll(`[data-deploy-steps="${key}"] [data-step]`)].map((s) => `${(s as HTMLElement).dataset.step}:${text(s)}`);
const panel = (root: Element) => root.querySelector<HTMLElement>("#deploy");

const press = (b: Element) => b.dispatchEvent(new Event("pointerdown", { bubbles: true }));
const release = () => document.dispatchEvent(new Event("pointerup", { bubbles: true }));
const key = (b: Element, type: "keydown" | "keyup", k = " ", repeat = false) =>
  b.dispatchEvent(new KeyboardEvent(type, { key: k, repeat, bubbles: true, cancelable: true }));
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Holds a key for `ms`, then lets go. */
async function holdFor(button: Element, ms: number) {
  press(button);
  await advance(ms);
  release();
  await advance(0);
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("the panel", () => {
  it("has no panel on a feed without `factory.deploy`", async () => {
    for (const pager of [false, true]) {
      const { root, app } = await boot(net("phase2-absent"), pager);
      expect(panel(root)).toBeNull();
      expect(holds(root)).toHaveLength(0);
      app.stop();
      document.body.replaceChildren();
    }
  });

  it("is the target of a DEPLOY card's #deploy link, with one row per component", async () => {
    const { root, app } = await boot(net());
    expect(panel(root)?.getAttribute("id")).toBe("deploy");
    expect([...root.querySelectorAll("[data-deploy-row]")].map((r) => (r as HTMLElement).dataset.deployRow)).toEqual([
      "kit-dispatcher",
      "factory-dispatcher",
      "console-server",
    ]);
    app.stop();
  });

  it("shows each row's running and ready versions as short SHAs, how long ago ready passed checks, and the state", async () => {
    const { root, app } = await boot(net());
    const kit = text(root.querySelector('[data-deploy-row="kit-dispatcher"]'));
    expect(kit).toContain("Kit dispatcher");
    expect(kit).toContain("482c91d → 9ac03d");
    expect(kit).toContain("checks passed 30 min ago");
    expect(stateOf(root, "kit-dispatcher")).toBe("ready");
    expect(stateOf(root, "factory-dispatcher")).toBe("current");
    expect(stateOf(root, "console-server")).toBe("rolled back");
    const columns = text(panel(root));
    expect(columns).toContain("482c91d");
    expect(columns).toContain("9ac03de");
    app.stop();
  });

  it("gives every ready row a Hold to deploy key, and the header Hold to update all with the count", async () => {
    const { root, app } = await boot(net());
    expect(holds(root).map((b) => b.dataset.deployHold)).toEqual(["*", "kit-dispatcher"]);
    expect(text(hold(root, "kit-dispatcher"))).toBe("Hold to deploy");
    expect(text(hold(root, "*"))).toBe("Hold to update all");
    expect(text(panel(root)?.querySelector(".oc-sect"))).toContain("1 ready");
    app.stop();
  });

  it("renders a rolled-back state's note", async () => {
    const { root, app } = await boot(net());
    expect(noteOf(root, "console-server")).toBe("Rolled back to 1f2e3d4. Health check failed after 3 minutes; switched back.");
    expect(hold(root, "console-server")).toBeNull();
    app.stop();
  });

  it("collapses to one line when every row is current, and opens with Show", async () => {
    const { root, app } = await boot(
      net("phase2-full", (d) => {
        d.components = d.components.filter((c: Json) => c.state === "current");
        d.components.push({ ...d.components[0], key: "console-server", label: "Console server" });
      }),
    );
    expect(text(panel(root))).toBe("DEPLOYS2 components current · Show");
    expect(root.querySelector("[data-deploy-row]")).toBeNull();
    root.querySelector<HTMLButtonElement>("button[data-deploy-toggle]")!.click();
    expect(root.querySelectorAll("[data-deploy-row]")).toHaveLength(2);
    expect(text(panel(root)?.querySelector(".oc-sect"))).toContain("Hide");
    app.stop();
  });

  it("keeps a just-deployed row's note open for ten minutes", async () => {
    const n = net("phase2-full", (d) => {
      d.components = [{ ...d.components[1], at: "2026-11-24T14:15:00Z", by: "danjamk", note: "Healthy in 41s." }];
    });
    const { root, app } = await boot(n);
    expect(noteOf(root, "factory-dispatcher")).toMatch(/^Deployed 9ac03de at .*\. Healthy in 41s\.$/);
    await advance(11 * 60_000);
    expect(root.querySelector("[data-deploy-note]")).toBeNull();
    expect(text(panel(root))).toContain("1 component current");
    app.stop();
  });

  it("shows the panel on the phone layout too", async () => {
    const { root, app } = await boot(net(), true);
    expect(hold(root, "kit-dispatcher")).not.toBeNull();
    expect(panel(root)).not.toBeNull();
    app.stop();
  });
});

describe("when deploy.available is false", () => {
  it("shows versions and states with no keys, and says how to deploy from the host", async () => {
    const { root, app } = await boot(net("phase2-full", (d) => (d.available = false)));
    expect(holds(root)).toHaveLength(0);
    expect(stateOf(root, "kit-dispatcher")).toBe("ready");
    expect(text(root.querySelector("[data-deploy-row]"))).toContain("482c91d");
    expect(text(panel(root)?.querySelector(".oc-sect"))).toContain("deploy from the host: dx deploy");
    app.stop();
  });

  it("sends nothing on a key press", async () => {
    const n = net("phase2-full", (d) => (d.available = false));
    const { root, app } = await boot(n);
    press(root.querySelector("[data-deploy-row]")!);
    await advance(HOLD_MS + 100);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });
});

describe("the hold", () => {
  it("sends nothing for a short hold", async () => {
    const n = net();
    const { root, app } = await boot(n);
    const b = hold(root, "kit-dispatcher")!;
    press(b);
    await advance(HOLD_MS - 100);
    expect(b.dataset.state).toBe("holding");
    expect(text(b)).toMatch(/^Keep holding · \d+%$/);
    release();
    await advance(HOLD_MS * 2);
    expect(n.posts()).toHaveLength(0);
    expect(hold(root, "kit-dispatcher")?.dataset.state).toBe("idle");
    expect(stateOf(root, "kit-dispatcher")).toBe("ready");
    app.stop();
  });

  it("sends exactly one request for a full hold, however long it is kept", async () => {
    const n = net();
    const { root, app } = await boot(n);
    press(hold(root, "kit-dispatcher")!);
    await advance(HOLD_MS);
    await advance(HOLD_MS * 3);
    release();
    await advance(0);
    expect(n.posts()).toHaveLength(1);
    const post = n.posts()[0]!;
    expect(post.url).toBe("api/deploy");
    expect(post.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(post.body!)).toEqual({ component: "kit-dispatcher" });
    app.stop();
  });

  it("cancels when the pointer leaves the key, the page hides or the window loses focus", async () => {
    const n = net();
    const { root, app } = await boot(n);
    press(hold(root, "kit-dispatcher")!);
    await advance(HOLD_MS - 200);
    hold(root, "kit-dispatcher")!.dispatchEvent(new Event("pointerout", { bubbles: true }));
    await advance(HOLD_MS);
    press(hold(root, "kit-dispatcher")!);
    await advance(HOLD_MS - 200);
    window.dispatchEvent(new Event("blur"));
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });

  it("holds with Space and cancels on release, the same as the pointer", async () => {
    const n = net();
    const { root, app } = await boot(n);
    const b = hold(root, "kit-dispatcher")!;
    key(b, "keydown");
    await advance(HOLD_MS - 100);
    key(b, "keyup");
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(0);
    key(hold(root, "kit-dispatcher")!, "keydown");
    key(hold(root, "kit-dispatcher")!, "keydown", " ", true);
    await advance(HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });

  it("starts no second hold while a request is out", async () => {
    const n = net("phase2-full", (d) => d.components.push({ ...d.components[0], key: "other", label: "Other", ready: "aaaaaaa" }));
    const { root, app } = await boot(n);
    await holdFor(hold(root, "kit-dispatcher")!, HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    // Accepted, the feed still says ready: the other key waits too.
    const other = hold(root, "other");
    if (other) await holdFor(other, HOLD_MS + 100);
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });
});

describe("a rejected request", () => {
  it("shows the error and changes nothing on a 403", async () => {
    const n = net();
    n.state.postStatus = 403;
    const { root, app } = await boot(n);
    const before = stateOf(root, "kit-dispatcher");
    await holdFor(hold(root, "kit-dispatcher")!, HOLD_MS);
    expect(n.posts()).toHaveLength(1);
    expect(noteOf(root, "kit-dispatcher")).toBe("Deploy of Kit dispatcher failed: not allowed (403). Nothing changed.");
    expect(root.querySelector('[data-deploy-note="kit-dispatcher"]')?.getAttribute("role")).toBe("alert");
    expect(stateOf(root, "kit-dispatcher")).toBe(before);
    expect(stateOf(root, "kit-dispatcher")).toBe("ready");
    expect(root.querySelector('[data-deploy-steps]')).toBeNull();
    expect(hold(root, "kit-dispatcher")?.dataset.state).toBe("idle");
    // No retry on its own, and the feed's refresh keeps the error.
    await advance(POLL_MS * 20);
    expect(n.posts()).toHaveLength(1);
    expect(noteOf(root, "kit-dispatcher")).toContain("not allowed (403)");
    app.stop();
  });

  it("says so when the network is down, and when the route is missing", async () => {
    const down = net();
    down.state.postThrows = true;
    const a = await boot(down);
    await holdFor(hold(a.root, "kit-dispatcher")!, HOLD_MS);
    expect(noteOf(a.root, "kit-dispatcher")).toBe("Deploy of Kit dispatcher failed: no answer from the server. Nothing changed.");
    a.app.stop();
    document.body.replaceChildren();

    const missing = net();
    missing.state.postStatus = 404;
    const b = await boot(missing);
    await holdFor(hold(b.root, "kit-dispatcher")!, HOLD_MS);
    expect(noteOf(b.root, "kit-dispatcher")).toContain("no such route (404)");
    b.app.stop();
  });

  it("clears the error with the next hold", async () => {
    const n = net();
    n.state.postStatus = 403;
    const { root, app } = await boot(n);
    await holdFor(hold(root, "kit-dispatcher")!, HOLD_MS);
    expect(noteOf(root, "kit-dispatcher")).not.toBe("");
    n.state.postStatus = 202;
    await holdFor(hold(root, "kit-dispatcher")!, HOLD_MS);
    expect(n.posts()).toHaveLength(2);
    expect(noteOf(root, "kit-dispatcher")).toBe("");
    app.stop();
  });

  it("reports a request the feed never shows after two minutes, and sends nothing more", async () => {
    const n = net();
    const { root, app } = await boot(n);
    await holdFor(hold(root, "kit-dispatcher")!, HOLD_MS);
    expect(stateOf(root, "kit-dispatcher")).toBe("deploying");
    await advance(POLL_MS * (MAX_POLLS + 1));
    expect(noteOf(root, "kit-dispatcher")).toContain("accepted, but the feed hasn't shown it yet");
    expect(stateOf(root, "kit-dispatcher")).toBe("ready");
    expect(n.posts()).toHaveLength(1);
    app.stop();
  });
});

describe("following a deploy", () => {
  it("shows each step until the state settles, then deployed with its note", async () => {
    const n = net();
    const { root, app } = await boot(n);
    await holdFor(hold(root, "kit-dispatcher")!, HOLD_MS);
    // Accepted: the row reads as deploying at once, and its key is busy and can't be held again.
    expect(stateOf(root, "kit-dispatcher")).toBe("deploying");
    expect(hold(root, "kit-dispatcher")?.dataset.state).toBe("busy");
    expect(hold(root, "kit-dispatcher")?.disabled).toBe(true);

    n.set("kit-dispatcher", { state: "deploying", step: "installing", at: "2026-11-24T14:20:01Z", by: "danjamk" });
    await advance(POLL_MS);
    expect(stateOf(root, "kit-dispatcher")).toBe("deploying");
    expect(stepsOf(root, "kit-dispatcher").map((s) => s.split(":")[0])).toEqual(["done", "done", "now", "later", "later", "later"]);
    expect(root.querySelector('[data-deploy-steps="kit-dispatcher"]')?.getAttribute("aria-live")).toBe("polite");

    n.set("kit-dispatcher", { step: "waiting for runs: kit #244 · 18m" });
    await advance(POLL_MS);
    const steps = stepsOf(root, "kit-dispatcher");
    expect(steps.map((s) => s.split(":")[0])).toEqual(["done", "done", "done", "now", "later", "later"]);
    expect(steps[3]).toContain("kit #244 · 18m");

    n.set("kit-dispatcher", { state: "current", step: null, running: "9ac03de", note: "Healthy in 41s.", at: new Date(Date.now()).toISOString() });
    await advance(POLL_MS);
    expect(stateOf(root, "kit-dispatcher")).toBe("current");
    expect(root.querySelector("[data-deploy-steps]")).toBeNull();
    expect(noteOf(root, "kit-dispatcher")).toMatch(/^Deployed 9ac03de at .*\. Healthy in 41s\.$/);
    expect(n.posts()).toHaveLength(1);

    // Settled: the 2 s polling stops (the page's own 15 s refresh goes on).
    const reads = () => n.calls.filter((c) => c.url === "api/factory").length;
    const settled = reads();
    await advance(POLL_MS * 5);
    expect(reads() - settled).toBeLessThanOrEqual(1);
    app.stop();
  });

  it("ends in rolled back with the deployer's note", async () => {
    const n = net();
    const { root, app } = await boot(n);
    await holdFor(hold(root, "kit-dispatcher")!, HOLD_MS);
    n.set("kit-dispatcher", { state: "deploying", step: "restarting" });
    await advance(POLL_MS);
    n.set("kit-dispatcher", { state: "rolled_back", step: null, ready: "9ac03de", running: "482c91d", note: "Health check failed 30s after restart." });
    await advance(POLL_MS);
    expect(stateOf(root, "kit-dispatcher")).toBe("rolled back");
    expect(noteOf(root, "kit-dispatcher")).toBe("Rolled back to 482c91d. Health check failed 30s after restart.");
    expect(hold(root, "kit-dispatcher")).toBeNull();
    app.stop();
  });

  it("follows a deploy someone else started", async () => {
    const n = net();
    n.set("kit-dispatcher", { state: "deploying", step: "fetching", at: "2026-11-24T14:19:00Z", by: "danjamk" });
    const { root, app } = await boot(n);
    expect(stepsOf(root, "kit-dispatcher")[0]).toMatch(/^now:/);
    n.set("kit-dispatcher", { step: "checks verified" });
    await advance(POLL_MS);
    expect(stepsOf(root, "kit-dispatcher")[1]).toMatch(/^now:/);
    expect(holds(root)).toHaveLength(0);
    app.stop();
  });
});

describe("Update all", () => {
  const two = (d: Json) => {
    d.components[1] = { ...d.components[1], state: "ready", running: "1111111", ready: "2222222", at: "2026-11-24T14:00:00Z" };
  };

  it("sends nothing for a short hold, and one request for the first ready row for a full hold", async () => {
    const n = net("phase2-full", two);
    const { root, app } = await boot(n);
    await holdFor(hold(root, "*")!, HOLD_MS - 100);
    expect(n.posts()).toHaveLength(0);
    await holdFor(hold(root, "*")!, HOLD_MS);
    expect(n.posts().map((p) => JSON.parse(p.body!).component)).toEqual(["kit-dispatcher"]);
    expect(text(hold(root, "*"))).toBe("Updating…");
    expect(text(hold(root, "factory-dispatcher"))).toBe("Queued");
    app.stop();
  });

  it("asks for the next row only after the first has settled, in table order", async () => {
    const n = net("phase2-full", two);
    const { root, app } = await boot(n);
    await holdFor(hold(root, "*")!, HOLD_MS);
    n.set("kit-dispatcher", { state: "deploying", step: "installing" });
    await advance(POLL_MS * 3);
    expect(n.posts()).toHaveLength(1);
    n.set("kit-dispatcher", { state: "current", step: null, running: "9ac03de" });
    await advance(POLL_MS);
    expect(n.posts().map((p) => JSON.parse(p.body!).component)).toEqual(["kit-dispatcher", "factory-dispatcher"]);
    n.set("factory-dispatcher", { state: "current", running: "2222222" });
    await advance(POLL_MS * 2);
    expect(n.posts()).toHaveLength(2);
    expect(hold(root, "*")).toBeNull();
    app.stop();
  });

  it("stops at a rollback and leaves the rows after it ready", async () => {
    const n = net("phase2-full", two);
    const { root, app } = await boot(n);
    await holdFor(hold(root, "*")!, HOLD_MS);
    n.set("kit-dispatcher", { state: "deploying", step: "restarting" });
    await advance(POLL_MS);
    n.set("kit-dispatcher", { state: "rolled_back", step: null, ready: "9ac03de", note: "Health check failed." });
    await advance(POLL_MS * 3);
    expect(n.posts()).toHaveLength(1);
    expect(text(root.querySelector('[data-part="deploy-stopped"]'))).toContain("Kit dispatcher rolled back");
    expect(stateOf(root, "factory-dispatcher")).toBe("ready");
    expect(hold(root, "factory-dispatcher")?.dataset.state).toBe("idle");
    app.stop();
  });

  it("stops when the active row stays deploying too long, and frees the keys", async () => {
    const n = net("phase2-full", two);
    const { root, app } = await boot(n);
    await holdFor(hold(root, "*")!, HOLD_MS);
    n.set("kit-dispatcher", { state: "deploying", step: "restarting" });
    await advance(POLL_MS * (MAX_POLLS + 2));
    expect(n.posts()).toHaveLength(1);
    expect(text(root.querySelector('[data-part="deploy-stopped"]'))).toContain("Kit dispatcher is still deploying");
    expect(hold(root, "*")?.dataset.state).toBe("idle");
    expect(hold(root, "factory-dispatcher")?.dataset.state).toBe("idle");
    app.stop();
  });

  it("stops at a rejected request, shows its error and changes nothing", async () => {
    const n = net("phase2-full", two);
    n.state.postStatus = 403;
    const { root, app } = await boot(n);
    await holdFor(hold(root, "*")!, HOLD_MS);
    await advance(POLL_MS * 3);
    expect(n.posts()).toHaveLength(1);
    expect(noteOf(root, "kit-dispatcher")).toContain("not allowed (403)");
    expect(text(root.querySelector('[data-part="deploy-stopped"]'))).toContain("Update all stopped at Kit dispatcher");
    expect(stateOf(root, "kit-dispatcher")).toBe("ready");
    expect(stateOf(root, "factory-dispatcher")).toBe("ready");
    app.stop();
  });
});

describe("a lost feed", () => {
  it("disables the keys, so a build the page can't vouch for is never sent", async () => {
    const n = net();
    const { root, app } = await boot(n);
    expect(hold(root, "kit-dispatcher")?.dataset.state).toBe("idle");
    n.state.readsFail = true;
    await advance(60_000);
    expect(hold(root, "kit-dispatcher")?.dataset.state).toBe("blocked");
    expect(hold(root, "kit-dispatcher")?.disabled).toBe(true);
    press(hold(root, "kit-dispatcher")!);
    await advance(HOLD_MS + 100);
    expect(n.posts()).toHaveLength(0);
    app.stop();
  });
});

describe("scope", () => {
  const deploy = {
    available: true,
    components: [
      { key: "a", label: "A", source: "s1", running: null, ready: null, state: "current", step: null, at: null, by: null, note: null },
      { key: "b", label: "B", source: "s2", running: null, ready: null, state: "current", step: null, at: null, by: null, note: null },
      { key: "c", label: "C", source: null, running: null, ready: null, state: "current", step: null, at: null, by: null, note: null },
      { key: "d", label: "D", source: "s3", running: null, ready: null, state: "current", step: null, at: null, by: null, note: null },
    ],
  } as any;
  const seen = [
    { source: "s1", repo: "one" },
    { source: "s2", repo: "two" },
  ];

  it("keeps every component for All", () => {
    expect(deployInScope(deploy, { key: "all", label: "All", repos: null }, seen).components).toHaveLength(4);
  });

  it("keeps a chip's sources, components with no source, and sources the page has no items for", () => {
    const keys = deployInScope(deploy, { key: "p", label: "P", repos: ["one"] }, seen).components.map((c: any) => c.key);
    expect(keys).toEqual(["a", "c", "d"]);
  });

  it("matches repos with or without the owner, as the rest of the scope does", () => {
    const owned = [
      { source: "s1", repo: "owner/one" },
      { source: "s2", repo: "owner/two" },
    ];
    expect(deployInScope(deploy, { key: "p", label: "P", repos: ["one"] }, owned).components.map((c: any) => c.key)).toEqual(["a", "c", "d"]);
    expect(deployInScope(deploy, { key: "p", label: "P", repos: ["owner/two"] }, seen).components.map((c: any) => c.key)).toEqual(["b", "c", "d"]);
  });
});

describe("steps", () => {
  it("reads the deployer's step names and what they add", () => {
    expect(stepOf(null)).toBeNull();
    expect(stepOf("installing")).toEqual({ index: 2, detail: null });
    expect(stepOf("waiting_for_runs")).toEqual({ index: 3, detail: null });
    expect(stepOf("Waiting for runs: kit #244 · 18m")).toEqual({ index: 3, detail: "kit #244 · 18m" });
    expect(stepOf("restarting (attempt 2)")).toEqual({ index: 4, detail: "attempt 2" });
    expect(stepOf("reticulating")).toEqual({ index: -1, detail: "reticulating" });
  });

  it("shows a step it doesn't know, as it came", async () => {
    const n = net();
    n.set("kit-dispatcher", { state: "deploying", step: "reticulating" });
    const { root, app } = await boot(n);
    expect(stepsOf(root, "kit-dispatcher")).toEqual(["now:reticulating"]);
    app.stop();
  });
});

describe("requestDeploy", () => {
  it("posts the component to a route relative to the page, and doesn't read the body", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    await requestDeploy("kit-dispatcher", async (url, init) => {
      calls.push({ url, init });
      return new Response("not json", { status: 202 });
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("api/deploy");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(JSON.parse(calls[0]!.init?.body as string)).toEqual({ component: "kit-dispatcher" });
  });

  it("throws with the status for anything but 202", async () => {
    for (const status of [403, 404, 409, 500]) {
      await expect(requestDeploy("x", async () => new Response("", { status }))).rejects.toMatchObject({ kind: "status", status });
    }
    await expect(
      requestDeploy("x", async () => {
        throw new TypeError("down");
      }),
    ).rejects.toMatchObject({ kind: "network" });
  });
});
