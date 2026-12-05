// The Phase 2 view model (plan C-1): derived action, scope chips and filtering,
// and per-repo counts, against fixtures with and without the Phase 2 fields.
import { describe, expect, it } from "vitest";
import { checkFactory, checkRuns, checkWaiting, type Factory, type Runs, type Waiting } from "../src/api";
import { ALL, actionOf, chipFor, commandOf, inScope, isHeld, repoCounts, scopeChips, scoped, totalCounts } from "../src/scope";

type Raw = { waiting: unknown; runs: unknown; factory: unknown };
const raw = import.meta.glob<Raw>("./fixtures/*.json", { eager: true, import: "default" });

function load(name: string): { waiting: Waiting; runs: Runs; factory: Factory } {
  const f = raw[`./fixtures/${name}.json`];
  if (!f) throw new Error(`no fixture ${name}`);
  const c = JSON.parse(JSON.stringify(f)) as Raw;
  return { waiting: checkWaiting(c.waiting, ""), runs: checkRuns(c.runs, ""), factory: checkFactory(c.factory, "") };
}

describe("actionOf", () => {
  it("derives it when the feed sent none: approval → merge, blocked → answer, failed → unstick", () => {
    const { waiting } = load("phase2-absent");
    expect(waiting.items.map((i) => [i.kind, actionOf(i)])).toEqual([
      ["blocked", "answer"],
      ["approval", "merge"],
      ["failed", "unstick"],
      ["blocked", "answer"],
      ["blocked", "answer"],
      ["blocked", "answer"],
    ]);
  });

  it("uses the feed's own when it sent one", () => {
    const { waiting } = load("phase2-full");
    expect(waiting.items.map(actionOf)).toEqual(["answer", "merge", "unstick", "hands_on", "deploy", "plan"]);
    // A feed's label wins over the kind: a blocked item can be hands-on.
    expect(waiting.items[3]?.kind).toBe("blocked");
  });

  it("derives it from the older feeds' fixtures, whose `action` is diligence-kit 216's object", () => {
    for (const name of ["working", "waiting-ranked"]) {
      for (const item of load(name).waiting.items) expect(["merge", "answer", "unstick"]).toContain(actionOf(item));
    }
  });
});

describe("commandOf", () => {
  it("offers the command on hands-on and deploy items only", () => {
    const { waiting } = load("phase2-full");
    expect(waiting.items.map((i) => commandOf(i)?.lines.length ?? null)).toEqual([null, null, null, 2, 1, null]);
    expect(commandOf(waiting.items[4]!)?.account).toBe("butterfly");
  });

  it("offers nothing for a command with no lines, or one on an item that isn't hands-on", () => {
    const [item] = load("phase2-full").waiting.items.filter((i) => i.actionKind === "hands_on");
    expect(commandOf({ ...item!, command: { account: "a", host: "h", lines: [] } })).toBeNull();
    expect(commandOf({ ...item!, actionKind: "merge" })).toBeNull();
    expect(commandOf({ kind: "blocked" })).toBeNull();
  });
});

describe("scope chips", () => {
  it("follow the feed's projects, in its order, after All", () => {
    const { waiting, runs, factory } = load("phase2-full");
    expect(scopeChips(waiting, runs, factory).map((c) => [c.key, c.label])).toEqual([
      [ALL, "All"],
      ["factory", "Factory"],
      ["reference", "Reference build"],
      ["testbed", "Testbed"],
    ]);
  });

  it("fall back to one chip per repo seen, and none for a single repo", () => {
    const { waiting, runs, factory } = load("phase2-absent");
    expect(scopeChips(waiting, runs, factory).map((c) => c.label)).toEqual(["All", "reference-build", "secure-agent-workflow", "agent-testbed"]);
    const healthy = load("healthy");
    const only = chipFor([{ key: "k", label: "K", repos: ["secure-agent-workflow"] }], "k");
    const one = scoped(only, healthy.waiting, healthy.runs, healthy.factory);
    expect(scopeChips(one.waiting, one.runs, one.factory)).toEqual([{ key: ALL, label: "All", repos: null }]);
  });

  it("fall back to All for a key no chip has", () => {
    const { waiting, runs, factory } = load("phase2-full");
    const chips = scopeChips(waiting, runs, factory);
    expect(chipFor(chips, "reference").label).toBe("Reference build");
    expect(chipFor(chips, "gone").key).toBe(ALL);
    expect(chipFor(chips, null).key).toBe(ALL);
  });

  it("match a repo with or without its owner", () => {
    const chip = { key: "k", label: "K", repos: ["danjamk/reference-build"] };
    expect(inScope(chip, "reference-build")).toBe(true);
    expect(inScope(chip, "danjamk/reference-build")).toBe(true);
    expect(inScope(chip, "agent-testbed")).toBe(false);
  });
});

