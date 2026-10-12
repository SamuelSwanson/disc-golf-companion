import type { Landmark } from "../core/pose/types";
import { initFirstAvailable, type PoseDetector, type PoseDetectorInfo } from "./detector";
import { PoseDetectorInitError } from "./errors";
import { detectionRateOf, nextDetectorTimestamp, processFrames } from "./pipeline";

const lm = (): Landmark[] =>
  Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9, presence: 0.9 }));

type FakeBitmap = ImageBitmap & { close: ReturnType<typeof vi.fn> };
function fakeBitmap(): FakeBitmap {
  return { close: vi.fn(), width: 1, height: 1 } as unknown as FakeBitmap;
}

class FakeDetector implements PoseDetector {
  timestamps: number[] = [];
  closed = false;
  constructor(
    private readonly hits: (i: number) => boolean = () => true,
    private readonly initError?: Error,
  ) {}
  async init(): Promise<PoseDetectorInfo> {
    if (this.initError) throw this.initError;
    return { backend: "main-thread", delegate: "CPU" };
  }
  async detect(bitmap: ImageBitmap, ts: number) {
    bitmap.close();
    const i = this.timestamps.length;
    this.timestamps.push(ts);
    return this.hits(i) ? lm() : null;
  }
  close() {
    this.closed = true;
  }
}

describe("nextDetectorTimestamp", () => {
  it("uses the nominal frame centre and stays strictly increasing", () => {
    expect(nextDetectorTimestamp(0, 30, null)).toBeCloseTo(1000 / 60);
    expect(nextDetectorTimestamp(1, 1000, 10)).toBe(11);
    expect(nextDetectorTimestamp(5, 30, 100)).toBeCloseTo((5.5 * 1000) / 30);
  });
});

describe("processFrames", () => {
  it("produces one PoseFrame per frame with presented times, progress and detection rate", async () => {
    const det = new FakeDetector((i) => i % 2 === 0);
    const progress: number[] = [];
    const res = await processFrames({
      frameCount: 4,
      fps: 120,
      detector: det,
      grabFrame: async (i) => ({ bitmap: fakeBitmap(), timeMs: i * 8.4 }),
      onProgress: (p) => {
        expect(p.framesTotal).toBe(4);
        progress.push(p.framesDone);
      },
    });
    expect(progress).toEqual([0, 1, 2, 3, 4]);
    expect(res.frames.map((f) => f.frameIndex)).toEqual([0, 1, 2, 3]);
    expect(res.frames[1]!.timeMs).toBeCloseTo(8.4);
    expect(res.frames[1]!.landmarks).toBeNull();
    expect(res.frames[0]!.landmarks).toHaveLength(33);
    expect(res.detectionRate).toBe(0.5);
    for (let i = 1; i < det.timestamps.length; i++) {
      expect(det.timestamps[i]!).toBeGreaterThan(det.timestamps[i - 1]!);
    }
  });

  it("stops with AbortError when aborted mid-run and closes the pending bitmap", async () => {
    const ac = new AbortController();
    const det = new FakeDetector();
    const bitmaps: FakeBitmap[] = [];
    const run = processFrames({
      frameCount: 100,
      fps: 30,
      detector: det,
      signal: ac.signal,
      grabFrame: async () => {
        const b = fakeBitmap();
        bitmaps.push(b);
        if (bitmaps.length === 3) ac.abort();
        return { bitmap: b, timeMs: 0 };
      },
    });
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(det.timestamps).toHaveLength(2);
    expect(bitmaps).toHaveLength(3);
    for (const b of bitmaps) expect(b.close).toHaveBeenCalled();
  });

  it("rejects immediately if already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const grab = vi.fn();
    await expect(
      processFrames({ frameCount: 3, fps: 30, detector: new FakeDetector(), signal: ac.signal, grabFrame: grab }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(grab).not.toHaveBeenCalled();
  });

  it("handles zero frames", async () => {
    const res = await processFrames({ frameCount: 0, fps: 30, detector: new FakeDetector(), grabFrame: vi.fn() });
    expect(res.frames).toEqual([]);
    expect(res.detectionRate).toBe(0);
    expect(detectionRateOf([])).toBe(0);
  });
});

describe("initFirstAvailable", () => {
  it("falls back to the next detector when init fails, closing the failed one", async () => {
    const bad = new FakeDetector(undefined, new PoseDetectorInitError("no worker"));
    const good = new FakeDetector();
    const onFallback = vi.fn();
    const { detector, info } = await initFirstAvailable([() => bad, () => good], undefined, onFallback);
    expect(detector).toBe(good);
    expect(info.backend).toBe("main-thread");
    expect(bad.closed).toBe(true);
    expect(onFallback).toHaveBeenCalledOnce();
  });
  it("does not fall back on abort", async () => {
    const aborted = new FakeDetector(undefined, new DOMException("x", "AbortError"));
    const second = vi.fn(() => new FakeDetector());
    await expect(initFirstAvailable([() => aborted, second])).rejects.toMatchObject({ name: "AbortError" });
    expect(second).not.toHaveBeenCalled();
  });
  it("throws the last error when all fail", async () => {
    const e2 = new Error("cpu too");
    await expect(
      initFirstAvailable([() => new FakeDetector(undefined, new Error("gpu")), () => new FakeDetector(undefined, e2)]),
    ).rejects.toBe(e2);
  });
});
