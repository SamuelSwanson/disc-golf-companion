import { describe, expect, it } from "vitest";
import { parseCsv } from "../../../core/csv";
import {
  convertRows,
  dedupeKeyFor,
  detectTechDisc,
  distanceFromMetres,
  distanceToMetres,
  groupSkipped,
  guessMapping,
  mappingIsUsable,
  mapStyle,
  parseNumber,
  parseTime,
  planThrowImport,
  speedFromMps,
  speedToMps,
  type ConvertOptions,
} from "./csvImport";

/** Header and first row of the third-party sample (github.com/cin/disc-golf-trends tests/fixtures/throws.csv). */
const TECHDISC_HEADER =
  "id,time,timeSeconds,speedMph,speedKmh,advanceRatio,spinRpm,launchAngle,noseAngle,hyzerAngle,wobbleAngle,distanceFeet,distanceMeters,throwType,primaryThrowType,tags,notes";
const TECHDISC_ROW = '1778166000,"5/7/2026, 11:00:00 AM EDT",1778166000,45.00,72.42,30.00,800.0,8.00,-1.00,6.00,5.00,200.00,60.96,Hyzer,Backhand,,';

let n = 0;
const opts = (format: ConvertOptions["format"] = "techdisc"): ConvertOptions => ({
  format,
  fileName: "throws.csv",
  batchId: "batch-a",
  importedAt: "2026-10-30T12:00:00.000Z",
  makeId: () => `id-${++n}`,
});

describe("detectTechDisc", () => {
  it("recognises the sample header and maps every column", () => {
    const m = detectTechDisc(TECHDISC_HEADER.split(","));
    expect(m).not.toBeNull();
    expect(m!.columns).toMatchObject({ id: 0, time: 2, speed: 3, spin: 6, launch: 7, nose: 8, hyzer: 9, wobble: 10, advanceRatio: 5, distance: 11, shape: 13, style: 14, tags: 15, notes: 16 });
    expect(m!.timeFallback).toBe(1);
    expect(m!.speedUnit).toBe("mph");
    expect(m!.distanceUnit).toBe("ft");
  });

  it("ignores letter case, spaces, column order and extra columns", () => {
    const m = detectTechDisc(["Extra", " Spin RPM ", "speed_kmh", "Nose Angle", "Time", "Distance Meters"]);
    expect(m).not.toBeNull();
    expect(m!.columns).toMatchObject({ spin: 1, speed: 2, nose: 3, time: 4, distance: 5, hyzer: null, id: null });
    expect(m!.timeFallback).toBeNull();
    expect(m!.speedUnit).toBe("kmh");
    expect(m!.distanceUnit).toBe("m");
  });

  it("says no to files that are not TechDisc-shaped", () => {
    expect(detectTechDisc(["date", "speed", "spin"])).toBeNull();
    expect(detectTechDisc(["speedMph", "spinRpm", "noseAngle"])).toBeNull(); // no time column
    expect(detectTechDisc([])).toBeNull();
  });
});

