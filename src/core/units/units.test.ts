import {
  assertValidFps, degToRad, frameIntervalMs, frameToMs, kmhToMph, kmhToMps, mphToKmh,
  mphToMps, mpsToKmh, mpsToMph, msToFrame, radToDeg,
} from "./index";

describe("speed conversions", () => {
  it("converts mph to km/h and back", () => {
    expect(mphToKmh(1)).toBeCloseTo(1.609344, 9);
    expect(mphToKmh(60)).toBeCloseTo(96.56064, 9);
    expect(kmhToMph(mphToKmh(57.3))).toBeCloseTo(57.3, 9);
  });
  it("converts mph to m/s and back", () => {
    expect(mphToMps(1)).toBeCloseTo(0.44704, 9);
    expect(mpsToMph(mphToMps(65))).toBeCloseTo(65, 9);
  });
  it("converts km/h to m/s and back", () => {
    expect(kmhToMps(36)).toBeCloseTo(10, 9);
    expect(mpsToKmh(10)).toBeCloseTo(36, 9);
  });
  it("is consistent across the three units", () => {
    const mph = 50;
    expect(kmhToMps(mphToKmh(mph))).toBeCloseTo(mphToMps(mph), 9);
  });
});

describe("angle conversions", () => {
  it("converts degrees and radians", () => {
    expect(degToRad(180)).toBeCloseTo(Math.PI, 12);
    expect(degToRad(90)).toBeCloseTo(Math.PI / 2, 12);
    expect(radToDeg(Math.PI)).toBeCloseTo(180, 12);
    expect(radToDeg(degToRad(-37.5))).toBeCloseTo(-37.5, 12);
  });
});

describe("frame/time conversions", () => {
  it("frameIntervalMs", () => {
    expect(frameIntervalMs(30)).toBeCloseTo(33.3333, 3);
    expect(frameIntervalMs(240)).toBeCloseTo(4.1667, 3);
  });
  it("frameToMs gives the frame start time", () => {
    expect(frameToMs(0, 30)).toBe(0);
    expect(frameToMs(30, 30)).toBe(1000);
    expect(frameToMs(3, 120)).toBe(25);
  });
  it("msToFrame floors to the frame being displayed", () => {
    expect(msToFrame(0, 30)).toBe(0);
    expect(msToFrame(33, 30)).toBe(0);
    expect(msToFrame(34, 30)).toBe(1);
    expect(msToFrame(-5, 30)).toBe(0);
  });
  it("round-trips frame -> ms -> frame for awkward rates", () => {
    for (const fps of [23.976, 29.97, 30, 59.94, 60, 120, 240]) {
      for (let i = 0; i < 2000; i += 7) {
        expect(msToFrame(frameToMs(i, fps), fps)).toBe(i);
      }
    }
  });
  it("rejects invalid fps", () => {
    expect(() => assertValidFps(0)).toThrow(RangeError);
    expect(() => frameToMs(1, -30)).toThrow(RangeError);
    expect(() => msToFrame(1, Number.NaN)).toThrow(RangeError);
    expect(() => frameIntervalMs(Infinity)).toThrow(RangeError);
  });
});
