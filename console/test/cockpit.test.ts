// @vitest-environment happy-dom
// The cockpit band (plan C-2): chips, the work panel, the spend dial, the last
// 24 hours and the History link, built from the Phase 2 fixtures with and
// without the optional fields; then the app shell with a chip chosen.
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkFactory, checkRuns, checkWaiting, type Fetch } from "../src/api";
import { REFRESH_MS, renderDesktop, renderPager, startApp, type Snapshot } from "../src/app";
import {
  checkPanels,
  chipViews,
  cockpit,
  dayPanel,
  historyHref,
  loadScope,
  saveScope,
  scopeNav,
  SCOPE_KEY,
  spendDial,
  workPanel,
  workView,
} from "../src/cockpit";
import { feedState, spendView } from "../src/view";
import { chipFor, scopeChips } from "../src/scope";

type Json = Record<string, any>;
const raw = import.meta.glob<Json>("./fixtures/*.json", { eager: true, import: "default" });
const START = Date.parse("2026-11-24T14:20:00Z");

const copy = (name: string): Json => JSON.parse(JSON.stringify(raw[`./fixtures/${name}.json`]));
function fixture(name: string, mutate: (data: Json) => void = () => undefined): Snapshot {
  const f = copy(name);
  mutate(f);
  return { waiting: checkWaiting(f.waiting, ""), runs: checkRuns(f.runs, ""), factory: checkFactory(f.factory, "") };
}

/** What a reader sees: each text node on its own, so adjacent spans don't run together. */
function text(node: Element | null): string {
  const parts: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 3) parts.push(n.textContent ?? "");
    else n.childNodes.forEach(walk);
  };
  if (node) walk(node);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}
const part = (root: Element, name: string) => root.querySelector<HTMLElement>(`[data-part="${name}"]`);
const live = (s: Snapshot) => {
  const now = Date.parse(s.factory.generatedAt) + 5_000;
  return { now, feed: feedState({ now, startedAt: now - 10_000, lastSuccessAt: now, generatedAt: [s.factory.generatedAt] }) };
};

describe("scope chips", () => {
  it("puts All first, then the feed's projects in order, each with its waiting count", () => {
    const s = fixture("phase2-full");
    const { chips, chip } = chipViews(s, null);
    expect(chip.key).toBe("all");
    expect(chips.map((c) => [c.key, c.label, c.waiting, c.selected])).toEqual([
      ["all", "All", 6, true],
      ["factory", "Factory", 2, false],
      ["reference", "Reference build", 2, false],
      ["testbed", "Testbed", 2, false],
    ]);
  });

  it("falls back to one chip per repo without projects", () => {
    const { chips } = chipViews(fixture("phase2-absent"), null);
    expect(chips.map((c) => c.label)).toEqual(["All", "reference-build", "secure-agent-workflow", "agent-testbed"]);
  });

  it("shows the waiting count on every chip, whichever is selected, and none when zero", () => {
    const s = fixture("phase2-full");
    const nav = scopeNav(chipViews(s, "testbed").chips)!;
    const buttons = [...nav.querySelectorAll("button")];
    expect(buttons.map((b) => [b.getAttribute("data-scope"), b.getAttribute("aria-pressed"), text(b)])).toEqual([
      ["all", "false", "All 6"],
      ["factory", "false", "Factory 2"],
      ["reference", "false", "Reference build 2"],
      ["testbed", "true", "Testbed 2"],
    ]);
    const calm = scopeNav(chipViews(fixture("phase2-full", (d) => (d.waiting.items = [])), null).chips)!;
    expect(calm.querySelector(".oc-scope__n")).toBeNull();
  });

  it("offers no row for a feed about one repo", () => {
    const only = fixture("phase2-full", (d) => {
      const keep = (x: Json) => x.repo === "reference-build";
      d.waiting.items = d.waiting.items.filter(keep);
      d.runs.runs = d.runs.runs.filter(keep);
      d.factory.queue = d.factory.queue.filter(keep);
      delete d.factory.projects;
    });
    expect(scopeChips(only.waiting, only.runs, only.factory)).toHaveLength(1);
    expect(scopeNav(chipViews(only, null).chips)).toBeNull();
  });

  it("reads a key the feed no longer has as All", () => {
    const s = fixture("phase2-full");
    expect(chipViews(s, "gone").chip.key).toBe("all");
    expect(chipFor(scopeChips(s.waiting, s.runs, s.factory), "gone").key).toBe("all");
  });
});

