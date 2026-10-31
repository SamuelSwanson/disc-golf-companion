import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTheme, getThemePref, setThemePref, THEME_STORAGE_KEY } from "./theme";

afterEach(() => {
  vi.restoreAllMocks();
  setThemePref("system");
  document.head.querySelector('meta[name="theme-color"]')?.remove();
});

describe("theme", () => {
  it("saves the choice and sets data-theme; System removes both", () => {
    setThemePref("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(getThemePref()).toBe("dark");
    setThemePref("system");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("updates the browser bar colour", () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
    applyTheme("dark");
    expect(meta.content).toBe("#0b0d1a");
    applyTheme("light");
    expect(meta.content).toBe("#f5f6fb");
  });

  it("ignores junk in storage and keeps working when storage is blocked", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "purple");
    expect(getThemePref()).toBe("system");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(getThemePref()).toBe("system");
    expect(() => setThemePref("light")).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
