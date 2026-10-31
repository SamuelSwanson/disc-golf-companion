import { describe, expect, it } from "vitest";
import { makeThrow } from "../../../data/testing/fixtures";
import {
  filterThrows,
  formatDegrees,
  formatDistance,
  formatRpm,
  formatSpeed,
  importBatches,
  lastSessionStart,
  sortThrows,
  summarizeThrows,
} from "./summary";

const at = (iso: string) => ({ thrownAt: iso });

describe("filterThrows", () => {
  const now = new Date("2026-10-30T12:00:00Z");
  const old = makeThrow({ ...at("2026-08-01T10:00:00Z"), style: "forehand" });
  const s1a = makeThrow(at("2026-10-28T10:00:00Z"));
  const s1b = makeThrow({ ...at("2026-10-28T10:40:00Z"), style: "forehand" });
  const s2a = makeThrow(at("2026-10-29T18:00:00Z"));
  const s2b = makeThrow(at("2026-10-29T18:50:00Z"));
  const all = [old, s1a, s1b, s2a, s2b];

  it("last session = throws without a gap of more than an hour, back from the newest", () => {
    expect(lastSessionStart(all)).toBe(Date.parse(s2a.thrownAt));
    expect(lastSessionStart([])).toBeNull();
    expect(filterThrows(all, "all", "session", now).map((t) => t.id)).toEqual([s2a.id, s2b.id]);
  });

  it("filters by style, and the last session is found among that style's throws", () => {
    expect(filterThrows(all, "forehand", "all", now).map((t) => t.id)).toEqual([old.id, s1b.id]);
    expect(filterThrows(all, "forehand", "session", now).map((t) => t.id)).toEqual([s1b.id]);
  });

  it("last 30 days", () => {
    expect(filterThrows(all, "all", "30d", now)).toHaveLength(4);
    expect(filterThrows([], "all", "session", now)).toEqual([]);
  });
});

describe("summarizeThrows", () => {
  it("averages only the throws that have each number", () => {
    const a = makeThrow({ metrics: { speedMps: 20, spinRpm: 800, noseDeg: -1 } });
    const b = makeThrow({ metrics: { speedMps: 24, hyzerDeg: 10 } });
    const s = summarizeThrows([a, b]);
    expect(s.count).toBe(2);
    expect(s.avg.speedMps).toBe(22);
    expect(s.bestSpeedMps).toBe(24);
    expect(s.avg.spinRpm).toBe(800);
    expect(s.avg.noseDeg).toBe(-1);
    expect(s.avg.hyzerDeg).toBe(10);
    expect(s.avg.launchDeg).toBeNull();
    expect(summarizeThrows([]).bestSpeedMps).toBeNull();
  });
});

describe("sortThrows", () => {
  it("sorts both ways; throws missing the number go last", () => {
    const slow = makeThrow({ metrics: { speedMps: 18 } });
    const none = makeThrow({ metrics: { spinRpm: 700 } });
    const fast = makeThrow({ metrics: { speedMps: 25 } });
    expect(sortThrows([slow, none, fast], "speedMps", "desc").map((t) => t.id)).toEqual([fast.id, slow.id, none.id]);
    expect(sortThrows([slow, none, fast], "speedMps", "asc").map((t) => t.id)).toEqual([slow.id, fast.id, none.id]);
    expect(sortThrows([fast, slow], "thrownAt", "asc").map((t) => t.id)).toEqual([slow.id, fast.id]);
  });
});

describe("importBatches", () => {
  it("groups throws by import, newest import first", () => {
    const info = (batchId: string, importedAt: string) => ({ batchId, fileName: `${batchId}.csv`, importedAt, line: 2, format: "techdisc" as const });
    const list = importBatches([
      makeThrow({ importInfo: info("a", "2026-10-01T00:00:00Z") }),
      makeThrow({ importInfo: info("b", "2026-10-05T00:00:00Z") }),
      makeThrow({ importInfo: info("a", "2026-10-01T00:00:00Z") }),
      makeThrow({ importInfo: null }),
    ]);
    expect(list.map((b) => [b.batchId, b.count])).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
  });
});

describe("formatting in the units chosen in Settings", () => {
  it("speed, distance, angles and spin", () => {
    expect(formatSpeed(20.1168, "mph")).toBe("45.0 mph");
    expect(formatSpeed(20, "kmh")).toBe("72.0 km/h");
    expect(formatSpeed(undefined, "mph")).toBe("–");
    expect(formatDistance(60.96, "mph")).toBe("200 ft");
    expect(formatDistance(60.96, "kmh")).toBe("61 m");
    expect(formatDegrees(-1)).toBe("-1.0°");
    expect(formatRpm(800)).toMatch(/^800 rpm$/);
  });
});