describe("the work view", () => {
  const { now } = live(fixture("phase2-full"));

  it("counts waiting, running and queued, with ready and held", () => {
    const w = workView(fixture("phase2-full"), now);
    expect([w.waiting, w.running, w.queued, w.ready, w.held]).toEqual([6, 2, 6, 1, 5]);
    expect(w.slots).toEqual({ used: 2, cap: 3 });
  });

  it("names the oldest waiting item and the longest run", () => {
    const w = workView(fixture("phase2-full"), now);
    // The oldest waiting item is 13:40; the longest run started 14:02. The clock is 14:20:05.
    expect(w.oldest).toBe("40m");
    expect(w.longest).toBe("18m");
  });

  it("has none of either when nothing is listed", () => {
    const w = workView(fixture("idle-empty-queue"), now);
    expect([w.waiting, w.running, w.queued, w.oldest, w.longest, w.repos]).toEqual([0, 0, 0, null, null, []]);
  });

  it("follows the chosen chip", () => {
    const s = fixture("phase2-full");
    const { view } = cockpit(s, "reference", now, { wide: true });
    const w = workView(view, now);
    expect([w.waiting, w.running, w.queued]).toEqual([2, 1, 2]);
    expect(w.repos.map((r) => r.repo)).toEqual(["reference-build"]);
  });

  it("gives the same answer with and without the Phase 2 fields", () => {
    const full = workView(fixture("phase2-full"), now);
    const absent = workView(fixture("phase2-absent"), now);
    expect(absent).toEqual(full);
  });
});

describe("the work panel", () => {
  const s = fixture("phase2-full");
  const { now } = live(s);
  const panel = workPanel(workView(s, now), "all");

  it("shows the three counts with their sub-lines", () => {
    expect(text(part(panel, "count-needs"))).toBe("Waiting on me 6 oldest 40m");
    expect(text(part(panel, "count-running"))).toBe("Running 2 longest 18m");
    expect(text(part(panel, "count-queued"))).toBe("Queued 6 1 ready · 5 held");
  });

  it("dims a zero count and says what is empty", () => {
    const idle = workPanel(workView(fixture("idle-empty-queue"), now), "all");
    expect([...idle.querySelectorAll(".oc-count--zero")]).toHaveLength(3);
    expect(text(idle.querySelector(".oc-count--needs"))).toContain("nothing waiting");
    expect(text(idle.querySelector(".oc-count--queued"))).toContain("queue empty");
    expect(idle.querySelector(".oc-repos")).toBeNull();
  });

  it("draws one stacked bar in the order waiting, running, ready, held, each as its count", () => {
    const bar = part(panel, "work-bar")!;
    expect(bar.getAttribute("role")).toBe("img");
    expect(bar.getAttribute("aria-label")).toBe("6 waiting on me, 2 running, 6 queued");
    const segments = [...bar.children].map((c) => [c.className, (c as HTMLElement).style.getPropertyValue("--n")]);
    expect(segments).toEqual([
      ["oc-fill--needs", "6"],
      ["oc-fill--running", "2"],
      ["oc-fill--queued", "1"],
      ["oc-fill--held", "5"],
    ]);
  });

  it("leaves a zero segment out, so only counts above zero take width", () => {
    const calm = workPanel(workView(fixture("phase2-full", (d) => (d.waiting.items = [])), now), "all");
    expect([...part(calm, "work-bar")!.children].map((c) => c.className)).toEqual(["oc-fill--running", "oc-fill--queued", "oc-fill--held"]);
  });

  it("draws a thin bar per repo on one scale, with the counts and a label", () => {
    const rows = [...panel.querySelectorAll<HTMLAnchorElement>(".oc-repo-row")];
    expect(rows.map((r) => r.getAttribute("data-repo"))).toEqual(["reference-build", "secure-agent-workflow", "agent-testbed"]);
    const ref = rows[0]!;
    expect(ref.getAttribute("aria-label")).toBe("reference-build: 2 waiting, 1 running, 2 queued. Open history");
    expect(text(ref.querySelector(".oc-repo-row__n"))).toBe("2 · 1 · 2");
    // The busiest repos (reference-build and secure-agent-workflow: 2 + 1 + 2 = 5) set the unit.
    expect(part(panel, "repos")!.style.getPropertyValue("--unit")).toBe("20%");
    expect([...ref.querySelectorAll(".oc-repo-row__bar > span")].map((c) => [c.className, (c as HTMLElement).style.getPropertyValue("--n")])).toEqual([
      ["oc-fill--needs", "2"],
      ["oc-fill--running", "1"],
      ["oc-fill--queued", "1"],
      ["oc-fill--held", "1"],
    ]);
  });

  it("opens History filtered to the repo, in the current scope", () => {
    const rows = [...panel.querySelectorAll<HTMLAnchorElement>(".oc-repo-row")];
    expect(rows[0]!.getAttribute("href")).toBe("history.html?repo=reference-build");
    const scoped = workPanel(workView(fixture("phase2-full"), now), "reference");
    expect(scoped.querySelector(".oc-repo-row")!.getAttribute("href")).toBe("history.html?scope=reference&repo=reference-build");
  });

  it("reads the slots off the factory", () => {
    expect(text(panel.querySelector(".oc-sect__end"))).toBe("3 repos · slots 2/3");
  });
});

