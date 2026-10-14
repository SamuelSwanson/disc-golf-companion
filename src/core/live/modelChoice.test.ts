import { describe, expect, it } from "vitest";
import { adviseModel, FpsMeter, initialLiveModel } from "./modelChoice";

describe("model choice", () => {
  it("phones and small machines start on lite, strong desktops on full", () => {
    expect(initialLiveModel({ mobile: true, hardwareConcurrency: 8 })).toBe("lite");
    expect(initialLiveModel({ mobile: false, hardwareConcurrency: 4 })).toBe("lite");
    expect(initialLiveModel({ mobile: false, hardwareConcurrency: 8, deviceMemoryGb: 2 })).toBe("lite");
    expect(initialLiveModel({ mobile: false, hardwareConcurrency: 8 })).toBe("full");
  });

  it("steps down from full when slow (auto only), warns when lite is slow", () => {
    expect(adviseModel("full", 9, 5000, true)).toEqual({ action: "step-down", to: "lite" });
    expect(adviseModel("full", 9, 5000, false)).toEqual({ action: "warn-slow" });
    expect(adviseModel("full", 9, 1000, true)).toEqual({ action: "keep" });
    expect(adviseModel("lite", 6, 5000, true)).toEqual({ action: "warn-slow" });
    expect(adviseModel("lite", 20, 5000, true)).toEqual({ action: "keep" });
  });

  it("FpsMeter measures the rolling rate", () => {
    const m = new FpsMeter(2000);
    expect(m.fps()).toBeNull();
    for (let t = 0; t <= 3000; t += 50) m.tick(t);
    expect(m.fps()!).toBeCloseTo(20, 0);
  });
});
