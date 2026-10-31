import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "./db";
import { getSettings, updateSettings } from "./repositories/settings";
import {
  daysSince,
  deleteAllData,
  formatBytes,
  getPersistenceStatus,
  getStorageEstimate,
  isBackupDue,
  markBackupDone,
  requestPersistentStorage,
} from "./storage";
import { makeAnalysis, makeGuidedSession, makeLiveSession, makeThrow, resetDb } from "./testing/fixtures";

beforeEach(resetDb);

function stubStorage(value: unknown) {
  Object.defineProperty(navigator, "storage", { value, configurable: true, writable: true });
}

afterEach(() => {
  stubStorage(undefined);
});

describe("when the browser has no storage API", () => {
  it("falls back gracefully", async () => {
    stubStorage(undefined);
    expect(await getPersistenceStatus()).toBe("unsupported");
    expect(await requestPersistentStorage()).toBe("unsupported");
    expect(await getStorageEstimate()).toBeNull();
  });

  it("treats a throwing API as unsupported/denied", async () => {
    const boom = () => Promise.reject(new Error("nope"));
    stubStorage({ persisted: boom, persist: boom, estimate: boom });
    expect(await getPersistenceStatus()).toBe("unsupported");
    expect(await requestPersistentStorage()).toBe("denied");
    expect(await getStorageEstimate()).toBeNull();
  });
});

describe("when the browser supports the storage API", () => {
  it("reports persistence and usage", async () => {
    stubStorage({
      persisted: vi.fn().mockResolvedValue(false),
      persist: vi.fn().mockResolvedValue(true),
      estimate: vi.fn().mockResolvedValue({ usage: 1_500_000, quota: 2_000_000_000 }),
    });
    expect(await getPersistenceStatus()).toBe("not-persisted");
    expect(await requestPersistentStorage()).toBe("granted");
    expect(await getStorageEstimate()).toEqual({ usageBytes: 1_500_000, quotaBytes: 2_000_000_000 });
  });
});

describe("deleteAllData", () => {
  it("removes all analyses and Live Coach sessions, and resets settings", async () => {
    await db.analyses.bulkPut([makeAnalysis(), makeAnalysis()]);
    await db.liveSessions.bulkPut([makeLiveSession(), makeLiveSession(), makeLiveSession()]);
    await db.guidedSessions.bulkPut([makeGuidedSession()]);
    await db.throws.bulkPut([makeThrow(), makeThrow()]);
    await updateSettings({ units: "kmh", lastBackupAt: "2026-10-01T00:00:00.000Z" });
    const r = await deleteAllData();
    expect(r.analysesDeleted).toBe(2);
    expect(r.liveSessionsDeleted).toBe(3);
    expect(r.guidedSessionsDeleted).toBe(1);
    expect(r.throwsDeleted).toBe(2);
    expect(await db.throws.count()).toBe(0);
    expect(await db.guidedSessions.count()).toBe(0);
    expect(await db.analyses.count()).toBe(0);
    expect(await db.liveSessions.count()).toBe(0);
    const s = await getSettings();
    expect(s.units).toBe("mph");
    expect(s.lastBackupAt).toBeNull();
  });

  it("also clears the browser's private file storage when present", async () => {
    const removeEntry = vi.fn().mockResolvedValue(undefined);
    const root = {
      removeEntry,
      async *keys() {
        yield "video-1.mp4";
        yield "thumbs";
      },
    };
    stubStorage({ getDirectory: vi.fn().mockResolvedValue(root) });
    const r = await deleteAllData();
    expect(r.filesDeleted).toBe(2);
    expect(removeEntry).toHaveBeenCalledWith("thumbs", { recursive: true });
  });
});

describe("backup bookkeeping", () => {
  it("markBackupDone stores the time", async () => {
    await markBackupDone(new Date("2026-10-11T08:00:00.000Z"));
    expect((await getSettings()).lastBackupAt).toBe("2026-10-11T08:00:00.000Z");
  });

  it("isBackupDue", () => {
    const now = new Date("2026-10-20T00:00:00.000Z");
    expect(isBackupDue(null, 0, now)).toBe(false); // nothing to back up
    expect(isBackupDue(null, 1, now)).toBe(true);
    expect(isBackupDue("2026-10-10T00:00:00.000Z", 1, now)).toBe(false); // 10 days
    expect(isBackupDue("2026-10-01T00:00:00.000Z", 1, now)).toBe(true); // 19 days
    expect(isBackupDue("garbage", 1, now)).toBe(true);
  });

  it("daysSince and formatBytes", () => {
    expect(daysSince("2026-10-01T00:00:00.000Z", new Date("2026-10-04T05:00:00.000Z"))).toBe(3);
    expect(daysSince(null, new Date())).toBeNull();
    expect(formatBytes(512)).toBe("512 bytes");
    expect(formatBytes(1_500_000)).toBe("1.5 MB");
    expect(formatBytes(25_000_000)).toBe("25 MB");
  });
});