describe("History links", () => {
  it("are relative to the page, with the scope and repo in the query", () => {
    expect(historyHref("all")).toBe("history.html");
    expect(historyHref("kit")).toBe("history.html?scope=kit");
    expect(historyHref("kit", "owner/kit-web")).toBe("history.html?scope=kit&repo=kit-web");
    expect(historyHref("all", "a b")).toBe("history.html?repo=a+b");
  });
});

describe("the spend dial", () => {
  const s = fixture("phase2-full");
  const now = Date.parse(s.factory.generatedAt);

  it("draws the track, the near-limit band, the fill, the limit and the forecast", () => {
    const dial = spendDial({ ...spendView(s.factory, now), forecastUsd: 50 });
    expect([...dial.querySelectorAll("path")].map((p) => p.getAttribute("class"))).toEqual(["track", "near", "fill"]);
    expect(dial.querySelector(".limit")).not.toBeNull();
    expect(dial.querySelector(".forecast")).not.toBeNull();
    expect(text(dial.querySelector(".val"))).toBe("$23.06");
    expect(text(dial.querySelector(".sub"))).toBe("OF $75 LIMIT");
    expect(dial.getAttribute("aria-label")).toContain("$23.06 of a $75 limit");
  });

  it("turns the fill red from 80% of the limit, and leaves the forecast out without a burn rate", () => {
    const near = fixture("paused-spend");
    const v = spendView(near.factory, Date.parse(near.factory.generatedAt));
    const dial = spendDial({ ...v, todayUsd: v.limitUsd * 0.85, forecastUsd: null });
    expect(dial.querySelector(".fill")!.getAttribute("class")).toBe("fill fill--near");
    expect(dial.querySelector(".forecast")).toBeNull();
    expect(dial.getAttribute("aria-label")).not.toContain("forecast");
  });

  it("is the factory's whatever the scope: the same dial under every chip", () => {
    const first = cockpit(s, null, now, { wide: true }).band.querySelector(".oc-spend")!;
    const second = cockpit(s, "testbed", now, { wide: true }).band.querySelector(".oc-spend")!;
    expect(second.innerHTML).toBe(first.innerHTML);
  });

  it("carries a phone strip and the runway line", () => {
    const panel = cockpit(s, null, now, { wide: true }).band.querySelector<HTMLElement>(".oc-spend")!;
    expect(text(panel.querySelector(".oc-spend__row"))).toContain("$23.06 of $75");
    expect(text(panel.querySelector(".oc-spend__foot"))).toContain(spendView(s.factory, now).runwayLine);
  });
});

