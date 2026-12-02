// @vitest-environment happy-dom
// The Phase 1 components (W1-3), rendered in happy-dom against the route
// contract's fixtures (W1-1) and W1-2's view model.
import { describe, expect, it } from "vitest";
import { checkFactory, checkRuns, checkWaiting, type Factory, type Run, type RunState, type Runs, type Waiting } from "../src/api";
import {
  age,
  alarmCard,
  bulletBar,
  bulletTrack,
  feedStatus,
  issueHoverCard,
  issueToken,
  issueTokenWithHover,
  key,
  linkOut,
  logStep,
  logView,
  parseTierLine,
  plainReason,
  primaryReason,
  queuedHover,
  QUEUE_URL,
  runHover,
  statusGlyph,
  stopAnnouncement,
  stopControl,
  stopSequence,
  textLink,
} from "../src/components";
import { githubHref, logHref } from "../src/dom";
import { feedState, waitingView, type WaitingCard } from "../src/view";

type Raw = { waiting: unknown; runs: unknown; factory: unknown };
type State = { waiting: Waiting; runs: Runs; factory: Factory };

const raw = import.meta.glob<Raw>("./fixtures/*.json", { eager: true, import: "default" });
const sources = import.meta.glob<string>("../src/**/*.ts", { eager: true, query: "?raw", import: "default" });

function fixture(name: string): State {
  const f = raw[`./fixtures/${name}.json`];
  if (!f) throw new Error(`no fixture ${name}`);
  const copy = JSON.parse(JSON.stringify(f)) as Raw;
  return { waiting: checkWaiting(copy.waiting, ""), runs: checkRuns(copy.runs, ""), factory: checkFactory(copy.factory, "") };
}

const NOW = Date.parse("2026-11-24T14:20:00Z");
const XSS = "<img src=x onerror=alert(1)>";
const SCRIPT = "<script>fetch('api/runs/x/1/stop',{method:'POST'})</script>";

function run(state: State, issue: number): Run {
  const r = state.runs.runs.find((x) => x.issue.number === issue);
  if (!r) throw new Error(`no run #${issue}`);
  return r;
}

function cards(name: string): WaitingCard[] {
  const s = fixture(name);
  return waitingView(s.waiting, s.factory).cards;
}

function cardOf(name: string, kind: WaitingCard["kind"]): WaitingCard {
  const c = cards(name).find((x) => x.kind === kind);
  if (!c) throw new Error(`no ${kind} card in ${name}`);
  return c;
}

/** Mounts a node, so queries and computed state behave as on the page. */
function mount<T extends Node>(node: T): T {
  document.body.replaceChildren(node);
  return node;
}

const text = (node: Element | null) => node?.textContent ?? null;
const hrefs = (node: Element) => [...node.querySelectorAll("a")].map((a) => a.getAttribute("href"));

/** Nothing parsed out of data: no element the components never make. */
function expectNoInjectedMarkup(root: Element) {
  expect(root.querySelector("script, img, iframe, object, embed, style")).toBeNull();
  for (const node of root.querySelectorAll("*")) {
    for (const attr of node.getAttributeNames()) expect(attr.startsWith("on"), attr).toBe(false);
  }
}

// ---- Data stays text -------------------------------------------------------

