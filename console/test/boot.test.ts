// @vitest-environment happy-dom
// The startup guard (#202): public/boot.js, a classic script run before app.js.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const source = Object.values(import.meta.glob<string>("../public/boot.js", { eager: true, query: "?raw", import: "default" }))[0]!;

type Boot = { navigate: (url: string) => void; ready: () => void; show: (m: string) => void };
const boot = () => (window as unknown as { ocBoot: Boot }).ocBoot;
const panel = () => document.querySelector("[data-boot-panel]");

/** A Storage that works whether or not the runtime provides one. */
function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
}
let localStorage: Storage;

function load(): void {
  (0, eval)(source);
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="app"></div>';
  localStorage = fakeStorage();
  vi.stubGlobal("localStorage", localStorage);
  Object.defineProperty(window, "localStorage", { value: localStorage, configurable: true });
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ version: "0.1.33-abc1234" })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("boot.js", () => {
  it("shows the panel with the error's message, the build and the browser", async () => {
    load();
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("boom"), message: "boom" }));
    await vi.advanceTimersByTimeAsync(0);
    const text = panel()!.textContent!;
    expect(text).toContain("The console didn't start");
    expect(text).toContain("boom");
    expect(text).toContain("0.1.33-abc1234");
    expect(text).toContain(navigator.userAgent);
    expect([...panel()!.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Reload", "Reset this device"]);
  });

  it("shows an unhandled rejection's message and says unknown without a version", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 404 }));
    load();
    const event = new Event("unhandledrejection") as Event & { reason: unknown };
    event.reason = new Error("rejected");
    window.dispatchEvent(event);
    await vi.advanceTimersByTimeAsync(0);
    expect(panel()!.textContent).toContain("rejected");
    expect(panel()!.textContent).toContain("unknown");
  });

  it("shows 'timed out' after 6 seconds without a render", () => {
    load();
    vi.advanceTimersByTime(5999);
    expect(panel()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(panel()!.textContent).toContain("timed out");
  });

  it("a render before the timer cancels it and shows no panel", () => {
    load();
    boot().ready();
    vi.advanceTimersByTime(10_000);
    expect(panel()).toBeNull();
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("late"), message: "late" }));
    expect(panel()).toBeNull();
  });

  it("Reload goes to the page with ?r=<timestamp>", () => {
    load();
    const go = vi.fn();
    boot().navigate = go;
    boot().show("x");
    panel()!.querySelectorAll("button")[0]!.click();
    expect(go).toHaveBeenCalledOnce();
    expect(new URL(go.mock.calls[0]![0] as string).searchParams.get("r")).toMatch(/^\d+$/);
  });

  it("Reset clears only oc.* keys, then reloads", () => {
    localStorage.setItem("oc.gauge.face", "a");
    localStorage.setItem("oc.scope", "b");
    localStorage.setItem("other", "c");
    localStorage.setItem("xoc.nope", "d");
    load();
    const go = vi.fn();
    boot().navigate = go;
    boot().show("x");
    panel()!.querySelectorAll("button")[1]!.click();
    expect([0, 1, 2, 3].map((i) => localStorage.key(i)).filter((k) => k !== null).sort()).toEqual(["other", "xoc.nope"]);
    expect(go).toHaveBeenCalledOnce();
  });
});
