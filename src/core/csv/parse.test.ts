import { describe, expect, it } from "vitest";
import { normalizeHeader, parseCsv, parseCsvRows } from "./parse";

const cells = (text: string) => parseCsvRows(text).map((r) => r.cells);

describe("parseCsvRows", () => {
  it("reads simple rows", () => {
    expect(cells("a,b,c\n1,2,3\n")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("keeps commas, doubled quotes and line breaks inside quoted fields", () => {
    const text = 'name,notes\n"Smith, J","He said ""nice"" and\nwalked off"\n';
    expect(cells(text)).toEqual([
      ["name", "notes"],
      ["Smith, J", 'He said "nice" and\nwalked off'],
    ]);
  });

  it("handles Windows (CRLF) and old Mac (CR) line endings", () => {
    expect(cells("a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(cells("a,b\r1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("drops a byte-order mark at the start", () => {
    expect(cells("﻿id,time\n1,2")[0]).toEqual(["id", "time"]);
  });

  it("skips blank lines, including trailing ones, but keeps empty fields", () => {
    expect(cells("a,b\n\n1,\n\r\n\n")).toEqual([
      ["a", "b"],
      ["1", ""],
    ]);
    // A quoted empty string is a real value, not a blank line.
    expect(cells('a\n""\n')).toEqual([["a"], [""]]);
  });

  it("works without a final line break and on empty input", () => {
    expect(cells("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(cells("")).toEqual([]);
    expect(cells("\n\n")).toEqual([]);
  });

  it("is lenient with stray quotes and an unterminated quoted field", () => {
    expect(cells('a,5" disc\n')).toEqual([["a", '5" disc']]);
    expect(cells('a,"unfinished')).toEqual([["a", "unfinished"]]);
  });

  it("reports the line each row starts on, counting line breaks inside quotes", () => {
    const rows = parseCsvRows('h\n"two\nlines"\n\nlast\n');
    expect(rows.map((r) => r.line)).toEqual([1, 2, 5]);
  });
});

describe("parseCsv", () => {
  it("splits the header from the data rows", () => {
    const t = parseCsv("x,y\n1,2\n3,4\n");
    expect(t.header).toEqual(["x", "y"]);
    expect(t.rows.map((r) => r.cells)).toEqual([
      ["1", "2"],
      ["3", "4"],
    ]);
    expect(parseCsv("")).toEqual({ header: [], rows: [] });
  });
});

describe("normalizeHeader", () => {
  it("ignores case, spaces and punctuation", () => {
    expect(normalizeHeader(" Speed (mph) ")).toBe("speedmph");
    expect(normalizeHeader("speed_mph")).toBe("speedmph");
    expect(normalizeHeader("SpeedMph")).toBe("speedmph");
  });
});
