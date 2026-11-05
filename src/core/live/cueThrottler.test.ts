import { describe, expect, it } from "vitest";
import { CueThrottler, estimateSpeechMs, type CueRequest } from "./cueThrottler";

const cue = (key: string, priority = 50, extra: Partial<CueRequest> = {}): CueRequest => ({ key, text: key, kind: "fault", priority, ...extra });

describe("CueThrottler", () => {
  it("says one cue at a time and waits a gap after it", () => {
    const th = new CueThrottler({ minGapMs: 1000, msPerChar: 10 });
    th.offer(cue("a"), 0);
    expect(th.next(0)?.key).toBe("a");
    const dur = estimateSpeechMs("a", 10);
    th.offer(cue("b"), 10);
    expect(th.next(dur - 1)).toBeNull(); // still speaking (and the cue goes stale at 1.5 s anyway)
    th.offer(cue("b"), dur + 500);
    expect(th.next(dur + 500)).toBeNull(); // gap not over
    expect(th.next(dur + dur + 1000)?.key).toBe("b");
  });

  it("highest priority wins", () => {
    const th = new CueThrottler();
    th.offer(cue("low", 10), 0);
    th.offer(cue("high", 90), 0);
    expect(th.next(0)?.key).toBe("high");
  });

  it("does not repeat the same key within its cooldown", () => {
    const th = new CueThrottler({ minGapMs: 0, keyCooldownMs: 5000, msPerChar: 1 });
    th.offer(cue("a"), 0);
    expect(th.next(0)?.key).toBe("a");
    th.done(100);
    th.offer(cue("a"), 200);
    expect(th.next(200)).toBeNull();
    th.offer(cue("a"), 5200);
    expect(th.next(5200)?.key).toBe("a");
  });

  it("drops stale cues instead of saying them late", () => {
    const th = new CueThrottler({ minGapMs: 0 });
    th.offer(cue("first"), 0);
    th.next(0);
    th.offer(cue("stale", 50, { maxDelayMs: 500 }), 10);
    th.done(2000);
    expect(th.next(2000)).toBeNull();
  });

  it("drop() forgets only the waiting cues that match", () => {
    const th = new CueThrottler({ minGapMs: 0 });
    th.offer(cue("knee:fault", 50), 0);
    th.offer(cue("lost", 10, { kind: "lost" }), 0);
    th.drop((q) => q.kind === "fault");
    expect(th.next(0)?.key).toBe("lost");
    expect(th.hasWaiting).toBe(false);
  });

  it("done() frees it early when speech ends sooner than estimated", () => {
    const th = new CueThrottler({ minGapMs: 0 });
    th.offer(cue("a long sentence that takes a while"), 0);
    th.next(0);
    th.done(300);
    th.offer(cue("b"), 300);
    expect(th.next(300)?.key).toBe("b");
  });
});