describe("the last 24 hours", () => {
  const s = fixture("phase2-full");

  it("shows the four figures, the failed count and the History link", () => {
    const panel = dayPanel(s.factory.last24h, "all")!;
    expect([...panel.querySelectorAll(".oc-fig")].map((f) => text(f))).toEqual(["PRs merged 7", "Runs finished 11 1 failed", "Spend $58.40", "Sent back 2"]);
    const link = part(panel, "history-link") as HTMLAnchorElement;
    expect(text(link)).toBe("History and trends →");
    expect(link.getAttribute("href")).toBe("history.html");
  });

  it("drops the failed line at zero, and carries the scope into the link", () => {
    const panel = dayPanel({ merged: 3, runsFinished: 3, sentBack: 0, failed: 0, costUsd: 1 }, "testbed")!;
    expect(panel.querySelector(".oc-fig__sub")).toBeNull();
    expect(part(panel, "history-link")!.getAttribute("href")).toBe("history.html?scope=testbed");
  });

  it("is absent without last24h, and the dial then takes its column", () => {
    const old = fixture("phase2-absent");
    const now = Date.parse(old.factory.generatedAt);
    expect(dayPanel(old.factory.last24h, "all")).toBeNull();
    const band = cockpit(old, null, now, { wide: true }).band;
    expect(part(band, "last24h")).toBeNull();
    expect(part(band, "spend")!.style.getPropertyValue("grid-column")).toBe("span 2");
    // The phone's band is one column, so the dial never spans.
    expect(part(cockpit(old, null, now, { wide: false }).band, "spend")!.style.getPropertyValue("grid-column")).toBe("");
    // With the panel there, the dial keeps its own column.
    expect(part(cockpit(s, null, now, { wide: true }).band, "spend")!.style.getPropertyValue("grid-column")).toBe("");
  });
});

describe("which sources Check now reaches", () => {
  const s = fixture("phase2-full");
  const names = (key: string | null) => checkPanels(chipViews(s, key).chip, s).map((p) => p.source);

  it("is every source that offers a check, under All", () => {
    expect(names(null)).toEqual(["source-b", "factory", "source-c"]);
  });

  it("is the project's own sources under a project chip", () => {
    expect(names("reference")).toEqual(["source-b"]);
    expect(names("factory")).toEqual(["factory"]);
    expect(names("testbed")).toEqual(["source-c"]);
  });

  it("leaves out a source that doesn't offer one, and is empty on a feed without controls.check", () => {
    const some = fixture("phase2-full", (d) => (d.factory.sources[0].controls.check = false));
    expect(checkPanels(chipViews(some, null).chip, some).map((p) => p.source)).toEqual(["factory", "source-c"]);
    const none = fixture("phase2-absent");
    expect(checkPanels(chipViews(none, null).chip, none)).toEqual([]);
  });

  it("is the one queue on a single-source feed", () => {
    const one = fixture("controls-single-source", (d) => (d.factory.controls.check = true));
    expect(checkPanels(chipViews(one, null).chip, one).map((p) => p.source)).toHaveLength(1);
  });
});

describe("the scope kept on this device", () => {
  it("round-trips and shrugs off a storage that throws", () => {
    const store = new Map<string, string>();
    const storage = () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    expect(loadScope(storage)).toBeNull();
    saveScope("testbed", storage);
    expect(store.get(SCOPE_KEY)).toBe("testbed");
    expect(loadScope(storage)).toBe("testbed");
    const broken = () => {
      throw new Error("blocked");
    };
    expect(loadScope(broken)).toBeNull();
    expect(() => saveScope("all", broken)).not.toThrow();
  });
});