describe("run data renders as text", () => {
  it(`renders a run titled ${XSS} as that literal text`, () => {
    const s = fixture("working");
    const r = { ...run(s, 42), issue: { ...run(s, 42).issue, title: XSS } };
    const wrap = mount(issueTokenWithHover(runHover(r, NOW), { open: true }));
    expect(text(wrap.querySelector(".oc-hover__title"))).toBe(`secure-agent-workflow #42 ${XSS}`);
    expectNoInjectedMarkup(wrap);
  });

  it("shows the position, Your move line and the feed's verb on ranked cards", () => {
    const nodes = cards("waiting-ranked").map((c) => mount(alarmCard(c, { now: NOW })));
    expect(nodes.map((n) => text(n.querySelector("[data-part=position]")))).toEqual(["1", "2", "3", "4", "5"]);
    expect(text(nodes[1]!.querySelector("[data-part=your-move]"))).toBe("Your move: Review the PR and merge it.");
    expect(text(nodes[3]!.querySelector("[data-part=your-move]"))).toBe("Your move: Answer the question on the issue. Then the run resumes.");
    expect(nodes[1]!.querySelector(".oc-alarm__actions a")?.textContent).toBe("Review and merge in GitHub");
    expect(nodes[4]!.querySelector(".oc-alarm__actions a")?.textContent).toBe("Reply on the issue");
  });

  it("keeps the failed card's main button on the failed check", () => {
    const failed = cards("waiting-ranked").map((c) => mount(alarmCard(c, { now: NOW }))).find((n) => n.textContent?.includes("Open the failed check"))!;
    const links = [...failed.querySelectorAll(".oc-alarm__actions a")] as HTMLAnchorElement[];
    expect(links[0]!.textContent).toBe("Open the failed check");
    expect(links[0]!.href).toMatch(/check|runs|actions/i);
    expect(links[1]?.textContent).toMatch(/^PR/);
  });

  it("falls back to the PR on a failed card with an action and no failed check", () => {
    const failed = cards("waiting-ranked").find((c) => c.kind === "failed");
    if (!failed || failed.kind !== "failed") throw new Error("no failed card");
    failed.item.failedCheck = null;
    const node = mount(alarmCard(failed, { now: NOW }));
    const links = [...node.querySelectorAll(".oc-alarm__actions a")] as HTMLAnchorElement[];
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe(failed.item.pr?.url);
  });

  it("renders a card as today without action and priority", () => {
    const node = mount(alarmCard(cardOf("working", "approval"), { now: NOW }));
    expect(node.querySelector("[data-part=position]")).toBeNull();
    expect(node.querySelector("[data-part=your-move]")).toBeNull();
    expect(node.querySelector(".oc-alarm__actions a")?.textContent).toBe("Approve in GitHub");
  });

  it("renders a <script> title and question as text in an alarm card", () => {
    const c = cardOf("working", "blocked");
    if (c.kind !== "blocked") throw new Error();
    c.item.question = SCRIPT;
    c.item.issue.title = XSS;
    const node = mount(alarmCard(c, { now: NOW }));
    expect(text(node.querySelector(".oc-alarm__title"))).toContain(SCRIPT);
    expect(text(node.querySelector(".oc-alarm__meta"))).toContain(XSS);
    expectNoInjectedMarkup(node);
  });

  it("renders markup in failed, approval and paused cards as text", () => {
    const failed = cardOf("working", "failed");
    const approval = cardOf("working", "approval");
    const paused = cardOf("paused-operator", "paused");
    if (failed.kind !== "failed" || approval.kind !== "approval" || paused.kind !== "paused") throw new Error();
    failed.item.issue.title = XSS;
    failed.item.failedCheck = { name: SCRIPT, url: "https://github.com/o/r/pull/1/checks" };
    approval.item.pr!.tierLine = `2, because ${XSS}`;
    approval.item.pr!.tierFiles = [SCRIPT];
    paused.note = XSS;
    for (const c of [failed, approval, paused]) {
      const node = mount(alarmCard(c, { now: NOW }));
      expect(node.textContent).toMatch(/<img|<script/);
      expectNoInjectedMarkup(node);
    }
  });

  it("renders markup in log steps as text", () => {
    const node = mount(logView([{ at: "2026-11-24T14:20:00Z", summary: XSS, children: [SCRIPT] }]));
    expect(node.textContent).toContain(XSS);
    expect(node.textContent).toContain(SCRIPT);
    expectNoInjectedMarkup(node);
  });

  it("never parses markup in src: no innerHTML, outerHTML, insertAdjacentHTML or document.write", () => {
    expect(Object.keys(sources)).toEqual(expect.arrayContaining(["../src/components.ts", "../src/dom.ts"]));
    for (const [path, src] of Object.entries(sources)) {
      expect(src.match(/\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment|DOMParser)\b/g), path).toBeNull();
      // A style attribute is blocked by the CSP; styles go through the CSSOM.
      expect(src.match(/setAttribute\(\s*["']style["']|style:\s*["']/g), path).toBeNull();
    }
  });
});

// ---- Links -----------------------------------------------------------------

describe("links", () => {
  it("allows only https://github.com/", () => {
    expect(githubHref("https://github.com/o/r/pull/1")).toBe("https://github.com/o/r/pull/1");
    for (const bad of [
      "javascript:alert(1)",
      "http://github.com/o/r",
      "https://github.com.evil.example/o",
      "https://evil.example/https://github.com/",
      "https://user@github.com/o",
      "//github.com/o",
      "api/runs/x/log",
      " https://github.com/o",
      null,
    ]) {
      expect(githubHref(bad), String(bad)).toBeNull();
    }
  });

  it("allows a log on GitHub or relative to the page, never a scheme or a leading slash", () => {
    expect(logHref("api/runs/secure-agent-workflow-42-1402/log")).toBe("api/runs/secure-agent-workflow-42-1402/log");
    expect(logHref("https://github.com/o/r/actions/runs/1")).toBe("https://github.com/o/r/actions/runs/1");
    for (const bad of ["javascript:alert(1)", "/api/runs/x/log", "//evil.example/log", "data:text/html,x", "a//b", "https://evil.example/log"]) {
      expect(logHref(bad), bad).toBeNull();
    }
  });

  it("leaves an unsafe link out rather than render it", () => {
    expect(linkOut("PR", "javascript:alert(1)")).toBeNull();
    expect(textLink("Log", "https://evil.example/log", { log: true })).toBeNull();
    const c = cardOf("working", "failed");
    if (c.kind !== "failed") throw new Error();
    c.item.failedCheck = { name: "lint", url: "javascript:alert(1)" };
    const node = mount(alarmCard(c, { now: NOW }));
    expect(hrefs(node)).toEqual([
      "https://github.com/danjamk/agent-testbed/issues/46",
      "https://github.com/danjamk/agent-testbed/pull/54",
    ]);
    const token = mount(issueToken({ number: 1, url: "javascript:alert(1)" }, "running", "o/r"));
    expect(token.tagName).toBe("SPAN");
  });

  it("opens link-outs in a new tab with no opener or referrer", () => {
    const a = linkOut("Approve in GitHub", "https://github.com/o/r/pull/1")!;
    expect(a.className).toBe("oc-key oc-key--out");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(linkOut("/health", "https://github.com/o/r/issues/1", { chip: true })!.className).toBe(
      "oc-key oc-key--out oc-key--chip",
    );
  });
});

