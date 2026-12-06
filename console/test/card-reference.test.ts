// @vitest-environment happy-dom
// #213: every card leads its reference with the number, which never truncates, and
// nothing on a card is reachable only through a `title` tooltip. happy-dom has no
// layout engine, so the 390px and 720px cases check what decides the layout: the
// number sits in a non-shrinking, non-clipping element, only the repo name has an
// ellipsis, and titles wrap rather than cut.
import { describe, expect, it } from "vitest";
import { checkRuns, checkWaiting, type Run, type WaitingItem } from "../src/api";
import { recentCard, runningCard } from "../src/cards";
import { waitingCard } from "../src/waiting";

const raw = import.meta.glob<{ runs: unknown; waiting: unknown }>("./fixtures/phase2-full.json", { eager: true, import: "default" });
const fx = () => JSON.parse(JSON.stringify(raw["./fixtures/phase2-full.json"]!));
const NOW = Date.parse("2026-11-24T14:20:00Z");
const LONG_REPO = "acme/an-extremely-long-repository-name-for-a-narrow-screen";
const LONG_TITLE = "A very long title that goes on and on well past one line on a phone screen, then keeps going to be sure";

const runs: Run[] = checkRuns(fx().runs, "").runs;
const items: WaitingItem[] = checkWaiting(fx().waiting, "").items;

function cards(): Array<[string, HTMLElement]> {
  const out: Array<[string, HTMLElement]> = [];
  for (const run of runs) {
    const long = { ...run, repo: LONG_REPO, issue: { ...run.issue, title: LONG_TITLE } };
    if (run.state === "running") out.push([`running ${run.id}`, runningCard(long, { now: NOW })]);
    else out.push([`recent ${run.id}`, recentCard(long, { now: NOW })]);
  }
  for (const item of items) out.push([`waiting ${item.actionKind}`, waitingCard({ ...item, repo: LONG_REPO, issue: { ...item.issue, title: LONG_TITLE } }, { now: NOW })]);
  return out;
}

describe.each([390, 720])("at %ipx", (width) => {
  const all = cards().filter(([, c]) => c.querySelector("[data-part=reference]") !== null && c.querySelector("[data-part=number]") !== null);

  it("has cards with a reference to check", () => expect(all.length).toBeGreaterThan(3));

  it.each(all)("%s: the number is in full and never shrinks", (_name, card) => {
    const number = card.querySelector<HTMLElement>("[data-part=number]")!;
    const repo = card.querySelector<HTMLElement>("[data-part=repo]")!;
    expect(number.textContent).toMatch(/#\d+$/);
    expect(number.style.getPropertyValue("flex-shrink")).toBe("0");
    expect(number.style.getPropertyValue("white-space")).toBe("nowrap");
    expect(number.style.getPropertyValue("text-overflow")).toBe("");
    expect(number.style.getPropertyValue("overflow")).toBe("");
    // Only the repo name shortens.
    expect(repo.style.getPropertyValue("text-overflow")).toBe("ellipsis");
    expect(repo.textContent).toContain("an-extremely-long-repository-name");
    // The reference itself must be able to shrink to the row, or a long repo pushes the number out.
    const ref = card.querySelector<HTMLElement>("[data-part=reference]")!;
    expect(ref.style.getPropertyValue("flex-shrink")).toBe("");
    expect(ref.style.getPropertyValue("max-width")).toBe("");
    expect(ref.style.getPropertyValue("min-width")).toBe("0");
    expect(width).toBeGreaterThan(0);
  });

  it.each(all)("%s: the title wraps to two lines", (_name, card) => {
    const title = card.querySelector<HTMLElement>(".oc-card__l2")!;
    expect(title.style.getPropertyValue("white-space")).toBe("normal");
    expect(title.style.getPropertyValue("overflow-wrap")).toBe("anywhere");
  });

  it.each(cards())("%s: nothing relies on a title tooltip", (_name, card) => {
    expect(card.querySelector("[title]")).toBeNull();
  });
});

describe("the waiting reference", () => {
  const merge = items.find((i) => i.actionKind === "merge" && i.pr !== null)!;

  it("reads repo, PR number and the issue it closes", () => {
    const node = waitingCard(merge, { now: NOW }).querySelector("[data-part=reference]")!;
    expect(node.textContent).toContain(`PR #${merge.pr!.number}`);
    expect(node.querySelector("[data-part=number]")!.textContent).toContain(`#${merge.issue.number}`);
  });

  it("puts the tier and checks on their own line below the title", () => {
    const card = waitingCard(merge, { now: NOW });
    expect(card.querySelector(".oc-card__l2")!.textContent).not.toMatch(/checks|tier \d/);
    expect(card.querySelector(".oc-card__l3 [data-part=facts]")!.textContent).toMatch(/tier \d|checks/);
  });
});

it("clamps the title at two lines, not one", () => {
  const src = Object.values(import.meta.glob<string>("../src/cards.ts", { eager: true, query: "?raw", import: "default" }))[0]!;
  expect(src).toContain('"-webkit-line-clamp": "2"');
  expect(src).toContain('display: "-webkit-box"');
});
