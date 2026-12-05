import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, "utf8");

describe("installable web app (#41)", () => {
  const manifest = JSON.parse(read("public/manifest.webmanifest")) as Record<string, unknown> & { icons: { src: string }[] };

  it("has what a phone needs to offer 'Add to Home Screen'", () => {
    expect(manifest.name).toBe("Disc Golf Companion");
    expect(manifest.display).toBe("standalone");
    expect(String(manifest.start_url)).toMatch(/^\.\/?$/);
    expect(manifest.icons.length).toBeGreaterThan(0);
  });

  it("uses relative paths so it works under a sub-path too", () => {
    for (const i of manifest.icons) expect(i.src.startsWith("/")).toBe(false);
  });

  it("the page links the manifest", () => {
    expect(read("index.html")).toContain('rel="manifest" href="%BASE_URL%manifest.webmanifest"');
  });

  it("the icon file exists", () => {
    expect(read(`public/${manifest.icons[0]!.src}`)).toContain("<svg");
  });
});
