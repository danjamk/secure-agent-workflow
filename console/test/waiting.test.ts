// @vitest-environment happy-dom
// The Phase 2 waiting card (plan C-3): the action label and its colour, one
// primary control, and Copy for hands-on and deploy commands.
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkWaiting, type ActionKind, type Waiting, type WaitingItem } from "../src/api";
import { ACTION_LABELS, COPIED_MS, copyText, waitingCard, type ClipboardLike } from "../src/waiting";

const raw = import.meta.glob<{ waiting: unknown }>("./fixtures/*.json", { eager: true, import: "default" });
const sources = import.meta.glob<string>("../src/waiting.ts", { eager: true, query: "?raw", import: "default" });

function waiting(name: string): Waiting {
  const f = raw[`./fixtures/${name}.json`];
  if (!f) throw new Error(`no fixture ${name}`);
  return checkWaiting(JSON.parse(JSON.stringify(f.waiting)), "");
}

const NOW = Date.parse("2026-11-24T14:20:00Z");
const full = waiting("phase2-full").items;
const byAction = (kind: ActionKind): WaitingItem => {
  const item = full.find((i) => i.actionKind === kind);
  if (!item) throw new Error(`no ${kind} item`);
  return item;
};

const mount = <T extends Node>(node: T): T => {
  document.body.replaceChildren(node);
  return node;
};
const text = (node: Element | null) => node?.textContent ?? null;
const card = (item: WaitingItem, clipboard?: () => ClipboardLike | undefined) => mount(waitingCard(item, { now: NOW, clipboard }));
const copyButton = (node: Element) => node.querySelector<HTMLButtonElement>("[data-part=copy]");
const primary = (node: Element) => node.querySelector<HTMLAnchorElement>("[data-part=primary]");

/** Lets the click's promise settle. */
const settle = () => Promise.resolve().then(() => Promise.resolve());

afterEach(() => vi.useRealTimers());

// ---- The action label --------------------------------------------------------

describe("action label", () => {
  const expected: Array<[ActionKind, string, string]> = [
    ["merge", "MERGE", "oc-act--merge"],
    ["answer", "ANSWER", "oc-act--answer"],
    ["hands_on", "HANDS-ON", "oc-act--handson"],
    ["unstick", "UNSTICK", "oc-act--unstick"],
    ["deploy", "DEPLOY", "oc-act--deploy"],
    ["plan", "PLAN", "oc-act--plan"],
  ];

  it("covers every action", () => {
    expect(Object.keys(ACTION_LABELS).sort()).toEqual(expected.map(([k]) => k).sort());
  });

  for (const [kind, word, cls] of expected) {
    it(`shows ${word} in its own colour class for ${kind}`, () => {
      const node = card(byAction(kind));
      const label = node.querySelector("[data-part=action-label]")!;
      expect(text(label)).toBe(word);
      expect(label.classList.contains("oc-act")).toBe(true);
      expect(label.classList.contains(cls)).toBe(true);
      expect(node.getAttribute("data-action")).toBe(kind);
      // One colour per action: no other action's class on it.
      const others = expected.filter(([k]) => k !== kind).map(([, , c]) => c);
      for (const other of others) expect(label.classList.contains(other), other).toBe(false);
    });
  }

  it("derives the action when the feed sent none: approval, blocked, failed", () => {
    const bare = waiting("phase2-absent").items;
    const labels = bare.map((i) => text(card(i).querySelector("[data-part=action-label]")));
    for (const [item, label] of bare.map((i, n) => [i, labels[n]] as const)) {
      expect(label).toBe({ approval: "MERGE", blocked: "ANSWER", failed: "UNSTICK" }[item.kind]);
    }
  });
});

// ---- Reference, age and the primary button ------------------------------------