describe("converting the TechDisc sample row", () => {
  const table = parseCsv(`${TECHDISC_HEADER}\r\n${TECHDISC_ROW}\r\n`);
  const mapping = detectTechDisc(table.header)!;

  it("stores canonical units and keeps the raw labels", () => {
    const { throws, skipped } = convertRows(table, mapping, opts());
    expect(skipped).toEqual([]);
    expect(throws).toHaveLength(1);
    const t = throws[0]!;
    expect(t.source).toBe("techdisc");
    expect(t.sourceId).toBe("1778166000");
    expect(t.dedupeKey).toBe("techdisc:1778166000");
    expect(t.thrownAt).toBe("2026-05-07T15:00:00.000Z"); // 11:00 AM EDT
    expect(t.style).toBe("backhand");
    expect(t.styleRaw).toBe("Backhand");
    expect(t.shapeRaw).toBe("Hyzer");
    expect(t.metrics.speedMps).toBeCloseTo(20.1168, 4); // 45 mph
    expect(t.metrics.distanceM).toBeCloseTo(60.96, 2); // 200 ft
    expect(t.metrics).toMatchObject({ spinRpm: 800, launchDeg: 8, noseDeg: -1, hyzerDeg: 6, wobbleDeg: 5, advanceRatio: 30 });
    expect(t.tags).toBe("");
    expect(t.importInfo).toEqual({ batchId: "batch-a", fileName: "throws.csv", importedAt: "2026-10-30T12:00:00.000Z", line: 2, format: "techdisc" });
  });

  it("falls back to the text time when timeSeconds is empty", () => {
    const row = TECHDISC_ROW.replace(",1778166000,45.00", ",,45.00");
    const { throws } = convertRows(parseCsv(`${TECHDISC_HEADER}\n${row}`), mapping, opts());
    expect(throws[0]!.thrownAt).toBe("2026-05-07T15:00:00.000Z");
  });

  it("km/h and metre columns give the same stored values as mph and feet", () => {
    const kmhOnly = parseCsv("time,speedKmh,spinRpm,hyzerAngle,distanceMeters\n1778166000,72.42,800,6,60.96\n");
    const t = convertRows(kmhOnly, detectTechDisc(kmhOnly.header)!, opts()).throws[0]!;
    expect(t.metrics.speedMps).toBeCloseTo(20.1168, 2);
    expect(t.metrics.distanceM).toBeCloseTo(60.96, 2);
  });
});

describe("skipping and dedupe", () => {
  const header = "id,timeSeconds,speedMph,spinRpm,noseAngle";

  it("skips rows without a time or without numbers, and repeats within the file", () => {
    const csv = [header, "1,1778166000,45,800,1", "2,,46,810,1", "3,1778166060,,,", "1,1778166000,45,800,1", "4,1778166120,47,820,0"].join("\n");
    const table = parseCsv(csv);
    const { throws, skipped } = convertRows(table, detectTechDisc(table.header)!, opts());
    expect(throws.map((t) => t.sourceId)).toEqual(["1", "4"]);
    expect(skipped).toEqual([
      { line: 3, reason: "no-time" },
      { line: 4, reason: "no-numbers" },
      { line: 5, reason: "repeated-in-file" },
    ]);
    expect(groupSkipped(skipped).map((g) => [g.reason, g.lines])).toEqual([
      ["no-time", [3]],
      ["no-numbers", [4]],
      ["repeated-in-file", [5]],
    ]);
  });

  it("re-importing the same file finds everything already imported", () => {
    const table = parseCsv([header, "1,1778166000,45,800,1", "2,1778166060,46,810,1"].join("\n"));
    const first = convertRows(table, detectTechDisc(table.header)!, opts());
    const second = convertRows(table, detectTechDisc(table.header)!, opts());
    const plan = planThrowImport(second, new Set(first.throws.map((t) => t.dedupeKey)));
    expect(plan.toAdd).toHaveLength(0);
    expect(plan.alreadyImported).toBe(2);
    // A file with one more throw adds just that one.
    const longer = parseCsv([header, "1,1778166000,45,800,1", "2,1778166060,46,810,1", "3,1778166120,47,820,0"].join("\n"));
    const plan2 = planThrowImport(convertRows(longer, detectTechDisc(longer.header)!, opts()), new Set(first.throws.map((t) => t.dedupeKey)));
    expect(plan2.toAdd.map((t) => t.sourceId)).toEqual(["3"]);
    expect(plan2.alreadyImported).toBe(2);
  });

  it("without an id column, time + speed identify a throw", () => {
    expect(dedupeKeyFor("csv", null, 1778166000000, 20.1168)).toBe("csv:t1778166000000|s20.1");
    expect(dedupeKeyFor("csv", null, 1778166000000, undefined)).toBe("csv:t1778166000000|s-");
    expect(dedupeKeyFor("techdisc", "abc", 0, 1)).toBe("techdisc:abc");
  });
});

