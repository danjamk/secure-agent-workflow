// @vitest-environment happy-dom
// The version line and install time (#168). The suite runs in America/Chicago.
import { describe, expect, it } from "vitest";
import { installedText, loadVersion, versionFooter, versionLine } from "../src/version";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const files = (served: Record<string, unknown>) => async (url: string) =>
  url === "health" && typeof served[url] === "string"
    ? new Response(served[url] as string)
    : url in served
      ? json(served[url])
      : new Response("not found", { status: 404 });

describe("the version line", () => {
  it("renders the install time in local time with a zone label", () => {
    expect(installedText("2026-12-02T14:21:48Z")).toBe("Dec 2, 8:21 AM CST");
  });

  it("reads version.json next to the page", async () => {
    const info = await loadVersion(
      files({ "version.json": { version: "0.1.32-482c91d", installedAt: "2026-12-02T14:21:48Z" }, health: "0.1.99+abc1234" }),
    );
    expect(info).toEqual({ version: "0.1.32-482c91d", installedAt: "2026-12-02T14:21:48Z" });
    expect(versionLine(info!)).toBe("console 0.1.32-482c91d · installed Dec 2, 8:21 AM CST");
  });

  it("falls back to the build's own version, without an install time, when version.json is missing", async () => {
    const info = await loadVersion(files({ health: "0.1.32+abc1234" }));
    expect(info).toEqual({ version: "0.1.32-abc1234", installedAt: null });
    expect(versionLine(info!)).toBe("console 0.1.32-abc1234");
  });

  it("falls back the same way when version.json is unreadable, and shows nothing with neither", async () => {
    const broken = async (url: string) => (url === "version.json" ? new Response("{", { status: 200 }) : new Response("0.1.1+abc1234"));
    expect((await loadVersion(broken))?.version).toBe("0.1.1-abc1234");
    expect(await loadVersion(files({}))).toBeNull();
    expect(await loadVersion(files({ health: "<!doctype html>" }))).toBeNull();
  });

  it("puts the UTC time on hover and focus", () => {
    const footer = versionFooter({ version: "0.1.32", installedAt: "2026-12-02T14:21:48Z" });
    expect(footer.textContent).toBe("console 0.1.32 · installed Dec 2, 8:21 AM CST");
    const time = footer.querySelector("span")!;
    expect(time.getAttribute("title")).toBe("2026-12-02 14:21 UTC");
    expect(time.getAttribute("tabindex")).toBe("0");
  });
});