describe("the page with the band", () => {
  it("renders the chips, the band and Check now on desktop, above the columns", () => {
    const s = fixture("phase2-full");
    const { feed, now } = live(s);
    const page = renderDesktop(s, feed, now);
    const order = [...page.children].map((c) => c.getAttribute("data-part") ?? c.tagName.toLowerCase());
    expect(order.indexOf("cockpit-block")).toBeGreaterThan(order.indexOf("header"));
    expect(order.indexOf("cockpit-block")).toBeLessThan(order.indexOf("columns"));
    expect(page.querySelectorAll(".oc-scope__chip")).toHaveLength(4);
    expect(part(page, "work")).not.toBeNull();
    expect(part(page, "last24h")).not.toBeNull();
    const check = page.querySelector<HTMLButtonElement>('header button[data-part="check-scope"]')!;
    expect(text(check)).toBe("Check now");
    expect(JSON.parse(check.getAttribute("data-check-sources")!)).toEqual(["source-b", "factory", "source-c"]);
  });

  it("renders the band on the phone too, with the dial spanning nothing", () => {
    const s = fixture("phase2-absent");
    const { feed, now } = live(s);
    const page = renderPager(s, feed, now);
    expect(part(page, "work")).not.toBeNull();
    expect(part(page, "last24h")).toBeNull();
    expect(part(page, "spend")!.style.getPropertyValue("grid-column")).toBe("");
    expect(page.querySelector('button[data-part="check-scope"]')).toBeNull();
  });

  it("filters the band and everything under it to the chip, and keeps spend and the sources whole", () => {
    const s = fixture("phase2-full");
    const { feed, now } = live(s);
    const all = renderDesktop(s, feed, now);
    const page = renderDesktop(s, feed, now, undefined, "three", undefined, "reference");
    expect(page.querySelector('.oc-scope__chip[aria-pressed="true"]')!.getAttribute("data-scope")).toBe("reference");
    expect(text(part(page, "count-needs"))).toContain("Waiting on me 2");
    expect(page.querySelectorAll('[data-section="waiting"] .oc-alarm')).toHaveLength(2);
    expect(page.querySelectorAll('[data-part="source-panel"]')).toHaveLength(all.querySelectorAll('[data-part="source-panel"]').length);
    expect(part(page, "spend")!.innerHTML).toBe(part(all, "spend")!.innerHTML);
    const check = page.querySelector<HTMLButtonElement>('button[data-part="check-scope"]')!;
    expect(JSON.parse(check.getAttribute("data-check-sources")!)).toEqual(["source-b"]);
  });

  it("dims the band when the feed is lost", () => {
    const s = fixture("phase2-full");
    const now = Date.parse(s.factory.generatedAt) + 10 * 60_000;
    const feed = feedState({ now, startedAt: now - 20 * 60_000, lastSuccessAt: now - 10 * 60_000, generatedAt: [s.factory.generatedAt] });
    expect(feed.state).toBe("lost");
    expect(renderDesktop(s, feed, now).querySelector(".oc-cockpit")!.classList.contains("oc-degraded")).toBe(true);
  });

  it("renders an old feed with no Phase 2 fields: repo chips, the band, no 24-hour panel", () => {
    const s = fixture("phase2-absent");
    const { feed, now } = live(s);
    const page = renderDesktop(s, feed, now);
    expect(page.querySelectorAll(".oc-scope__chip")).toHaveLength(4);
    expect(part(page, "last24h")).toBeNull();
    expect(part(page, "work")).not.toBeNull();
    expect(page.querySelector('button[data-part="check-scope"]')).toBeNull();
  });
});

// ---- The app shell ------------------------------------------------------------

const media = (matches: boolean) => ({ matches, addEventListener: () => undefined });
type Call = { url: string; method: string; body: string | null };

function net(name: string) {
  const data = copy(name);
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: (init?.body as string | undefined) ?? null });
    if (method === "POST") return new Response("{}", { status: 202 });
    const route = url.replace(/^api\//, "").replace(/\?.*$/, "");
    const body = JSON.parse(JSON.stringify(data[route])) as Json;
    body.generatedAt = new Date(Date.now()).toISOString();
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { fetch, calls, posts: () => calls.filter((c) => c.method === "POST") };
}

async function boot(n: ReturnType<typeof net>, storage?: () => { getItem(k: string): string | null; setItem(k: string, v: string): void }) {
  vi.useFakeTimers({ now: START });
  const root = document.createElement("div");
  document.body.appendChild(root);
  const app = startApp({ root, fetch: n.fetch, matchMedia: () => media(false), ...(storage ? { storage } : {}) });
  await vi.advanceTimersByTimeAsync(0);
  return { root, app };
}

