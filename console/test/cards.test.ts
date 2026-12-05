// @vitest-environment happy-dom
// The Phase 2 Running and Recent cards (plan C-4).
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkFactory, checkRuns, type DeployComponent, type Run } from "../src/api";
import { ago, badgeOf, deployLine, elapsed, recentCard, recentCards, runningCard, stageOf } from "../src/cards";
import { feedStops } from "../src/stop";

const raw = import.meta.glob<{ runs: unknown; factory: unknown }>("./fixtures/*.json", { eager: true, import: "default" });
const sources = import.meta.glob<string>("../src/cards.ts", { eager: true, query: "?raw", import: "default" });
const fixture = (name: string) => JSON.parse(JSON.stringify(raw[`./fixtures/${name}.json`]!));
const runs = (name: string): Run[] => checkRuns(fixture(name).runs, "").runs;
const factory = (name: string) => checkFactory(fixture(name).factory, "");

const NOW = Date.parse("2026-11-24T14:20:00Z");
const full = runs("phase2-full");
const running = full.filter((r) => r.state === "running");
const merged = full.find((r) => r.state === "merged")!;
const part = (n: Element, p: string) => n.querySelector(`[data-part=${p}]`);
const text = (n: Element | null) => n?.textContent ?? null;

afterEach(() => vi.useRealTimers());

describe("running card", () => {
  const run = running.find((r) => r.id === "secure-agent-workflow-42-1402")!;
  const card = runningCard(run, { now: NOW, stops: feedStops });

  it("shows reference, stage, title, elapsed, model and a budget bar", () => {
    expect(text(part(card, "reference"))).toBe("factory · secure-agent-workflow #42");
    expect(text(part(card, "stage"))).toBe("running");
    expect(text(card.querySelector(".oc-card__l2"))).toBe("Snapshot the run profile at dispatch");
    expect(text(part(card, "elapsed"))).toBe("18m");
    expect(text(card.querySelector(".oc-budget__n"))).toBe("61% · sonnet-4.5");
    expect(card.querySelector<HTMLElement>(".oc-budget__bar span")!.style.getPropertyValue("--v")).toBe("61%");
    expect(card.querySelector(".oc-budget--high")).toBeNull();
  });

  it("keeps Stop as the press-and-hold control", () => {
    const stop = card.querySelector<HTMLButtonElement>(".oc-stop")!;
    expect(stop.dataset.state).toBe("idle");
    expect(stop.textContent).toBe("Hold to stop");
    expect(runningCard(run, { now: NOW, stops: feedStops, stopAvailable: false }).querySelector(".oc-stop")).toBeNull();
    expect(runningCard(run, { now: NOW }).querySelector(".oc-stop")).toBeNull();
  });

  it("turns the bar red from 80% and marks an escalation", () => {
    const hot = runningCard({ ...run, budgetUsedPct: 84, escalated: true }, { now: NOW });
    expect(hot.querySelector(".oc-budget--high")).not.toBeNull();
    expect(text(hot.querySelector(".oc-budget__n"))).toBe("84% · sonnet-4.5 ▲");
    expect(runningCard({ ...run, budgetUsedPct: 80 }, { now: NOW }).querySelector(".oc-budget--high")).not.toBeNull();
    expect(runningCard({ ...run, budgetUsedPct: 79 }, { now: NOW }).querySelector(".oc-budget--high")).toBeNull();
  });

  it("uses the feed's stage, else the state, and drops the bar without a budget", () => {
    expect(stageOf({ ...run, stage: " checks " })).toBe("checks");
    expect(stageOf({ ...run, stage: "" })).toBe("running");
    const bare = runningCard({ ...run, budgetUsedPct: null }, { now: NOW });
    expect(bare.querySelector(".oc-budget__bar")).toBeNull();
    expect(text(bare.querySelector(".oc-budget__n"))).toBe("sonnet-4.5");
  });

  it("puts the source first on a combined feed and links to GitHub", () => {
    const a = part(card, "reference") as HTMLAnchorElement;
    expect(a.textContent).toContain("factory · ");
    expect(a.href).toContain("github.com");
    expect(a.rel).toContain("noopener");
  });

  it("renders agent-written titles as text", () => {
    const evil = runningCard({ ...run, issue: { ...run.issue, title: "<img src=x onerror=alert(1)>" } }, { now: NOW });
    expect(evil.querySelector("img")).toBeNull();
  });
});

