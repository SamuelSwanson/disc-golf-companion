import { describe, expect, it } from "vitest";
import type { DetectedEvent, ThrowEventType } from "../../../core/events/types";
import type { ReviewMoment } from "../../../core/review/types";
import { completeEvents } from "./events";
import { firstSentence, setupParts } from "./format";
import { EDIT_STATUS_TEXT, editStatus, nearestChipIndex, phaseChips, sortByKnownFrame } from "./phases";
import { tempoLayout } from "./tempo";

const ev = (type: ThrowEventType, frame: number, timeMs: number, status: DetectedEvent["status"] = "manual"): DetectedEvent => ({
  type,
  status,
  frame,
  timeMs,
  uncertaintyMs: 2,
  confidence: "high",
  note: "",
  detectorVersion: status === "manual" ? "manual" : "test",
});

const moment = (phase: ReviewMoment["phase"], frame: number | null, flag: ReviewMoment["flag"]): ReviewMoment => ({
  id: `m-${phase}`,
  phase,
  title: phase,
  frame,
  eventType: null,
  eventStatus: null,
  flag,
  headline: "",
  details: [],
  observationIds: [],
  drillIds: [],
  measurementIds: [],
  annotations: [],
  narration: "",
});

describe("tempoLayout", () => {
  it("returns null when nothing is marked", () => {
    expect(tempoLayout(completeEvents([]))).toBeNull();
  });

  it("positions ticks by time between the first and last marked event", () => {
    const events = completeEvents([ev("plant-foot-contact", 100, 400), ev("release", 160, 700), ev("approach-start", 20, 100, "auto")]);
    const l = tempoLayout(events)!;
    expect(l.startMs).toBe(100);
    expect(l.endMs).toBe(700);
    expect(l.spanMs).toBe(600);
    expect(l.ticks.map((t) => [t.type, t.pct])).toEqual([
      ["approach-start", 0],
      ["plant-foot-contact", 50],
      ["release", 100],
    ]);
    expect(l.plantToRelease).toEqual({ ms: 300, leftPct: 50, widthPct: 50 });
  });

  it("ignores not-detected events and puts a single event in the middle", () => {
    const events = completeEvents([ev("release", 10, 50), { ...ev("plant-foot-contact", 5, 20), status: "not-detected" }]);
    const l = tempoLayout(events)!;
    expect(l.ticks).toHaveLength(1);
    expect(l.ticks[0]!.pct).toBe(50);
    expect(l.plantToRelease).toBeNull();
  });

  it("stacks close-together labels into separate lanes", () => {
    const events = completeEvents([ev("approach-start", 0, 0), ev("plant-foot-contact", 1, 2), ev("brace-established", 2, 4), ev("release", 100, 1000)]);
    const l = tempoLayout(events, { minGapPct: 5, maxLanes: 3 })!;
    expect(l.ticks.map((t) => t.lane)).toEqual([0, 1, 2, 0]);
  });
});

describe("phaseChips", () => {
  it("falls back to plant and release chips from events when there are no moments", () => {
    const chips = phaseChips([], completeEvents([ev("plant-foot-contact", 42, 175)]));
    expect(chips.map((c) => [c.label, c.frame, c.flag])).toEqual([
      ["Plant", 42, null],
      ["Release", null, "not-marked"],
    ]);
    expect(chips[1]!.note).toBe("Not marked yet");
  });

  it("uses the moments in throw order (plant, full reach-back, …) when frames are unknown", () => {
    const chips = phaseChips(
      [moment("release", null, "not-marked"), moment("reach-back", null, "not-marked"), moment("plant", null, "not-marked"), moment("power-pocket", null, "not-marked")],
      completeEvents([]),
    );
    expect(chips.map((c) => c.label)).toEqual(["Plant", "Full reach-back", "Power pocket", "Release"]);
    // Power pocket now has its own event (it used to edit "arm-acceleration").
    expect(chips.map((c) => c.eventType)).toEqual(["plant-foot-contact", "max-reach-back", "power-pocket", "release"]);
    expect(chips.every((c) => c.status === "not-marked")).toBe(true);
  });

  it("sorts chips by their actual frame, keeping frameless chips in their throw-order slot", () => {
    const chips = phaseChips(
      [moment("release", 90, "nothing-flagged"), moment("reach-back", 10, "unclear"), moment("plant", 50, "worth-a-look"), moment("power-pocket", null, "not-marked")],
      completeEvents([]),
    );
    // Throw order would be Plant, Full reach-back, Power pocket, Release; with frames the reach-back
    // (frame 10) happened before the plant (frame 50) in this video.
    expect(chips.map((c) => c.label)).toEqual(["Full reach-back", "Plant", "Power pocket", "Release"]);
    expect(chips[1]!.note).toBe("Worth a look");
    expect(chips[2]!.frame).toBeNull();
  });

  it("frame sorting is stable on ties", () => {
    expect(sortByKnownFrame([{ k: "a", frame: 5 }, { k: "b", frame: null }, { k: "c", frame: 5 }, { k: "d", frame: 1 }]).map((x) => x.k)).toEqual(["d", "b", "a", "c"]);
  });

  it("chip status says where the frame came from", () => {
    expect(editStatus(10, "manual")).toBe("manual");
    expect(editStatus(10, "auto")).toBe("auto");
    expect(editStatus(10, "estimated")).toBe("estimated");
    expect(editStatus(10, null)).toBe("estimated");
    expect(editStatus(null, "manual")).toBe("not-marked");
    expect(EDIT_STATUS_TEXT.manual).toBe("You marked");
  });

  it("finds the chip nearest the current frame", () => {
    const chips = [{ frame: 10 }, { frame: null }, { frame: 50 }];
    expect(nearestChipIndex(chips, 29)).toBe(0);
    expect(nearestChipIndex(chips, 31)).toBe(2);
    expect(nearestChipIndex([{ frame: null }], 3)).toBe(-1);
  });
});

describe("format helpers", () => {
  it("takes the first sentence without splitting abbreviations", () => {
    expect(firstSentence("Your elbow, e.g. at release, is bent. More text here.")).toBe("Your elbow, e.g. at release, is bent.");
    expect(firstSentence("No full stop")).toBe("No full stop");
  });
  it("summarises the setup", () => {
    expect(setupParts({ style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" })).toEqual([
      "Backhand",
      "Right hand",
      "Side view",
    ]);
  });
});