// ---- Key -------------------------------------------------------------------

describe("Key", () => {
  it("renders secondary, primary and disabled keys as buttons", () => {
    expect(key("Acknowledge").outerHTML).toBe('<button class="oc-key" type="button">Acknowledge</button>');
    expect(key("Dispatch wave", { primary: true }).className).toBe("oc-key oc-key--primary");
    expect(key("Dispatch wave", { disabled: true }).disabled).toBe(true);
  });

  it("renders a text link-out with ↗", () => {
    expect(textLink("PR", "https://github.com/o/r/pull/1")!.textContent).toBe("PR ↗");
  });

  it("marks a text link with an underline and weight, not colour alone (#151)", () => {
    const a = textLink("PR", "https://github.com/o/r/pull/1")!;
    expect(a.style.getPropertyValue("text-decoration")).toContain("underline");
    expect(a.style.getPropertyValue("font-weight")).toBe("500");
    expect(a.style.getPropertyValue("color")).toBe("var(--text-1)");
  });
});

// ---- StatusGlyph -----------------------------------------------------------

describe("StatusGlyph", () => {
  const cases: Array<[RunState, string, string]> = [
    ["running", "oc-status--running", "circle"],
    ["queued", "oc-status--queued", "circle"],
    ["waiting", "oc-status--waiting", "circle"],
    ["blocked", "oc-status--blocked", "path"],
    ["in review", "oc-status--approval", "path"],
    ["failed", "oc-status--failed", "rect"],
    ["merged", "oc-status--merged", "circle"],
    ["stopped", "oc-status--stopped", "rect"],
  ];
  for (const [state, cls, shape] of cases) {
    it(`renders ${state} with its glyph and word`, () => {
      const node = mount(statusGlyph(state));
      expect(node.className).toBe(`oc-status ${cls}`);
      expect(node.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
      expect(node.querySelector(`svg ${shape}`)).not.toBeNull();
      expect(text(node.querySelector(":scope > span"))).toBe(state);
    });
  }

  it("draws shapes that differ by state, not only by color", () => {
    const shapes = (state: RunState) => statusGlyph(state).querySelector("svg")!.innerHTML;
    const distinct = new Set(["running", "waiting", "blocked", "in review", "failed", "merged", "stopped"].map((s) => shapes(s as RunState)));
    expect(distinct.size).toBe(7);
    expect(shapes("queued")).toBe(shapes("waiting"));
  });

  it("takes another word, such as running? on a lost feed", () => {
    expect(statusGlyph("running", "running?").textContent).toBe("running?");
  });
});

// ---- IssueToken ------------------------------------------------------------

describe("IssueToken", () => {
  const treatments: Array<[RunState, string]> = [
    ["queued", "oc-token"],
    ["waiting", "oc-token"],
    ["running", "oc-token oc-token--running"],
    ["blocked", "oc-token oc-token--blocked"],
    ["in review", "oc-token oc-token--approval"],
    ["failed", "oc-token oc-token--failed"],
    ["merged", "oc-token oc-token--merged"],
    ["stopped", "oc-token oc-token--stopped"],
  ];
  it("labels the same number from two repos with distinct repo tokens and links", () => {
    const a = issueToken({ number: 9, url: "https://github.com/o/reference-build/issues/9" }, "running", "o/reference-build");
    const b = issueToken({ number: 9, url: "https://github.com/o/agent-testbed/issues/9" }, "running", "o/agent-testbed");
    expect(a.textContent).toBe("reference-build #9");
    expect(b.textContent).toBe("agent-testbed #9");
    expect(a.querySelector(".oc-repo")?.textContent).toBe("reference-build");
    expect(a.getAttribute("href")).toBe("https://github.com/o/reference-build/issues/9");
    expect(b.getAttribute("href")).toBe("https://github.com/o/agent-testbed/issues/9");
  });

  for (const [state, cls] of treatments) {
    it(`treats a ${state} token as ${cls}`, () => {
      const node = issueToken({ number: 42, url: "https://github.com/o/r/issues/42" }, state, "o/r");
      expect(node.className).toBe(cls);
      expect(node.textContent).toBe("r #42");
      expect(node.getAttribute("href")).toBe("https://github.com/o/r/issues/42");
    });
  }

  it("shows the reference hover card for running #42", () => {
    const s = fixture("working");
    const wrap = mount(issueTokenWithHover(runHover(run(s, 42), NOW), { open: true }));
    expect(wrap.className).toBe("oc-tokenwrap");
    const card = wrap.querySelector(".oc-hover")!;
    expect(card.className).toBe("oc-hover oc-hover--open");
    expect(card.getAttribute("role")).toBe("tooltip");
    expect(wrap.querySelector(".oc-token")!.getAttribute("aria-describedby")).toBe(card.id);
    const rows = [...card.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    expect(rows).toEqual([
      ["state", "running · 18m"],
      ["repo", "secure-agent-workflow"],
      ["wave", "Workflow loop, wave 1"],
      ["area", "area:orchestrator (holds lock)"],
      ["profile", "run:standard-medium"],
      ["tier", "2 expected"],
      ["budget", "61% used"],
      ["blocks", "#43, #44"],
    ]);
    expect(text(card.querySelector(".oc-hover__foot"))).toBe("issue ↗ · PR ↗ · log ↗");
    expect(hrefs(card)).toEqual([
      "https://github.com/danjamk/secure-agent-workflow/issues/42",
      run(s, 42).prUrl,
      "api/runs/secure-agent-workflow-42-1402/log",
    ]);
  });

  it("hides the hover card until hover or focus unless open", () => {
    const s = fixture("working");
    const card = issueHoverCard(runHover(run(s, 42), NOW));
    expect(card.className).toBe("oc-hover");
  });

  it("shows a merged run's elapsed time to when it ended", () => {
    const s = fixture("working");
    const merged = s.runs.runs.find((r) => r.state === "merged")!;
    const card = issueHoverCard(runHover(merged, NOW + 10 * 60 * 60_000));
    const minutes = (Date.parse(merged.endedAt!) - Date.parse(merged.startedAt)) / 60_000;
    expect(card.querySelector("dd")!.textContent).toBe(`merged · ${minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`}`);
  });

  it("badges a queued issue with its primary wait reason and lists the rest in the card", () => {
    const s = fixture("working");
    const q44 = s.factory.queue.find((q) => q.issue.number === 44)!;
    const node = mount(issueTokenWithHover(queuedHover(q44)));
    expect(node.querySelector(".oc-token")!.className).toBe("oc-token");
    const badge = node.querySelector(".oc-reason")!;
    expect(badge.textContent).toBe("blocker #43");
    const dd = [...node.querySelectorAll("dt")].find((dt) => dt.textContent === "waits on")!.nextElementSibling!;
    expect(dd.textContent).toBe("#43 not merged · area:orchestrator held by #42");
  });

  it("puts factory-wide reasons first, so a spend pause shows spend", () => {
    const s = fixture("paused-spend");
    const q44 = s.factory.queue.find((q) => q.issue.number === 44)!;
    expect(primaryReason(q44.reasons)?.kind).toBe("spend");
    const lock = issueTokenWithHover(queuedHover({ ...q44, reasons: [q44.reasons[1]!] }));
    expect(lock.querySelector(".oc-reason")!.className).toBe("oc-reason oc-reason--lock");
    expect(lock.querySelector(".oc-reason")!.textContent).toBe("lock area:orchestrator");
    expect(primaryReason([])).toBeNull();
  });
});

// ---- AlarmCard -------------------------------------------------------------

describe("AlarmCard", () => {
  it("renders a blocked card with the agent's question and Reply in GitHub", () => {
    const node = mount(alarmCard(cardOf("working", "blocked"), { now: NOW }));
    expect(node.tagName).toBe("ARTICLE");
    expect(node.className).toBe("oc-alarm oc-alarm--blocked");
    expect(text(node.querySelector(".oc-tag"))).toBe("BLOCKED");
    expect(text(node.querySelector(".oc-alarm__kind"))).toBe("needs your answer");
    expect(text(node.querySelector(".oc-alarm__age"))).toBe("4m");
    expect(text(node.querySelector(".oc-alarm__where"))).toBe("reference-build · issue #48, no PR yet");
    expect(text(node.querySelector(".oc-alarm__title"))).toBe(
      "reference-build · issue #48, no PR yetThe smoke test needs a health endpoint path. Use /health or /api/health?",
    );
    expect(text(node.querySelector(".oc-alarm__meta"))).toBe("#48 Preview deploy smoke test · area:deploy");
    expect(node.querySelector(".oc-alarm__meta a")!.getAttribute("href")).toBe("https://github.com/danjamk/reference-build/issues/48");
    const actions = [...node.querySelectorAll(".oc-alarm__actions a")];
    expect(actions.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Reply in GitHub", "https://github.com/danjamk/reference-build/issues/48#issuecomment-1001"],
    ]);
    expect(text(node.querySelector(".oc-alarm__hint"))).toBe("Reply on the issue to answer");
    expect(node.querySelector(".oc-key--chip")).toBeNull();
  });

  it("replies on the issue when there's no handoff comment link", () => {
    const c = cardOf("working", "blocked");
    if (c.kind !== "blocked") throw new Error();
    c.item.replyUrl = null;
    const issue = "https://github.com/danjamk/reference-build/issues/48";
    expect(hrefs(alarmCard(c, { now: NOW }))).toEqual([issue, issue]);
    c.item.question = null;
    expect(text(alarmCard(c, { now: NOW }).querySelector(".oc-alarm__title"))).toBe(
      "reference-build · issue #48, no PR yetPreview deploy smoke test",
    );
  });

  it("renders an approval card with its tier, reason, checks and files, and only links out", () => {
    const node = mount(alarmCard(cardOf("working", "approval"), { now: NOW }));
    expect(node.className).toBe("oc-alarm oc-alarm--approval");
    const tagEl = node.querySelector(".oc-tag")!;
    expect(tagEl.className).toBe("oc-tag oc-tag--tier");
    expect(tagEl.textContent).toBe("TIER 2");
    expect(text(node.querySelector(".oc-alarm__kind"))).toBe("approval in GitHub");
    expect(text(node.querySelector(".oc-alarm__age"))).toBe("12m");
    expect(text(node.querySelector(".oc-alarm__where"))).toBe("secure-agent-workflow · PR #55");
    expect(text(node.querySelector(".oc-alarm__title"))).toBe("secure-agent-workflow · PR #55#47 Add zod for request validation");
    expect(node.querySelector(".oc-alarm__title a")!.getAttribute("href")).toBe("https://github.com/danjamk/secure-agent-workflow/issues/47");
    expect(text(node.querySelector(".oc-alarm__meta"))).toBe("Adds a dependency");
    const links = [...node.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href"), a.className]);
    expect(links.slice(1)).toEqual([
      ["Approve in GitHub", "https://github.com/danjamk/secure-agent-workflow/pull/55", "oc-key oc-key--out"],
      ["Files ↗", "https://github.com/danjamk/secure-agent-workflow/pull/55/files", ""],
    ]);
    expect(node.querySelector("button")).toBeNull();
  });

  it("renders one plain reason line: no backticks, no duplicate paths, no leading colon", () => {
    const a = cardOf("working", "approval");
    if (a.kind !== "approval") throw new Error();
    a.item.pr!.tierLine = "2, because it touches always-review paths: `package.json`, `pnpm-lock.yaml`";
    const node = alarmCard(a, { now: NOW });
    expect(text(node.querySelector(".oc-alarm__meta"))).toBe("Touches always-review paths");
    expect(node.textContent).not.toMatch(/`|package\.json/);
    const b = cardOf("working", "blocked");
    if (b.kind !== "blocked") throw new Error();
    b.item.question = ": **Use** `/health`?";
    expect(text(alarmCard(b, { now: NOW }).querySelector(".oc-alarm__title"))).toBe("reference-build · issue #48, no PR yetUse /health?");
    const f = alarmCard(cardOf("working", "failed"), { now: NOW });
    expect(f.textContent).not.toMatch(/`|^:/);
  });

  it("drops Files at compact density, as on the pager", () => {
    const node = alarmCard(cardOf("working", "approval"), { now: NOW, density: "compact" });
    expect(node.className).toBe("oc-alarm oc-alarm--approval oc-alarm--compact");
    expect([...node.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["#47", "Approve in GitHub"]);
  });

  it("renders a failed card with the check, profile, runs and cost", () => {
    const node = mount(alarmCard(cardOf("working", "failed"), { now: NOW }));
    expect(node.className).toBe("oc-alarm oc-alarm--alert");
    const tagEl = node.querySelector<HTMLElement>(".oc-tag")!;
    expect(tagEl.textContent).toBe("FAILED");
    expect(tagEl.style.getPropertyValue("background")).toContain("var(--failed)");
    expect(text(node.querySelector(".oc-alarm__kind"))).toBe("gate failed after escalation");
    expect(text(node.querySelector(".oc-alarm__age"))).toBe("31m");
    expect(text(node.querySelector(".oc-alarm__where"))).toBe("agent-testbed · PR #54");
    expect(text(node.querySelector(".oc-alarm__title"))).toBe("agent-testbed · PR #54#46 Theme toggle on settings");
    expect(text(node.querySelector(".oc-alarm__meta"))).toBe("lint failed · frontier-medium · 2 runs · $9.06");
    expect([...node.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]).slice(1)).toEqual([
      ["Check run", "https://github.com/danjamk/agent-testbed/pull/54/checks"],
      ["PR", "https://github.com/danjamk/agent-testbed/pull/54"],
    ]);
  });

  it("says gate failed for a single run", () => {
    const c = cardOf("working", "failed");
    if (c.kind !== "failed") throw new Error();
    c.item.runs = 1;
    const node = alarmCard(c, { now: NOW });
    expect(text(node.querySelector(".oc-alarm__kind"))).toBe("gate failed");
    expect(text(node.querySelector(".oc-alarm__meta"))).toContain("1 run ·");
  });

  it("renders the queue paused for spend, with the queue in GitHub", () => {
    const c: WaitingCard = { kind: "queue-paused", since: null, queued: 4, resetsAt: "2026-11-25T00:00:00Z" };
    const node = mount(alarmCard(c, { now: NOW }));
    expect(node.className).toBe("oc-alarm oc-alarm--blocked");
    expect(text(node.querySelector(".oc-tag"))).toBe("QUEUE");
    expect(text(node.querySelector(".oc-alarm__kind"))).toBe("paused for spend");
    expect(node.querySelector(".oc-alarm__age")).toBeNull();
    expect(text(node.querySelector(".oc-alarm__title"))).toBe("4 issues queued behind the daily limit");
    expect(text(node.querySelector(".oc-alarm__meta"))).toBe("raise the daily limit or wait for the reset at 6:00 PM CST");
    expect([...node.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Queue in GitHub", QUEUE_URL],
    ]);
    const one = alarmCard({ ...c, queued: 1 }, { now: NOW, queueUrl: "https://github.com/o/r/issues" });
    expect(text(one.querySelector(".oc-alarm__title"))).toBe("1 issue queued behind the daily limit");
    expect(hrefs(one)).toEqual(["https://github.com/o/r/issues"]);
  });

  it("renders the factory's spend pause and operator pause", () => {
    const spend = mount(alarmCard(cardOf("paused-spend", "paused"), { now: Date.parse("2026-11-24T19:52:00Z") }));
    expect(text(spend.querySelector(".oc-alarm__kind"))).toBe("paused for spend");
    expect(text(spend.querySelector(".oc-alarm__age"))).toBe("15m");
    expect(text(spend.querySelector(".oc-alarm__title"))).toBe("2 issues queued behind the daily limit");
    expect(text(spend.querySelector(".oc-alarm__meta"))).toBe("until 6:00 PM CST");

    const op = mount(alarmCard(cardOf("paused-operator", "paused"), { now: NOW }));
    expect(text(op.querySelector(".oc-alarm__kind"))).toBe("paused by @danjamk");
    expect(text(op.querySelector(".oc-alarm__title"))).toBe("3 issues queued while paused");
    expect(text(op.querySelector(".oc-alarm__meta"))).toBe("Rotating the agent token · until resumed");
  });

  it("renders every working card at row density in the design's order", () => {
    const nodes = cards("working").map((c) => alarmCard(c, { now: NOW, density: "row" }));
    expect(nodes.map((n) => n.className)).toEqual([
      "oc-alarm oc-alarm--blocked oc-alarm--row",
      "oc-alarm oc-alarm--approval oc-alarm--row",
      "oc-alarm oc-alarm--alert oc-alarm--row",
    ]);
  });

  it("never offers approve or merge in the console", () => {
    const all = ["working", "paused-spend", "paused-operator", "healthy", "stopping", "stopped"].flatMap(cards);
    for (const c of all) {
      const node = alarmCard(c, { now: NOW });
      expect(node.querySelector("button, form, input")).toBeNull();
      for (const a of node.querySelectorAll("a")) expect(a.getAttribute("href")).toMatch(/^https:\/\/github\.com\//);
    }
  });

  it("reads the tier line", () => {
    expect(parseTierLine("2, because it adds a dependency")).toEqual({ tier: 2, reason: "adds a dependency" });
    expect(parseTierLine("**Tier:** 3, because it changes gate/**")).toEqual({ tier: 3, reason: "changes gate/**" });
    expect(parseTierLine(null)).toEqual({ tier: null, reason: null });
    expect(parseTierLine("needs a look")).toEqual({ tier: null, reason: "needs a look" });
  });

  it("prints ages in minutes, hours and days", () => {
    expect(age("2026-11-24T14:16:00Z", NOW)).toBe("4m");
    expect(age("2026-11-24T09:00:00Z", NOW)).toBe("5h");
    expect(age("2026-11-22T09:00:00Z", NOW)).toBe("2d");
    expect(age("2026-11-24T14:30:00Z", NOW)).toBe("0m");
  });
});

// ---- FeedStatus ------------------------------------------------------------

describe("FeedStatus", () => {
  const generated = "2026-11-24T14:20:00Z";
  it("shows live with the last update's time", () => {
    const feed = feedState({ now: NOW + 5000, startedAt: NOW - 60_000, lastSuccessAt: NOW + 4000, generatedAt: [generated] });
    const node = mount(feedStatus(feed));
    expect(node.className).toBe("oc-feed");
    expect(node.getAttribute("role")).toBe("status");
    expect(node.querySelector(".oc-feed__dot")).not.toBeNull();
    expect(node.textContent).toBe("live · 8:20 AM CST");
    expect(feedStatus(feed, { clock: false }).textContent).toBe("live");
  });

  it("shows FEED LOST with the time since the last update", () => {
    const feed = feedState({ now: NOW + 44_000, startedAt: NOW - 60_000, lastSuccessAt: NOW + 10_000, generatedAt: [generated] });
    const node = mount(feedStatus(feed));
    expect(node.className).toBe("oc-feed oc-feed--lost");
    expect(node.textContent).toBe("FEED LOST 00:44");
    expect(text(node.querySelector("b"))).toBe("00:44");
  });

  it("shows FEED LOST with no time when nothing ever arrived, and connecting before that", () => {
    const lost = feedStatus(feedState({ now: NOW + 31_000, startedAt: NOW, lastSuccessAt: null, generatedAt: [] }));
    expect(lost.textContent).toBe("FEED LOST --:--");
    const connecting = feedStatus(feedState({ now: NOW + 1000, startedAt: NOW, lastSuccessAt: null, generatedAt: [] }));
    expect(connecting.className).toBe("oc-feed");
    expect(connecting.textContent).toBe("connecting");
  });

  it("is focusable in every state, so a redraw keeps focus on it", () => {
    const live = feedStatus(feedState({ now: NOW + 1000, startedAt: NOW - 60_000, lastSuccessAt: NOW, generatedAt: [generated] }));
    const lost = feedStatus(feedState({ now: NOW + 31_000, startedAt: NOW, lastSuccessAt: null, generatedAt: [] }));
    const connecting = feedStatus(feedState({ now: NOW + 1000, startedAt: NOW, lastSuccessAt: null, generatedAt: [] }));
    for (const chip of [live, lost, connecting]) expect(chip.getAttribute("tabindex")).toBe("0");
  });
});

// ---- LogStep ---------------------------------------------------------------

describe("LogStep", () => {
  it("renders time, result and summary", () => {
    const ok = logStep({ at: "2026-11-24T09:41:03Z", summary: "installation token revoked", result: "ok" });
    expect(ok.className).toBe("oc-log__step");
    expect(text(ok.querySelector(".oc-log__time"))).toBe("3:41:03 AM CST");
    expect(text(ok.querySelector(".oc-log__ok"))).toBe("✓");
    expect(ok.textContent).toBe("3:41:03 AM CST✓installation token revoked");
    const bad = logStep({ at: "2026-11-24T09:41:03Z", summary: "Ran tests: 2 failed", result: "bad" });
    expect(text(bad.querySelector(".oc-log__bad"))).toBe("✕");
  });

  it("shows redacted values as oc-redacted and never anything else", () => {
    const node = logStep({ at: "2026-11-24T09:41:03Z", summary: "token=[redacted] then [redacted]" });
    const red = [...node.querySelectorAll(".oc-redacted")];
    expect(red.map((r) => r.textContent)).toEqual(["[redacted]", "[redacted]"]);
    expect(node.textContent).toBe("3:41:03 AM CSTtoken=[redacted] then [redacted]");
  });

  it("collapses a step's children behind a ▸/▾ disclosure", () => {
    const node = mount(logStep({ at: "2026-11-24T09:41:03Z", summary: "Ran tests: 42 passed", result: "ok", children: ["a.test.ts", "b.test.ts"] }));
    const toggle = node.querySelector("button")!;
    const body = node.querySelector<HTMLElement>("[hidden]")!;
    expect(toggle.textContent).toBe("▸");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(body.textContent).toBe("a.test.tsb.test.ts");
    toggle.click();
    expect(toggle.textContent).toBe("▾");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(body.hidden).toBe(false);
    const open = logStep({ at: "2026-11-24T09:41:03Z", summary: "x", children: ["y"] }, { open: true });
    expect(open.querySelector("[hidden]")).toBeNull();
  });

  it("logs a stop under way from the stopping fixture", () => {
    const r = run(fixture("stopping"), 42);
    expect(stopSequence(r)).toEqual([
      { at: "2026-11-24T14:21:00Z", summary: "agent:stop added by @danjamk" },
      { at: "2026-11-24T14:21:02Z", summary: "installation token revoked", result: "ok" },
      { at: "2026-11-24T14:21:02Z", summary: "tearing down sandbox", result: "pending" },
    ]);
    const node = mount(logView(stopSequence(r, { feedLost: true })));
    expect(node.className).toBe("oc-well oc-log");
    expect(node.lastElementChild!.textContent).toBe("8:21:02 AM CST…tearing down sandbox · confirms when the feed returns");
  });

  it("logs a finished stop from the stopped fixture", () => {
    const r = run(fixture("stopped"), 42);
    const steps = stopSequence(r);
    expect(steps.map((s) => [s.summary, s.result ?? null])).toEqual([
      ["agent:stop added by @danjamk", null],
      ["installation token revoked", "ok"],
      ["sandbox torn down", "ok"],
    ]);
    expect(stopSequence(run(fixture("working"), 42))).toEqual([]);
  });
});

// ---- BulletBar -------------------------------------------------------------

describe("BulletBar", () => {
  it("renders label, bands, fill, target, limit and value", () => {
    const node = mount(bulletBar("#52", "$4.06", { value: 0.78, safe: 0.8, caution: 1, target: 0.5, limit: true, zone: "failed" }));
    expect(node.className).toBe("oc-bullet");
    const bar = node.querySelector<HTMLElement>(".oc-bullet__bar")!;
    expect(bar.style.getPropertyValue("--safe")).toBe("80%");
    expect(bar.style.getPropertyValue("--caution")).toBe("100%");
    const fill = node.querySelector<HTMLElement>(".oc-bullet__fill")!;
    expect(fill.style.getPropertyValue("--v")).toBe("78%");
    expect(fill.style.getPropertyValue("--z")).toBe("var(--failed)");
    expect(node.querySelector<HTMLElement>(".oc-bullet__target")!.style.getPropertyValue("--t")).toBe("50%");
    expect(node.querySelector(".oc-bullet__limit")).not.toBeNull();
    expect(text(node.querySelector(".oc-bullet__val"))).toBe("$4.06");
    expect(node.firstElementChild!.textContent).toBe("#52");
  });

  it("clamps the fill and leaves out what isn't given", () => {
    const bar = bulletTrack({ value: 1.37 });
    expect(bar.querySelector<HTMLElement>(".oc-bullet__fill")!.style.getPropertyValue("--v")).toBe("100%");
    expect(bar.querySelector<HTMLElement>(".oc-bullet__fill")!.style.getPropertyValue("--z")).toBe("");
    expect(bar.querySelector(".oc-bullet__target, .oc-bullet__limit")).toBeNull();
    expect(bulletTrack({ value: -1 }).querySelector<HTMLElement>(".oc-bullet__fill")!.style.getPropertyValue("--v")).toBe("0%");
  });
});

// ---- Stop ------------------------------------------------------------------

describe("Stop", () => {
  const dash = (b: HTMLButtonElement) => b.querySelector("circle.fill")!.getAttribute("stroke-dasharray");

  it("renders idle: Hold to stop, an empty ring, enabled", () => {
    const b = mount(stopControl(42, { kind: "idle" }));
    expect(b.className).toBe("oc-stop");
    expect(b.getAttribute("type")).toBe("button");
    expect(b.textContent).toBe("Hold to stop");
    expect(b.getAttribute("aria-label")).toBe("Hold to stop run 42");
    expect(b.disabled).toBe(false);
    expect(b.getAttribute("aria-busy")).toBeNull();
    expect(b.getAttribute("data-state")).toBe("idle");
    expect(dash(b)).toBe("0 44");
    expect(b.querySelector("svg.oc-stop__ring")!.getAttribute("aria-hidden")).toBe("true");
    expect(b.querySelector("svg rect.glyph")).not.toBeNull();
  });

  it("renders holding with the ring and label at the percentage", () => {
    const b = mount(stopControl(42, { kind: "holding", progress: 0.62 }, { large: true }));
    expect(b.className).toBe("oc-stop oc-stop--lg");
    expect(b.textContent).toBe("Keep holding · 62%");
    expect(b.getAttribute("aria-label")).toBe("Keep holding to stop run 42, 62%");
    expect(b.getAttribute("data-state")).toBe("holding");
    expect(b.disabled).toBe(false);
    expect(dash(b)).toBe("27.3 44");
    expect(stopControl(42, { kind: "holding", progress: 2 }).textContent).toBe("Keep holding · 100%");
  });

  it("renders stopping: full ring, breathing, disabled and busy", () => {
    const b = mount(stopControl(42, { kind: "stopping" }));
    expect(b.className).toBe("oc-stop oc-stop--stopping");
    expect(b.textContent).toBe("Stopping…");
    expect(b.getAttribute("aria-label")).toBe("Stopping run 42");
    expect(b.getAttribute("aria-busy")).toBe("true");
    expect(b.disabled).toBe(true);
    expect(dash(b)).toBe("44 44");
  });

  it("renders stopped: flat, disabled, not busy", () => {
    const b = mount(stopControl(42, { kind: "stopped" }));
    expect(b.className).toBe("oc-stop oc-stop--stopped");
    expect(b.textContent).toBe("Stopped");
    expect(b.getAttribute("aria-label")).toBe("Run 42 stopped");
    expect(b.getAttribute("aria-busy")).toBeNull();
    expect(b.disabled).toBe(true);
  });

  it("announces stopping and stopped", () => {
    expect(stopAnnouncement(42, { kind: "idle" })).toBeNull();
    expect(stopAnnouncement(42, { kind: "holding", progress: 0.5 })).toBeNull();
    expect(stopAnnouncement(42, { kind: "stopping" })).toBe("Stopping run 42");
    expect(stopAnnouncement(42, { kind: "stopped" })).toBe("Run 42 stopped");
  });
});

describe("plainReason", () => {
  it("keeps questions whole, colons included", () => {
    expect(plainReason("Which port should I use: 8080 or 9090?")).toBe("Which port should I use: 8080 or 9090?");
    expect(plainReason("Note: the deploy failed. Retry or roll back?")).toBe("Note: the deploy failed. Retry or roll back?");
  });
  it("keeps globs, identifiers and dotted paths", () => {
    expect(plainReason("changes gate/**")).toBe("Changes gate/**");
    expect(plainReason("touches .github/workflows/*")).toBe("Touches .github/workflows/*");
    expect(plainReason("renames `user_id` in ~/.config")).toBe("Renames user_id in ~/.config");
    expect(plainReason("Should I change gate/** or deploy/**?")).toBe("Should I change gate/** or deploy/**?");
    expect(plainReason(".github/x is changed")).toBe(".github/x is changed");
  });
  it("strips Markdown pairs and leading punctuation", () => {
    expect(plainReason(": **Bold** [link](http://x)")).toBe("Bold link");
  });
  it("keeps code spans, leading # and dashes, and balanced parentheses", () => {
    expect(plainReason("Should I exclude `**/dist/**`?")).toBe("Should I exclude **/dist/**?");
    expect(plainReason("Edit `__init__` or main?")).toBe("Edit __init__ or main?");
    expect(plainReason("#48 or #49?")).toBe("#48 or #49?");
    expect(plainReason("--force or not?")).toBe("--force or not?");
    expect(plainReason("`a/b.ts` changed")).toBe("a/b.ts changed");
    expect(plainReason("Touches paths (a, b: c)", true)).toBe("Touches paths");
  });
  it("cuts a reason's file list at the colon", () => {
    expect(plainReason("Touches always-review paths: `a/b`, `c/d`", true)).toBe("Touches always-review paths");
  });
});