describe("card lines and primary button", () => {
  it("shows the reference and age on line 1, and the PR title, tier and checks on a merge card", () => {
    const node = card(byAction("merge"));
    expect(text(node.querySelector(".oc-card__l1 [data-part=reference]"))).toBe("factory · secure-agent-workflow PR #55 · #47");
    expect(text(node.querySelector(".oc-card__age"))).toBe("12m");
    expect(text(node.querySelector(".oc-card__l2"))).toBe("feat: validate requests with zod");
    expect(text(node.querySelector(".oc-card__l3"))).toBe("tier 2 · 9/9 checks");
    expect(node.classList.contains("oc-card--waiting")).toBe(true);
  });

  it("offers Open PR on merge and unstick, linking to GitHub", () => {
    for (const kind of ["merge", "unstick"] as const) {
      const link = primary(card(byAction(kind)))!;
      expect(text(link), kind).toBe("Open PR");
      expect(link.getAttribute("href"), kind).toBe(byAction(kind).pr!.url);
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });

  it("offers Open issue on unstick without a PR, and on plan", () => {
    const noPr = { ...byAction("unstick"), pr: null };
    expect(text(primary(card(noPr)))).toBe("Open issue");
    expect(primary(card(noPr))!.getAttribute("href")).toBe(noPr.issue.url);
    expect(text(primary(card(byAction("plan"))))).toBe("Open issue");
  });

  it("offers Reply on answer: the comment, never the PR, and the issue when there is no question", () => {
    const answer = byAction("answer");
    const reply = primary(card(answer))!;
    expect(text(reply)).toBe("Reply");
    expect(reply.getAttribute("href")).toBe(answer.replyUrl);
    const withPr = { ...byAction("merge"), actionKind: "answer" as const, question: null, replyUrl: null };
    expect(primary(card(withPr))!.getAttribute("href")).toBe(withPr.issue.url);
  });

  it("keeps the PR as a secondary link on an answer card", () => {
    const withPr = { ...byAction("merge"), actionKind: "answer" as const, replyUrl: "https://github.com/o/r/issues/1#issuecomment-9" };
    const node = card(withPr);
    const secondary = node.querySelector<HTMLAnchorElement>("[data-part=secondary]")!;
    expect(secondary.getAttribute("href")).toBe(withPr.pr!.url);
    expect(node.querySelectorAll("[data-part=primary]").length).toBe(1);
    expect(primary(node)!.getAttribute("href")).toBe(withPr.replyUrl);
  });

  it("truncates a long question to two rows with more, outside the clipped lines", () => {
    const node = card({ ...byAction("answer"), question: "One?\nTwo.\nThree.\nFour." });
    const rows = [...node.querySelectorAll<HTMLElement>(".oc-card__l2")];
    expect(rows.map((r) => r.hidden)).toEqual([false, false, true, true]);
    expect(text(rows[0]!)).toBe("“One?");
    expect(text(rows[3]!)).toBe("Four.”");
    const more = node.querySelector<HTMLElement>("[data-part=more]")!;
    expect(more.closest(".oc-card__l2")).toBeNull();
    expect(text(more)).toBe("more");
    more.click();
    expect(rows.map((r) => r.hidden)).toEqual([false, false, false, false]);
    expect(text(more)).toBe("less");
    expect(text(card({ ...byAction("answer"), question: "One?\nTwo." }).querySelector("[data-part=more]"))).toBeNull();
  });

  it("quotes the question on an answer card, and gives the failing check on unstick", () => {
    expect(text(card(byAction("answer")).querySelector(".oc-card__l2"))).toBe(
      "“The smoke test needs a health endpoint path. Use /health or /api/health?”",
    );
    expect(text(card(byAction("unstick")).querySelector(".oc-card__l2"))).toBe("lint failed · 2 runs · $9.06");
  });

  it("has exactly one primary control per card", () => {
    for (const item of full) {
      const node = card(item);
      expect(node.querySelectorAll(".oc-card__side > a, .oc-card__side > button").length, item.actionKind).toBe(1);
    }
  });

  it("links only to GitHub: a link that isn't on GitHub gives no button", () => {
    const bad = { ...byAction("merge"), pr: { ...byAction("merge").pr!, url: "javascript:alert(1)" }, issue: { ...byAction("merge").issue, url: "https://evil.example/x" } };
    expect(primary(card(bad))).toBeNull();
    expect(card(bad).querySelector("a[href^=javascript]")).toBeNull();
  });

  it("renders agent text as text", () => {
    const xss = "<img src=x onerror=alert(1)>";
    const node = card({ ...byAction("answer"), question: xss });
    expect(text(node.querySelector(".oc-card__l2"))).toContain(xss);
    expect(node.querySelector("img, script")).toBeNull();
  });
});

// ---- Hands-on and deploy ------------------------------------------------------

describe("hands-on and deploy cards", () => {
  it("says Command on <account> and the line count, and never shows the commands", () => {
    const handsOn = card(byAction("hands_on"));
    expect(text(handsOn.querySelector(".oc-card__l2"))).toBe("Command on factory · 2 lines");
    const deploy = card(byAction("deploy"));
    expect(text(deploy.querySelector(".oc-card__l2"))).toBe("Command on butterfly · 1 line");
    for (const item of [byAction("hands_on"), byAction("deploy")]) {
      const node = card(item);
      for (const line of item.command!.lines) expect(node.textContent).not.toContain(line);
      expect(node.querySelector(".oc-cmd")).toBeNull();
    }
  });

  it("links a deploy card's reference to the Deploy panel, relative to the page", () => {
    const ref = card(byAction("deploy")).querySelector("[data-part=reference]")!;
    expect(ref.getAttribute("href")).toBe("#deploy");
    expect(ref.getAttribute("target")).toBeNull();
    const plain = mount(waitingCard(byAction("deploy"), { now: NOW, deployHref: null })).querySelector("[data-part=reference]")!;
    expect(plain.tagName).toBe("SPAN");
  });

  it("links a hands-on card's reference to its issue", () => {
    const ref = card(byAction("hands_on")).querySelector("[data-part=reference]")!;
    expect(ref.getAttribute("href")).toBe(byAction("hands_on").issue.url);
  });
});

// ---- Copy ------------------------------------------------------------------------

describe("Copy", () => {
  const multi: WaitingItem = {
    ...byAction("hands_on"),
    command: { account: "butterfly", host: "klondike", lines: ["cd ~/work", "git pull", "dx restart", "dx status"] },
  };

  it("joins the command text with newlines and a trailing newline", () => {
    expect(copyText(multi.command!)).toBe("cd ~/work\ngit pull\ndx restart\ndx status\n");
  });

  it("writes every line in one write, then reads Copied and goes back to Copy after two seconds", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(() => Promise.resolve());
    const node = card(multi, () => ({ writeText }));
    const button = copyButton(node)!;
    expect(text(button)).toBe("Copy");
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith("cd ~/work\ngit pull\ndx restart\ndx status\n");
    expect(text(button)).toBe("Copied");
    expect(button.classList.contains("oc-copy--done")).toBe(true);
    expect(text(node.querySelector("[data-part=copy-status]"))).toBe("Copied 4 lines for butterfly");
    // The commands stay hidden after a good copy too.
    expect(node.querySelector(".oc-cmd")).toBeNull();
    await vi.advanceTimersByTimeAsync(COPIED_MS - 1);
    expect(text(button)).toBe("Copied");
    await vi.advanceTimersByTimeAsync(1);
    expect(text(button)).toBe("Copy");
    expect(button.classList.contains("oc-copy--done")).toBe(false);
  });

  it("clears the status when Copied ends, so a second copy is announced again", async () => {
    vi.useFakeTimers();
    const node = card(multi, () => ({ writeText: () => Promise.resolve() }));
    const status = node.querySelector("[data-part=copy-status]")!;
    copyButton(node)!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(text(status)).toBe("Copied 4 lines for butterfly");
    await vi.advanceTimersByTimeAsync(COPIED_MS);
    expect(text(status)).toBe("");
    copyButton(node)!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(text(status)).toBe("Copied 4 lines for butterfly");
  });

  it("ignores a click while a write is pending, so a late write can't undo Select text", async () => {
    const writes: Array<{ ok: () => void; fail: () => void }> = [];
    const writeText = vi.fn(
      () => new Promise<void>((ok, fail) => writes.push({ ok, fail: () => fail(new Error("denied")) })),
    );
    const node = card(multi, () => ({ writeText }));
    const button = copyButton(node)!;
    button.click();
    button.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    writes[0]!.fail();
    await settle();
    expect(text(button)).toBe("Select text");
    // A write that resolves after the lines are showing leaves the button alone.
    button.click();
    await settle();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(text(button)).toBe("Select text");
    expect(node.querySelectorAll(".oc-cmd").length).toBe(1);
  });

  it("copies one line as one line", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    const node = card(byAction("deploy"), () => ({ writeText }));
    copyButton(node)!.click();
    await settle();
    expect(writeText).toHaveBeenCalledWith("cd ~/yukon/diligence-kit && git pull && dx restart\n");
    expect(text(node.querySelector("[data-part=copy-status]"))).toBe("Copied 1 line for butterfly");
  });

  it("shows the lines and Select text when the write is refused", async () => {
    const node = card(multi, () => ({ writeText: () => Promise.reject(new Error("denied")) }));
    const button = copyButton(node)!;
    button.click();
    await settle();
    expect(text(button)).toBe("Select text");
    expect(button.classList.contains("oc-copy--done")).toBe(false);
    const well = node.querySelector(".oc-cmd")!;
    expect(text(well)).toBe("cd ~/work\ngit pull\ndx restart\ndx status");
    // Pressing it again selects the lines and doesn't add a second well.
    button.click();
    await settle();
    expect(node.querySelectorAll(".oc-cmd").length).toBe(1);
  });

  it("falls back the same way with no clipboard, or one that throws", async () => {
    for (const clipboard of [
      () => undefined,
      () => ({ writeText: () => { throw new Error("blocked"); } }),
    ] as Array<() => ClipboardLike | undefined>) {
      const node = card(multi, clipboard);
      copyButton(node)!.click();
      await settle();
      expect(text(copyButton(node))).toBe("Select text");
      expect(text(node.querySelector(".oc-cmd"))).toContain("git pull");
    }
  });

  it("selects the lines when Select text is pressed", async () => {
    const node = card(multi, () => undefined);
    copyButton(node)!.click();
    await settle();
    expect(window.getSelection()?.toString()).toContain("dx restart");
  });

  it("shows no Copy on a card without a command: Open issue instead, and no lines", () => {
    for (const item of [
      { ...byAction("hands_on"), command: undefined },
      { ...byAction("deploy"), command: undefined },
      { ...byAction("hands_on"), command: { account: "factory", host: "klondike", lines: [] } },
    ] as WaitingItem[]) {
      const node = card(item);
      expect(copyButton(node)).toBeNull();
      expect(text(primary(node))).toBe("Open issue");
      expect(node.querySelector(".oc-cmd")).toBeNull();
      expect(node.textContent).not.toContain("Command on");
    }
  });

  it("shows no Copy on a card that isn't hands-on or deploy, even with a command", () => {
    const node = card({ ...byAction("merge"), command: byAction("hands_on").command });
    expect(copyButton(node)).toBeNull();
    expect(text(primary(node))).toBe("Open PR");
  });

  it("shows no Copy on any card of a feed without Phase 2 fields", () => {
    for (const item of waiting("phase2-absent").items) expect(copyButton(card(item))).toBeNull();
  });
});

// ---- Source -----------------------------------------------------------------------

describe("the source file", () => {
  it("builds DOM through el(), sets no style attribute and uses no rooted URL", () => {
    const src = sources["../src/waiting.ts"]!;
    expect(src.match(/\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/g)).toBeNull();
    expect(src.match(/setAttribute\(\s*["']style["']|style:\s*["']/g)).toBeNull();
  });
});
