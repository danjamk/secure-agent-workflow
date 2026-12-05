/**
 * The Phase 2 view model (plan C-1, `docs/plans/console-phase-2.md`): pure
 * functions from the route responses to what the cockpit shows. Nothing here
 * touches the DOM, the network or the clock.
 *
 * Every Phase 2 field is optional on the wire. A feed without one still gives a
 * sensible answer here: `actionOf` derives the action, and `scopeChips` falls
 * back to one chip per repo.
 */
import type { ActionKind, Factory, Run, Runs, WaitingItem, Waiting } from "./api.js";

// ---- Action ---------------------------------------------------------------

const DERIVED: Record<WaitingItem["kind"], ActionKind> = { approval: "merge", blocked: "answer", failed: "unstick" };

/**
 * What the operator does about a waiting item: the feed's `action` when it sent
 * one this console knows, else derived from the kind: approval → merge,
 * blocked → answer, failed → unstick.
 */
export function actionOf(item: Pick<WaitingItem, "kind" | "actionKind">): ActionKind {
  return item.actionKind ?? DERIVED[item.kind];
}

/**
 * The command to copy, or null. Only a hands-on or deploy item has one, and only
 * with at least one line: an empty command offers nothing to copy.
 */
export function commandOf(item: Pick<WaitingItem, "kind" | "actionKind" | "command">): NonNullable<WaitingItem["command"]> | null {
  const action = actionOf(item);
  if (action !== "hands_on" && action !== "deploy") return null;
  return item.command && item.command.lines.length > 0 ? item.command : null;
}

// ---- Scope -----------------------------------------------------------------

/** One scope chip. `repos` is null for "All". */
export type ScopeChip = { key: string; label: string; repos: string[] | null };

/** The key of the chip that shows everything. */
export const ALL = "all";

/** A repo with any owner prefix dropped: feeds differ on `owner/name` against `name`. */
const bare = (repo: string): string => repo.slice(repo.lastIndexOf("/") + 1);

/** Every repo the feed mentions, in the order it first does. */
function reposSeen(waiting: Waiting, runs: Runs, factory: Factory): string[] {
  const seen: string[] = [];
  for (const x of [...waiting.items, ...runs.runs, ...factory.queue]) if (!seen.some((r) => bare(r) === bare(x.repo))) seen.push(x.repo);
  return seen;
}

/**
 * The chips, "All" first. A feed with `projects` sets them and their order.
 * Without, each repo the feed mentions gets one, when there's more than one;
 * a feed about a single repo has nothing to scope.
 */
export function scopeChips(waiting: Waiting, runs: Runs, factory: Factory): ScopeChip[] {
  const all: ScopeChip = { key: ALL, label: "All", repos: null };
  const projects = factory.projects;
  if (projects !== undefined && projects.length > 0) {
    return [all, ...projects.filter((p) => p.key !== ALL).map((p) => ({ key: p.key, label: p.label, repos: p.repos }))];
  }
  const repos = reposSeen(waiting, runs, factory);
  return repos.length > 1 ? [all, ...repos.map((repo) => ({ key: repo, label: bare(repo), repos: [repo] }))] : [all];
}

/**
 * The chip for `key`. A key no chip has (a project the feed dropped, or one
 * saved from another feed) is "All", so the page never filters to nothing.
 */
export function chipFor(chips: ScopeChip[], key: string | null): ScopeChip {
  return chips.find((c) => c.key === key) ?? chips[0]!;
}

/** Whether `repo` is in the scope. */
export function inScope(chip: ScopeChip, repo: string): boolean {
  return chip.repos === null || chip.repos.some((r) => bare(r) === bare(repo));
}

/**
 * The three routes' lists, cut to the scope. `queued` and `queuedBehindSpend` follow the queue
 * list; spend, slots, pause and the rest stay the factory's, because they aren't a repo's.
 */
export function scoped(chip: ScopeChip, waiting: Waiting, runs: Runs, factory: Factory): { waiting: Waiting; runs: Runs; factory: Factory } {
  if (chip.repos === null) return { waiting, runs, factory };
  const keep = (x: { repo: string }) => inScope(chip, x.repo);
  const queue = factory.queue.filter(keep);
  return {
    waiting: { ...waiting, items: waiting.items.filter(keep) },
    runs: { ...runs, runs: runs.runs.filter(keep) },
    factory: {
      ...factory,
      queue,
      queued: queue.length,
      queuedBehindSpend: queue.filter((q) => q.reasons.some((r) => r.kind === "spend")).length,
      milestones: factory.milestones.filter(keep),
    },
  };
}

// ---- Counts ----------------------------------------------------------------

/**
 * Where one repo stands. `queued` is `ready + held`.
 * - `ready`: would start as soon as a slot is free (no reason, or only the slot).
 * - `held`: something else is in the way: a blocker, an area lock, the spend limit, a pause.
 */
export type RepoCounts = { repo: string; waiting: number; running: number; queued: number; ready: number; held: number };

const isRunning = (run: Run): boolean => run.state === "running";

/** Whether a queue entry is held back by anything but a full set of slots. */
export function isHeld(entry: Factory["queue"][number]): boolean {
  return entry.reasons.some((r) => r.kind !== "slot");
}

/**
 * Counts per repo, in the order each repo first appears (waiting, then runs,
 * then the queue). A repo with nothing waiting, running or queued isn't listed.
 * Counts cover what the feed lists: a repo's `waiting` is its items, `running`
 * its runs in state `running`.
 */
export function repoCounts(waiting: Waiting, runs: Runs, factory: Factory): RepoCounts[] {
  const rows = new Map<string, RepoCounts>();
  const row = (repo: string): RepoCounts => {
    let r = rows.get(bare(repo));
    if (!r) rows.set(bare(repo), (r = { repo, waiting: 0, running: 0, queued: 0, ready: 0, held: 0 }));
    return r;
  };
  for (const item of waiting.items) row(item.repo).waiting++;
  for (const run of runs.runs) if (isRunning(run)) row(run.repo).running++;
  for (const entry of factory.queue) {
    const r = row(entry.repo);
    r.queued++;
    if (isHeld(entry)) r.held++;
    else r.ready++;
  }
  return [...rows.values()];
}

/** The counts summed over every repo. */
export function totalCounts(rows: RepoCounts[]): Omit<RepoCounts, "repo"> {
  return rows.reduce(
    (t, r) => ({ waiting: t.waiting + r.waiting, running: t.running + r.running, queued: t.queued + r.queued, ready: t.ready + r.ready, held: t.held + r.held }),
    { waiting: 0, running: 0, queued: 0, ready: 0, held: 0 },
  );
}