describe("generic CSV (column mapping)", () => {
  it("guesses columns from common names, each column used once", () => {
    const m = guessMapping(["Date", "Speed (km/h)", "Spin", "Nose", "Hyzer", "Launch", "Distance (m)", "Style", "Comment"]);
    expect(m.columns).toMatchObject({ time: 0, speed: 1, spin: 2, nose: 3, hyzer: 4, launch: 5, distance: 6, style: 7, notes: 8, id: null, wobble: null });
    expect(m.speedUnit).toBe("kmh");
    expect(m.distanceUnit).toBe("m");
    expect(mappingIsUsable(m)).toBe(true);
    expect(mappingIsUsable(guessMapping(["a", "b"]))).toBe(false);
  });

  it("converts with the user's mapping into 'csv' throws keyed by time + speed", () => {
    const table = parseCsv("when,velocity,notes\n2026-05-07T15:00:00Z,45,Windy\n");
    const m = guessMapping(table.header);
    expect(m.columns.time).toBe(0);
    expect(m.columns.speed).toBeNull(); // "velocity" isn't guessed: the user picks it
    m.columns.speed = 1;
    const { throws } = convertRows(table, m, opts("mapped"));
    expect(throws[0]).toMatchObject({ source: "csv", sourceId: null, dedupeKey: "csv:t1778166000000|s20.1", notes: "Windy", style: null });
    expect(throws[0]!.importInfo?.format).toBe("mapped");
  });
});

describe("cell parsing", () => {
  it("parseNumber", () => {
    expect(parseNumber(" 45.00 ")).toBe(45);
    expect(parseNumber("-1.5")).toBe(-1.5);
    expect(parseNumber("1,234.5")).toBe(1234.5);
    expect(parseNumber("45 mph")).toBe(45);
    expect(parseNumber("8°")).toBe(8);
    expect(parseNumber(".5")).toBe(0.5);
    for (const bad of ["", "abc", "45,5", "1.2.3", undefined]) expect(parseNumber(bad), String(bad)).toBeNull();
  });

  it("parseTime: Unix seconds, milliseconds, TechDisc text and ISO", () => {
    expect(parseTime("1778166000")).toBe(1778166000000);
    expect(parseTime("1778166000000")).toBe(1778166000000);
    expect(parseTime("5/7/2026, 11:00:00 AM EDT")).toBe(Date.UTC(2026, 4, 7, 15));
    expect(parseTime("5/7/2026, 12:30:00 PM PST")).toBe(Date.UTC(2026, 4, 7, 20, 30));
    expect(parseTime("5/7/2026, 12:05 AM UTC")).toBe(Date.UTC(2026, 4, 7, 0, 5));
    // No zone: this device's local time.
    expect(parseTime("5/7/2026 11:00")).toBe(new Date(2026, 4, 7, 11, 0).getTime());
    expect(parseTime("2026-05-07T15:00:00Z")).toBe(Date.UTC(2026, 4, 7, 15));
    for (const bad of ["", "yesterday", "45", "13/45/2026, 99:00"]) expect(parseTime(bad), bad).toBeNull();
  });

  it("mapStyle keeps only backhand and forehand", () => {
    expect(mapStyle("Backhand")).toBe("backhand");
    expect(mapStyle("FOREHAND")).toBe("forehand");
    expect(mapStyle("Sidearm")).toBe("forehand");
    expect(mapStyle("Thumber")).toBeNull();
    expect(mapStyle("")).toBeNull();
  });
});

describe("unit conversion", () => {
  it("round-trips speed and distance", () => {
    expect(speedToMps(45, "mph")).toBeCloseTo(20.1168, 4);
    expect(speedToMps(72, "kmh")).toBeCloseTo(20, 6);
    expect(speedFromMps(speedToMps(45, "mph"), "mph")).toBeCloseTo(45, 9);
    expect(speedFromMps(20, "kmh")).toBeCloseTo(72, 9);
    expect(distanceToMetres(200, "ft")).toBeCloseTo(60.96, 9);
    expect(distanceFromMetres(60.96, "ft")).toBeCloseTo(200, 9);
    expect(distanceToMetres(50, "m")).toBe(50);
  });
});