const memory = () => {
  const store = new Map<string, string>();
  return { store, storage: () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }) };
};

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("the app with scope chips", () => {
  it("filters to the chip pressed, remembers it, and a reload opens on it", async () => {
    const { store, storage } = memory();
    const { root, app } = await boot(net("phase2-full"), storage);
    expect(text(part(root, "count-needs"))).toContain("Waiting on me 6");
    root.querySelector<HTMLButtonElement>('button[data-scope="testbed"]')!.click();
    expect(text(part(root, "count-needs"))).toContain("Waiting on me 2");
    expect(root.querySelector('.oc-scope__chip[aria-pressed="true"]')!.getAttribute("data-scope")).toBe("testbed");
    expect(store.get(SCOPE_KEY)).toBe("testbed");
    app.stop();
    document.body.replaceChildren();

    const again = await boot(net("phase2-full"), storage);
    expect(again.root.querySelector('.oc-scope__chip[aria-pressed="true"]')!.getAttribute("data-scope")).toBe("testbed");
    again.root.querySelector<HTMLButtonElement>('button[data-scope="all"]')!.click();
    expect(text(part(again.root, "count-needs"))).toContain("Waiting on me 6");
    again.app.stop();
  });

  it("opens on All when the saved chip is one the feed doesn't have", async () => {
    const { storage, store } = memory();
    store.set(SCOPE_KEY, "gone");
    const { root, app } = await boot(net("phase2-full"), storage);
    expect(root.querySelector('.oc-scope__chip[aria-pressed="true"]')!.getAttribute("data-scope")).toBe("all");
    app.stop();
  });

  it("keeps the chip through the 15 s refresh", async () => {
    const { storage } = memory();
    const n = net("phase2-full");
    const { root, app } = await boot(n, storage);
    root.querySelector<HTMLButtonElement>('button[data-scope="factory"]')!.click();
    await vi.advanceTimersByTimeAsync(REFRESH_MS + 100);
    expect(root.querySelector('.oc-scope__chip[aria-pressed="true"]')!.getAttribute("data-scope")).toBe("factory");
    app.stop();
  });
});

describe("the header's Refresh and Check now", () => {
  it("holds both, Refresh then Check now", async () => {
    const { root, app } = await boot(net("phase2-full"), memory().storage);
    const buttons = [...root.querySelectorAll("header button")].map((b) => text(b));
    expect(buttons).toEqual(["Refresh", "Check now"]);
    app.stop();
  });

  it("sends one POST for each source in scope, under All", async () => {
    const n = net("phase2-full");
    const { root, app } = await boot(n, memory().storage);
    root.querySelector<HTMLButtonElement>('button[data-part="check-scope"]')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(n.posts().map((p) => [p.url, JSON.parse(p.body!)])).toEqual([
      ["api/check", { source: "source-b" }],
      ["api/check", { source: "factory" }],
      ["api/check", { source: "source-c" }],
    ]);
    // While they wait, the header's button is busy.
    const busy = root.querySelector<HTMLButtonElement>('button[data-part="check-scope"]')!;
    expect(busy.disabled).toBe(true);
    expect(text(busy)).toBe("Checking…");
    app.stop();
  });

  it("checks only the chosen project's sources", async () => {
    const n = net("phase2-full");
    const { root, app } = await boot(n, memory().storage);
    root.querySelector<HTMLButtonElement>('button[data-scope="reference"]')!.click();
    root.querySelector<HTMLButtonElement>('button[data-part="check-scope"]')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(n.posts().map((p) => JSON.parse(p.body!))).toEqual([{ source: "source-b" }]);
    app.stop();
  });

  it("is hidden when no source allows a check", async () => {
    const { root, app } = await boot(net("phase2-absent"), memory().storage);
    expect(root.querySelector('button[data-part="check-scope"]')).toBeNull();
    expect(root.querySelector('button[data-part="refresh"]')).not.toBeNull();
    app.stop();
  });
});
