import { describe, expect, it } from "vitest";
import { THROW_EVENT_TYPES, type DetectedEvent, type EventStatus, type ThrowEventType } from "../../../core/events/types";
import type { ReviewMoment, ThrowPhase } from "../../../core/review/types";
import {
  continueAction,
  guessFor,
  leadInFrames,
  nextOverride,
  quickCheckStep,
  replayStartFrame,
  reviewStartFrame,
  reviewStops,
  reviewTick,
  summarizeReview,
} from "./reviewLogic";

function ev(type: ThrowEventType, frame: number | null, status: EventStatus = "auto"): DetectedEvent {
  return { type, status: frame === null ? "not-detected" : status, frame, timeMs: frame, uncertaintyMs: 17, confidence: "moderate", note: "", detectorVersion: "t" };
}
const events = (over: Partial<Record<ThrowEventType, DetectedEvent>>) => THROW_EVENT_TYPES.map((t) => over[t] ?? ev(t, null));

function moment(phase: ThrowPhase, frame: number | null, flag: ReviewMoment["flag"] = "nothing-flagged", drillIds: string[] = []): ReviewMoment {
  return {
    id: `moment-${phase}`, phase, title: phase, frame, eventType: null, eventStatus: null, flag,
    headline: `${phase} headline`, details: [], observationIds: [], drillIds, measurementIds: [], annotations: [], narration: phase,
  };
}

describe("quick check", () => {
  const none = { plant: false, release: false };
  it("starts with plant, then release, then done", () => {
    expect(quickCheckStep(events({}), none)).toBe("plant");
    expect(quickCheckStep(events({ "plant-foot-contact": ev("plant-foot-contact", 40, "auto") }), none)).toBe("plant");
    expect(quickCheckStep(events({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual") }), none)).toBe("release");
    expect(
      quickCheckStep(events({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual"), release: ev("release", 52, "manual") }), none),
    ).toBe("done");
  });

  it("skips count as done", () => {
    expect(quickCheckStep(events({}), { plant: true, release: false })).toBe("release");
    expect(quickCheckStep(events({}), { plant: true, release: true })).toBe("done");
  });

  it("an override (re-check) wins, and walks plant → release → done", () => {
    const all = events({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual"), release: ev("release", 52, "manual") });
    expect(quickCheckStep(all, none, "plant")).toBe("plant");
    expect(nextOverride("plant")).toBe("release");
    expect(nextOverride("release")).toBeNull();
  });

  it("guessFor only returns automatic/estimated events with a frame", () => {
    expect(guessFor(events({ release: ev("release", 52, "auto") }), "release")?.frame).toBe(52);
    expect(guessFor(events({ release: ev("release", 52, "manual") }), "release")).toBeNull();
    expect(guessFor(events({}), "release")).toBeNull();
  });
});

describe("review stops", () => {
  it("keeps moments with frames, sorted by frame", () => {
    const stops = reviewStops([moment("reach-back", 30), moment("plant", 40), moment("power-pocket", null), moment("release", 52), moment("follow-through", 61)]);
    expect(stops.map((s) => s.frame)).toEqual([30, 40, 52, 61]);
    const odd = reviewStops([moment("reach-back", 45), moment("plant", 40)]);
    expect(odd.map((s) => s.moment.phase)).toEqual(["plant", "reach-back"]);
  });

  it("starts and replays with a lead-in that never crosses the previous stop", () => {
    const stops = [{ frame: 30 }, { frame: 40 }, { frame: 80 }] as never[];
    expect(leadInFrames(60)).toBe(45);
    expect(leadInFrames(0)).toBe(23);
    expect(reviewStartFrame(stops, 60)).toBe(0);
    expect(reviewStartFrame([{ frame: 100 }] as never[], 30)).toBe(100 - 23);
    expect(replayStartFrame(stops, 1, 60)).toBe(31);
    expect(replayStartFrame(stops, 2, 30)).toBe(80 - 23);
    expect(replayStartFrame(stops, 0, 30)).toBe(7);
  });
});

describe("reviewTick (pause-on-moments loop)", () => {
  const stops = [{ frame: 30 }, { frame: 40 }, { frame: 52 }];
  const base = { stops, lastIndex: -1, frame: 10, playing: true, hasStarted: true, frameCount: 90 };

  it("keeps playing until the next stop", () => {
    expect(reviewTick(base)).toEqual({ kind: "none" });
    expect(reviewTick({ ...base, frame: 29 })).toEqual({ kind: "none" });
  });

  it("pauses exactly at the next stop, even if playback jumped past it", () => {
    expect(reviewTick({ ...base, frame: 30 })).toEqual({ kind: "pause", index: 0, frame: 30 });
    expect(reviewTick({ ...base, frame: 33 })).toEqual({ kind: "pause", index: 0, frame: 30 });
    expect(reviewTick({ ...base, lastIndex: 0, frame: 35 })).toEqual({ kind: "none" });
    expect(reviewTick({ ...base, lastIndex: 0, frame: 45 })).toEqual({ kind: "pause", index: 1, frame: 40 });
  });

  it("finishes after the last stop", () => {
    expect(reviewTick({ ...base, lastIndex: 2, frame: 60 })).toEqual({ kind: "finish" });
    expect(reviewTick({ ...base, stops: [] })).toEqual({ kind: "finish" });
  });

  it("does not mistake the render before play starts for a user pause", () => {
    expect(reviewTick({ ...base, playing: false, hasStarted: false })).toEqual({ kind: "none" });
  });

  it("reports a user pause, and shows the next stop if the clip ended first", () => {
    expect(reviewTick({ ...base, playing: false })).toEqual({ kind: "interrupted" });
    expect(reviewTick({ ...base, stops: [{ frame: 200 }], playing: false, frame: 89 })).toEqual({ kind: "pause", index: 0, frame: 200 });
  });

  it("continueAction plays on, shows a same-frame stop directly, or finishes", () => {
    expect(continueAction(stops, 0, 30)).toEqual({ kind: "play" });
    expect(continueAction([{ frame: 30 }, { frame: 30 }], 0, 30)).toEqual({ kind: "show", index: 1, frame: 30 });
    expect(continueAction(stops, 2, 52)).toEqual({ kind: "finish" });
  });
});

describe("summarizeReview", () => {
  it("counts worth-a-look moments, collects drills, lists skipped ones", () => {
    const s = summarizeReview([
      moment("reach-back", 30),
      moment("plant", 40, "worth-a-look", ["plant-and-freeze", "one-step-brace"]),
      moment("power-pocket", 46, "unclear"),
      moment("release", 52, "worth-a-look", ["one-step-brace", "pocket-pause-throws"]),
      moment("follow-through", null, "not-marked"),
    ]);
    expect(s.headline).toBe("2 things worth a look: Plant and Release.");
    expect(s.drillIds).toEqual(["plant-and-freeze", "one-step-brace", "pocket-pause-throws"]);
    expect(s.unclear.map((m) => m.phase)).toEqual(["power-pocket"]);
    expect(s.skipped.map((m) => m.phase)).toEqual(["follow-through"]);
  });

  it("handles none and one", () => {
    expect(summarizeReview([moment("plant", 40)]).headline).toBe("Nothing was flagged in this clip.");
    expect(summarizeReview([moment("plant", 40, "worth-a-look")]).headline).toBe("1 thing worth a look: Plant.");
  });
});