describe("recent card", () => {
  it("shows a badge, how long ago, the title, duration and cost", () => {
    const card = recentCard(merged, { now: NOW });
    expect(text(part(card, "badge"))).toBe("MERGED");
    expect(card.querySelector(".oc-badge--merged")).not.toBeNull();
    expect(text(card.querySelector(".oc-card__age"))).toBe("2 h ago");
    expect(text(part(card, "figures"))).toBe("11m · $4.84");
    expect(card.querySelector("button, .oc-stop")).toBeNull();
  });

  it("maps how a run ended to a badge", () => {
    expect(badgeOf({ ...merged, state: "failed" }).word).toBe("FAILED");
    expect(badgeOf({ ...merged, state: "stopped" }).word).toBe("FAILED");
    expect(badgeOf({ ...merged, state: "in review" }).word).toBe("SENT BACK");
    expect(badgeOf({ ...merged, state: "blocked" }).word).toBe("SENT BACK");
  });

  it("leaves out a cost the feed doesn't have", () => {
    expect(text(part(recentCard({ ...merged, costUsd: null }, { now: NOW }), "figures"))).toBe("11m");
  });
});

describe("deploy records", () => {
  const deploy = factory("phase2-full").deploy!;
  const rolled = deploy.components.find((c) => c.state === "rolled_back")!;

  it("reads deployed <sha> and rolled back", () => {
    const base = { ...rolled, state: "current" } as DeployComponent;
    expect(deployLine(base)).toBe("deployed 1f2e3d4");
    expect(deployLine(rolled)).toBe("rolled back 1f2e3d4");
    expect(deployLine({ ...rolled, ready: "9c41d2e0000", running: "a51f9e3ffff" })).toBe("rolled back 9c41d2e → a51f9e3");
  });

  it("mixes records into Recent, newest first, and counts the rest", () => {
    const { cards, more } = recentCards(full, { now: NOW, deploy });
    // Two merged runs and the rolled-back console deploy; running runs and the unfinished deploys are left out.
    expect(cards).toHaveLength(3);
    expect(more).toBe(0);
    const badges = cards.map((c) => text(part(c, "badge")));
    expect(badges).toEqual(["ROLLED BACK", "MERGED", "MERGED"]);
    const record = cards[0]!;
    expect(text(record.querySelector(".oc-card__l2"))).toBe("rolled back 1f2e3d4");
    expect(text(part(record, "figures"))).toContain("@danjamk");
    expect(recentCards(full, { now: NOW, deploy, limit: 2 })).toMatchObject({ more: 1 });
  });

  it("leaves out runs that haven't started, waiting included", () => {
    const held = { ...full[0]!, id: "held", state: "waiting" } as Run;
    expect(recentCards([held], { now: NOW }).cards).toHaveLength(0);
  });

  it("still renders with no deploy block", () => {
    expect(recentCards(full, { now: NOW }).cards).toHaveLength(2);
  });
});

describe("helpers", () => {
  it("formats ago and elapsed", () => {
    expect(ago(NOW - 30_000, NOW)).toBe("just now");
    expect(ago(NOW - 18 * 60_000, NOW)).toBe("18 min ago");
    expect(ago(NOW - 60 * 60_000, NOW)).toBe("1 h ago");
    expect(ago(NOW - 49 * 3_600_000, NOW)).toBe("2 d ago");
    expect(elapsed(running[0]!, NOW)).toMatch(/m$/);
  });

  it("is feed-agnostic: no absolute URLs or colours in the source", () => {
    const src = Object.values(sources)[0]!;
    expect(src).not.toMatch(/https?:\/\//);
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgb\(/);
  });
});
