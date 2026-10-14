import { describe, expect, it } from "vitest";
import { aggregate, classify, StatusSmoother } from "./classify";

describe("classify", () => {
  it("pass / warn / fail with a margin, both directions", () => {
    const pass = { min: 90, max: 120 };
    expect(classify(100, pass, 10)).toEqual({ status: "pass", direction: null });
    expect(classify(85, pass, 10)).toEqual({ status: "warn", direction: "below" });
    expect(classify(70, pass, 10)).toEqual({ status: "fail", direction: "below" });
    expect(classify(125, pass, 10)).toEqual({ status: "warn", direction: "above" });
    expect(classify(140, pass, 10)).toEqual({ status: "fail", direction: "above" });
    expect(classify(null, pass, 10).status).toBe("unknown");
  });
});

describe("aggregate", () => {
  it("min/max ignore a single spike", () => {
    expect(aggregate([100, 100, 20, 100, 100], "min")).toBe(100);
    expect(aggregate([100, 90, 80, 85, 100], "min")).toBe(85);
    expect(aggregate([1, 2, 3], "median")).toBe(2);
    expect(aggregate([], "max")).toBeNull();
  });
});

describe("StatusSmoother", () => {
  it("doesn't flicker on one bad frame and switches after a steady change", () => {
    const s = new StatusSmoother({ pass: { min: 90 }, warnMargin: 5 });
    let t = 0;
    for (let i = 0; i < 15; i++) s.update(100, (t += 33));
    expect(s.update(100, (t += 33)).status).toBe("pass");
    expect(s.update(40, (t += 33)).status).toBe("pass"); // one outlier: median still 100
    for (let i = 0; i < 20; i++) s.update(60, (t += 33));
    expect(s.update(60, (t += 33)).status).toBe("fail");
  });

  it("goes unknown when most of the window is unreadable", () => {
    const s = new StatusSmoother({ pass: { min: 90 }, warnMargin: 5 });
    let t = 0;
    for (let i = 0; i < 10; i++) s.update(100, (t += 33));
    for (let i = 0; i < 25; i++) s.update(null, (t += 33));
    expect(s.update(null, (t += 33)).status).toBe("unknown");
  });
});