describe("scoped", () => {
  it("returns everything for All", () => {
    const all = load("phase2-full");
    const chip = scopeChips(all.waiting, all.runs, all.factory)[0]!;
    expect(scoped(chip, all.waiting, all.runs, all.factory)).toEqual(all);
  });

  it("keeps only the project's repos from the waiting items, runs and queue", () => {
    const all = load("phase2-full");
    const chip = chipFor(scopeChips(all.waiting, all.runs, all.factory), "reference");
    const out = scoped(chip, all.waiting, all.runs, all.factory);
    expect(out.waiting.items.map((i) => i.issue.number)).toEqual([48, 55]);
    expect(new Set(out.runs.runs.map((r) => r.repo))).toEqual(new Set(["reference-build"]));
    expect(out.factory.queue.map((q) => q.issue.number)).toEqual([51, 54]);
    expect(out.factory.queued).toBe(2);
    expect(out.factory.queuedBehindSpend).toBe(out.factory.queue.filter((q) => q.reasons.some((r) => r.kind === "spend")).length);
    // What isn't a repo's stays the factory's.
    expect(out.factory.spend).toEqual(all.factory.spend);
    expect(out.factory.last24h).toEqual(all.factory.last24h);
  });

  it("works the same on a feed with no projects", () => {
    const all = load("phase2-absent");
    const chip = chipFor(scopeChips(all.waiting, all.runs, all.factory), "agent-testbed");
    const out = scoped(chip, all.waiting, all.runs, all.factory);
    expect(out.waiting.items.map((i) => i.issue.number)).toEqual([46, 57]);
    expect(out.runs.runs).toEqual([]);
    expect(out.factory.queue.map((q) => q.issue.number)).toEqual([52, 53]);
  });
});

describe("repo counts", () => {
  it("count waiting, running and queued, with queued split into ready and held", () => {
    const { waiting, runs, factory } = load("phase2-full");
    const rows = repoCounts(waiting, runs, factory);
    expect(Object.fromEntries(rows.map(({ repo, ...n }) => [repo, n]))).toEqual({
      "reference-build": { waiting: 2, running: 1, queued: 2, ready: 1, held: 1 },
      "secure-agent-workflow": { waiting: 2, running: 1, queued: 2, ready: 0, held: 2 },
      "agent-testbed": { waiting: 2, running: 0, queued: 2, ready: 0, held: 2 },
    });
    for (const r of rows) expect(r.ready + r.held).toBe(r.queued);
  });

  it("count the same without any Phase 2 field", () => {
    expect(repoCounts(...(Object.values(load("phase2-absent")) as [Waiting, Runs, Factory]))).toEqual(
      repoCounts(...(Object.values(load("phase2-full")) as [Waiting, Runs, Factory])),
    );
  });

  it("count only runs that are running", () => {
    const { waiting, runs, factory } = load("working");
    const running = runs.runs.filter((r) => r.state === "running").length;
    expect(totalCounts(repoCounts(waiting, runs, factory)).running).toBe(running);
    expect(runs.runs.length).toBeGreaterThan(running);
  });

  it("are empty for an idle feed, and sum to the queue's length", () => {
    const idle = load("idle-empty-queue");
    expect(repoCounts(idle.waiting, idle.runs, idle.factory)).toEqual([]);
    const all = load("combined-running");
    expect(totalCounts(repoCounts(all.waiting, all.runs, all.factory)).queued).toBe(all.factory.queue.length);
  });

  it("call an entry held for anything but a full set of slots", () => {
    const entry = (...kinds: string[]) => ({ reasons: kinds.map((kind) => ({ kind, detail: "" })) }) as Factory["queue"][number];
    expect(isHeld(entry())).toBe(false);
    expect(isHeld(entry("slot"))).toBe(false);
    for (const kind of ["blocker", "area_lock", "spend", "paused", "other"]) expect(isHeld(entry("slot", kind))).toBe(true);
  });

  it("scope as the queue does: counts of a scoped feed are the chip's rows", () => {
    const all = load("phase2-full");
    const chip = chipFor(scopeChips(all.waiting, all.runs, all.factory), "factory");
    const s = scoped(chip, all.waiting, all.runs, all.factory);
    expect(repoCounts(s.waiting, s.runs, s.factory)).toEqual(repoCounts(all.waiting, all.runs, all.factory).filter((r) => r.repo === "secure-agent-workflow"));
  });
});
