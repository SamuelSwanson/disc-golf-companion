import { describe, expect, it } from "vitest";
import { runCoaching } from "../coaching/engine";
import type { CoachingResult, Observation } from "../coaching/types";
import { THROW_EVENT_TYPES, type DetectedEvent, type EventStatus, type ThrowEventType } from "../events/types";
import type { Measurement, Quality } from "../measurements/types";
import { LM, type ThrowSetup } from "../pose/types";
import { computeIntervalsWithOptions } from "../measurements/intervals";
import { annotationsAtFrame, buildReviewMoments, hipTimingBandLines, observationPhases, PHASE_MEASUREMENTS, REVIEW_WINDOW_IDS, speakable } from "./build";
import { idealPhaseOf } from "../measurements/idealRanges";
import { MOMENT_EVENT, THROW_PHASE_LABELS, THROW_PHASES, type OverlayAnnotation, type ReviewInput } from "./types";

const SETUP: ThrowSetup = { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" };

function ev(type: ThrowEventType, frame: number | null, status: EventStatus = "auto", confidence: DetectedEvent["confidence"] = "high"): DetectedEvent {
  return {
    type,
    status: frame === null ? "not-detected" : status,
    frame,
    timeMs: frame === null ? null : frame * 33,
    uncertaintyMs: 17,
    confidence,
    note: "",
    detectorVersion: "test",
  };
}

function allEvents(over: Partial<Record<ThrowEventType, DetectedEvent>>): DetectedEvent[] {
  return THROW_EVENT_TYPES.map((t) => over[t] ?? ev(t, null));
}

function meas(id: string, value: number | null, quality: Quality = "high", frameRange: [number, number] | null = [10, 10], unit: Measurement["unit"] = "deg"): Measurement {
  return { id, label: id, value, unit, kind: "measured-2d", quality, qualityReasons: quality === "high" ? [] : ["wrist hidden in 3 of 5 frames"], methodId: "m", view: "side", frameRange };
}

function obs(id: string, measurementIds: string[], eventIds: string[] = []): Observation {
  return {
    id,
    ruleId: id,
    title: `Title ${id}`,
    explanation: `Explanation for ${id}.`,
    confidence: "possible",
    evidence: [
      ...measurementIds.map((m) => ({ kind: "measurement" as const, id: m, summary: m, frame: 10 })),
      ...eventIds.map((e) => ({ kind: "event" as const, id: e, summary: e, frame: 10 })),
    ],
  };
}

const STANDARD_EVENTS = allEvents({
  "plant-foot-contact": ev("plant-foot-contact", 40),
  "max-reach-back": ev("max-reach-back", 43, "estimated", "moderate"),
  "arm-acceleration": ev("arm-acceleration", 46, "estimated", "moderate"),
  "elbow-extension": ev("elbow-extension", 49, "estimated", "moderate"),
  release: ev("release", 52, "manual"),
});

const STANDARD_MEASUREMENTS: Measurement[] = [
  meas("reach-back-wrist-distance", 0.3, "high", [43, 43], "bodyHeights"),
  meas("plant-foot-drift", 0.02, "high", [40, 52], "bodyHeights"),
  meas("stride-length", 0.45, "moderate", [40, 40], "bodyHeights"),
  meas("plant-knee-angle-at-plant", 160, "high", [40, 40]),
  meas("max-elbow-extension", 168, "moderate", [48, 48]),
  meas("elbow-angle-at-release", 152, "high", [52, 52]),
  meas("torso-lean-at-release", 12, "high", [52, 52]),
  meas("head-drift", 0.05, "high", [40, 52], "bodyHeights"),
  meas("pose-detection-rate", 0.98, "high", [0, 90], "ratio"),
];

function input(over: Partial<ReviewInput> = {}): ReviewInput {
  return {
    setup: SETUP,
    fps: 60,
    frames: Array.from({ length: 90 }, (_, i) => ({ frameIndex: i, timeMs: i * 16.7, landmarks: null })),
    events: STANDARD_EVENTS,
    measurements: STANDARD_MEASUREMENTS,
    coaching: { observations: [], recommendations: [], limitations: [] },
    ...over,
  };
}

const byPhase = (moments: ReturnType<typeof buildReviewMoments>, phase: string) => moments.find((m) => m.phase === phase)!;

describe("buildReviewMoments — structure and frames", () => {
  it("returns one moment per phase, in order", () => {
    const ms = buildReviewMoments(input());
    expect(ms.map((m) => m.phase)).toEqual([...THROW_PHASES]);
    expect(new Set(ms.map((m) => m.id)).size).toBe(ms.length);
  });

  it("anchors each moment on the right frame", () => {
    const ms = buildReviewMoments(input());
    expect(byPhase(ms, "reach-back").frame).toBe(43);
    expect(byPhase(ms, "reach-back").eventType).toBe("max-reach-back");
    expect(byPhase(ms, "reach-back").eventStatus).toBe("estimated");
    expect(byPhase(ms, "plant").frame).toBe(40);
    expect(byPhase(ms, "plant").eventType).toBe("plant-foot-contact");
    expect(byPhase(ms, "power-pocket").frame).toBe(46);
    expect(byPhase(ms, "power-pocket").eventType).toBe("arm-acceleration");
    expect(byPhase(ms, "release").frame).toBe(52);
    expect(byPhase(ms, "release").eventStatus).toBe("manual");
    const ft = byPhase(ms, "follow-through");
    expect(ft.frame).toBe(52 + 9); // 0.15 s at 60 fps
    expect(ft.title).toMatch(/approximate/i);
  });

  it("falls back to elbow-extension for the power pocket", () => {
    const ms = buildReviewMoments(
      input({ events: allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40), "elbow-extension": ev("elbow-extension", 49, "estimated"), release: ev("release", 52) }) }),
    );
    expect(byPhase(ms, "power-pocket").frame).toBe(49);
    expect(byPhase(ms, "power-pocket").eventType).toBe("elbow-extension");
  });

  it("clamps the follow-through to the clip and uses a detected follow-through event when present", () => {
    const short = buildReviewMoments(input({ frames: Array.from({ length: 55 }, (_, i) => ({ frameIndex: i, timeMs: i, landmarks: null })) }));
    expect(byPhase(short, "follow-through").frame).toBe(54);
    const ending = buildReviewMoments(input({ frames: Array.from({ length: 53 }, (_, i) => ({ frameIndex: i, timeMs: i, landmarks: null })) }));
    expect(byPhase(ending, "follow-through").frame).toBeNull();
    const withEv = buildReviewMoments(input({ events: [...STANDARD_EVENTS.filter((e) => e.type !== "follow-through"), ev("follow-through", 70)] }));
    expect(byPhase(withEv, "follow-through").frame).toBe(70);
  });

  it("gives null frames and not-marked flags when events are missing", () => {
    const ms = buildReviewMoments(input({ events: allEvents({}), measurements: [] }));
    for (const m of ms) {
      expect(m.frame).toBeNull();
      expect(m.flag).toBe("not-marked");
      expect(m.annotations).toEqual([]);
    }
    expect(byPhase(ms, "release").headline).toMatch(/mark/i);
    expect(byPhase(ms, "release").headline).toMatch(/release/i);
    expect(byPhase(ms, "plant").headline).toMatch(/front foot lands/);
  });

  it("treats a missing release as not-marked even when plant is set", () => {
    const ms = buildReviewMoments(input({ events: allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40) }) }));
    expect(byPhase(ms, "plant").flag).not.toBe("not-marked");
    expect(byPhase(ms, "release").flag).toBe("not-marked");
    expect(byPhase(ms, "release").frame).toBeNull();
    expect(byPhase(ms, "follow-through").flag).toBe("not-marked");
  });

  it("is deterministic", () => {
    const a = buildReviewMoments(input());
    const b = buildReviewMoments(input());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("buildReviewMoments — flags", () => {
  it("nothing-flagged when measured and no rule fired", () => {
    const ms = buildReviewMoments(input());
    for (const p of ["reach-back", "plant", "release"]) expect(byPhase(ms, p).flag).toBe("nothing-flagged");
    expect(byPhase(ms, "plant").headline).toBe("Nothing flagged at plant in this clip.");
    expect(byPhase(ms, "power-pocket").headline).toBe("Nothing flagged at the power pocket in this clip.");
  });

  it("worth-a-look when an observation's evidence belongs to the phase", () => {
    const coaching: CoachingResult = {
      observations: [obs("plant-foot-slide", ["plant-foot-drift"], ["plant-foot-contact", "release"]), obs("bent-elbow", ["elbow-angle-at-release"], ["release"])],
      recommendations: [
        { observationId: "plant-foot-slide", drillId: "plant-and-freeze", why: "", followUpCheck: "" },
        { observationId: "plant-foot-slide", drillId: "one-step-brace", why: "", followUpCheck: "" },
        { observationId: "bent-elbow", drillId: "pocket-pause-throws", why: "", followUpCheck: "" },
      ],
      limitations: [],
    };
    const ms = buildReviewMoments(input({ coaching }));
    const plant = byPhase(ms, "plant");
    expect(plant.flag).toBe("worth-a-look");
    expect(plant.observationIds).toEqual(["plant-foot-slide"]);
    expect(plant.drillIds).toEqual(["plant-and-freeze", "one-step-brace"]);
    expect(plant.headline).toBe("Title plant-foot-slide.");
    expect(plant.details).toContain("One throw isn't a pattern — compare a few.");
    const release = byPhase(ms, "release");
    expect(release.flag).toBe("worth-a-look");
    expect(release.drillIds).toEqual(["pocket-pause-throws"]);
    // plant-foot-slide also cites the release event, but only measurement evidence decides the phase
    expect(release.observationIds).toEqual(["bent-elbow"]);
    expect(byPhase(ms, "reach-back").flag).toBe("nothing-flagged");
  });

  it("maps measurement ids to phases", () => {
    const cases: Array<[string, string]> = [
      ["plant-foot-drift", "plant"],
      ["stride-length", "plant"],
      ["plant-knee-angle-at-plant", "plant"],
      ["elbow-angle-at-release", "release"],
      ["torso-lean-at-release", "release"],
      ["head-drift", "release"],
      ["plant-knee-flex-change", "release"],
      ["reach-back-wrist-distance", "reach-back"],
      ["max-elbow-extension", "power-pocket"],
      // Hip timing moved from full reach-back / power pocket to its own moment.
      ["interval-plant-to-pelvis-start", "hips-fire"],
      ["interval-reach-back-to-pelvis-start", "hips-fire"],
      ["interval-pelvis-start-to-power-pocket", "hips-fire"],
      ["interval-pelvis-to-torso-start", "hips-fire"],
    ];
    for (const [id, phase] of cases) expect(observationPhases(obs("x", [id]))).toEqual([phase]);
    expect(observationPhases(obs("x", ["pose-detection-rate"]))).toEqual([]);
    expect(observationPhases(obs("x", [], ["release"]))).toEqual(["release"]);
    // Window (multi-frame) measurements sit on the phase the ideal-positions table gives them.
    for (const id of REVIEW_WINDOW_IDS) expect(observationPhases(obs("x", [id]))).toEqual([idealPhaseOf(id)]);
    expect(PHASE_MEASUREMENTS["follow-through"]).toEqual(["follow-through-sway"]);
    expect(PHASE_MEASUREMENTS["power-pocket"]).toEqual(expect.arrayContaining(["shoulder-arm-angle-pull-median", "shoulder-arm-angle-pull-in-range", "arm-torso-angle-pull-median", "elbow-ahead-share-pull"]));
    expect(PHASE_MEASUREMENTS.plant).toEqual(expect.arrayContaining(["plant-foot-slide-early", "plant-foot-turn-early", "plant-knee-give-early"]));
    expect(PHASE_MEASUREMENTS["hips-fire"]).toContain("hip-shoulder-separation-lag");
    expect(PHASE_MEASUREMENTS.release).toContain("head-sway-throw");
  });

  it("unclear when the phase's measurements are all low quality or insufficient", () => {
    const measurements = [
      meas("plant-foot-drift", 0.02, "low", [40, 52], "bodyHeights"),
      meas("stride-length", null, "insufficient", null, "bodyHeights"),
      meas("plant-knee-angle-at-plant", 160, "low"),
      ...STANDARD_MEASUREMENTS.filter((m) => !["plant-foot-drift", "stride-length", "plant-knee-angle-at-plant"].includes(m.id)),
    ];
    const ms = buildReviewMoments(input({ measurements }));
    const plant = byPhase(ms, "plant");
    expect(plant.flag).toBe("unclear");
    expect(plant.headline).toMatch(/couldn't see/i);
    expect(plant.details.join(" ")).toMatch(/Low confidence/);
    expect(plant.annotations.some((a) => a.kind === "marker" && a.tone === "unclear")).toBe(true);
  });

  it("reach-back is unclear (not not-marked) when plant is marked but no reach-back was found", () => {
    const events = STANDARD_EVENTS.map((e) => (e.type === "max-reach-back" ? ev("max-reach-back", null) : e));
    const ms = buildReviewMoments(input({ events, measurements: STANDARD_MEASUREMENTS.filter((m) => m.id !== "reach-back-wrist-distance") }));
    const rb = byPhase(ms, "reach-back");
    expect(rb.frame).toBeNull();
    expect(rb.flag).toBe("unclear");
  });

  it("mentions confidence in words when not high", () => {
    const ms = buildReviewMoments(input());
    expect(byPhase(ms, "plant").details.join(" ")).toMatch(/Medium confidence/); // stride-length is moderate
    expect(byPhase(ms, "power-pocket").details.join(" ")).toMatch(/estimated this frame/);
  });

  it("shows at most three plain-language key values", () => {
    const ms = buildReviewMoments(input());
    const release = byPhase(ms, "release");
    expect(release.details).toContain(
      "Elbow angle at release: about 152° (as seen by the camera; 180° is a straight arm). App target 155° or more (provisional) — just outside the target range (worth a look).",
    );
    expect(release.details.filter((d) => /about|roughly|close to/.test(d)).length).toBeLessThanOrEqual(3);
    expect(byPhase(ms, "reach-back").details).toContain(
      "Your throwing hand reached about 30% of your height behind your hips. App target 25% or more of your height (provisional) — within the app's target range.",
    );
  });
});

describe("buildReviewMoments — annotations per style × hand", () => {
  const combos: Array<[ThrowSetup["style"], ThrowSetup["handedness"], "left" | "right", "left" | "right"]> = [
    ["backhand", "right", "right", "right"],
    ["backhand", "left", "left", "left"],
    ["forehand", "right", "right", "left"],
    ["forehand", "left", "left", "right"],
  ];
  const side = (s: "left" | "right") =>
    s === "left"
      ? { shoulder: LM.leftShoulder, elbow: LM.leftElbow, wrist: LM.leftWrist, knee: LM.leftKnee, ankle: LM.leftAnkle, hip: LM.leftHip }
      : { shoulder: LM.rightShoulder, elbow: LM.rightElbow, wrist: LM.rightWrist, knee: LM.rightKnee, ankle: LM.rightAnkle, hip: LM.rightHip };

  for (const [style, handedness, armSide, plantSide] of combos) {
    it(`${handedness} ${style}: arm=${armSide}, plant=${plantSide}`, () => {
      const coaching: CoachingResult = { observations: [obs("slide", ["plant-foot-drift"])], recommendations: [], limitations: [] };
      const ms = buildReviewMoments(input({ setup: { ...SETUP, style, handedness }, coaching }));
      const arm = side(armSide);
      const leg = side(plantSide);
      const plant = byPhase(ms, "plant");
      const hl = plant.annotations.find((a) => a.kind === "highlight") as Extract<OverlayAnnotation, { kind: "highlight" }>;
      expect(hl.landmarks).toEqual(expect.arrayContaining([leg.hip, leg.knee, leg.ankle]));
      expect(hl.tone).toBe("worth-a-look");
      const marker = plant.annotations.find((a) => a.kind === "marker") as Extract<OverlayAnnotation, { kind: "marker" }>;
      expect(marker.landmark).toBe(leg.ankle);
      expect(marker.text).toBe("Foot moved");

      const release = byPhase(ms, "release");
      const rhl = release.annotations.find((a) => a.kind === "highlight") as Extract<OverlayAnnotation, { kind: "highlight" }>;
      expect(rhl.landmarks).toEqual(expect.arrayContaining([arm.shoulder, arm.elbow, arm.wrist]));
      const arc = release.annotations.find((a) => a.kind === "angle-arc") as Extract<OverlayAnnotation, { kind: "angle-arc" }>;
      expect([arc.a, arc.b, arc.c]).toEqual([arm.shoulder, arm.elbow, arm.wrist]);
      expect(arc.label).toBe("152°");
      expect(arc.tone).toBe("nothing-flagged");

      const pocket = byPhase(ms, "power-pocket");
      expect((pocket.annotations[0] as Extract<OverlayAnnotation, { kind: "highlight" }>).landmarks).toContain(arm.elbow);
    });
  }

  it("omits the elbow arc when the elbow angle is not usable", () => {
    const measurements = STANDARD_MEASUREMENTS.map((m) => (m.id === "elbow-angle-at-release" ? meas(m.id, null, "insufficient", null) : m));
    const release = byPhase(buildReviewMoments(input({ measurements })), "release");
    expect(release.annotations.some((a) => a.kind === "angle-arc")).toBe(false);
  });
});

describe("annotationsAtFrame", () => {
  it("returns annotations of moments within the window", () => {
    const ms = buildReviewMoments(input());
    const release = byPhase(ms, "release");
    expect(annotationsAtFrame(ms, 52)).toEqual(release.annotations);
    expect(annotationsAtFrame(ms, 54)).toEqual(release.annotations);
    expect(annotationsAtFrame(ms, 55)).toEqual([]);
    expect(annotationsAtFrame(ms, 55, 3)).toEqual(release.annotations);
    expect(annotationsAtFrame([], 10)).toEqual([]);
  });
});

describe("wording", () => {
  const BANNED = /\b(good|bad|perfect|correct form)\b/i;

  function realCoachingInput(over: Partial<ReviewInput> = {}): ReviewInput {
    const base = input(over);
    const measurements = [
      ...base.measurements.filter((m) => !["plant-foot-drift", "elbow-angle-at-release", "head-drift"].includes(m.id)),
      meas("plant-foot-drift", 0.12, "high", [40, 52], "bodyHeights"),
      meas("elbow-angle-at-release", 120, "moderate", [52, 52]),
      meas("head-drift", 0.25, "low", [40, 52], "bodyHeights"),
    ];
    const coaching = runCoaching({ setup: base.setup, fps: base.fps, events: base.events, measurements });
    return { ...base, measurements, coaching };
  }

  const scenarios: Array<[string, ReviewInput]> = [
    ["standard", input()],
    ["nothing marked", input({ events: allEvents({}), measurements: [] })],
    ["real coaching", realCoachingInput()],
    ["real coaching, forehand", realCoachingInput({ setup: { ...SETUP, style: "forehand" } })],
    ["no coaching", input({ coaching: null })],
  ];

  for (const [name, inp] of scenarios) {
    it(`never uses verdict words (${name})`, () => {
      for (const m of buildReviewMoments(inp)) {
        for (const text of [m.title, m.headline, m.narration, ...m.details]) expect(text).not.toMatch(BANNED);
      }
    });
  }

  it("real coaching output flags plant and release", () => {
    const ms = buildReviewMoments(realCoachingInput());
    expect(byPhase(ms, "plant").flag).toBe("worth-a-look");
    expect(byPhase(ms, "plant").drillIds.length).toBeGreaterThan(0);
    expect(byPhase(ms, "release").flag).toBe("worth-a-look");
  });

  it("narration is speakable (no symbols)", () => {
    for (const m of buildReviewMoments(realCoachingInput())) {
      expect(m.narration).not.toMatch(/[°%→—±]/);
      expect(m.narration.length).toBeGreaterThan(0);
    }
    const release = byPhase(buildReviewMoments(input()), "release");
    expect(release.narration).toMatch(/152 degrees/);
    expect(speakable("Knee 20° — 5% → done")).toBe("Knee 20 degrees, 5 percent to done");
  });
});

describe("throw order and editable moments", () => {
  it("phases follow the owner's sequence: plant → hips fire → full reach-back → power pocket → release → follow-through", () => {
    // Was plant → reach-back → … before hips fire got its own moment.
    expect([...THROW_PHASES]).toEqual(["plant", "hips-fire", "reach-back", "power-pocket", "release", "follow-through"]);
    expect(THROW_PHASE_LABELS["reach-back"]).toBe("Full reach-back");
    expect(THROW_PHASE_LABELS["hips-fire"]).toBe("Hips fire");
  });

  it("maps every moment to exactly one editable event", () => {
    expect(MOMENT_EVENT).toEqual({
      plant: "plant-foot-contact",
      "hips-fire": "pelvis-rotation-start",
      "reach-back": "max-reach-back",
      // Was "arm-acceleration" before the dedicated power-pocket event existed.
      "power-pocket": "power-pocket",
      release: "release",
      "follow-through": "follow-through",
    });
    for (const p of THROW_PHASES) expect(THROW_EVENT_TYPES).toContain(MOMENT_EVENT[p]);
  });

  it("full reach-back follows a hand-marked max-reach-back event", () => {
    const events = STANDARD_EVENTS.map((e) => (e.type === "max-reach-back" ? ev("max-reach-back", 45, "manual") : e));
    const rb = byPhase(buildReviewMoments(input({ events })), "reach-back");
    expect(rb.frame).toBe(45);
    expect(rb.eventType).toBe("max-reach-back");
    expect(rb.eventStatus).toBe("manual");
  });

  it("older inputs without any full reach-back event fall back to the measurement's frame", () => {
    const events = STANDARD_EVENTS.filter((e) => e.type !== "max-reach-back");
    const rb = byPhase(buildReviewMoments(input({ events })), "reach-back");
    expect(rb.frame).toBe(43);
    expect(rb.eventStatus).toBe("estimated");
  });

  it("power pocket falls back to elbow-extension for display", () => {
    const events = STANDARD_EVENTS.map((e) => (e.type === "arm-acceleration" ? ev("arm-acceleration", null) : e));
    const pp = byPhase(buildReviewMoments(input({ events })), "power-pocket");
    expect(pp.frame).toBe(49);
    expect(pp.eventType).toBe("elbow-extension");
  });

  it("follow-through uses a marked follow-through event, else the approximation", () => {
    const events = STANDARD_EVENTS.map((e) => (e.type === "follow-through" ? ev("follow-through", 70, "manual") : e));
    const ft = byPhase(buildReviewMoments(input({ events })), "follow-through");
    expect(ft.frame).toBe(70);
    expect(ft.eventStatus).toBe("manual");
    expect(ft.title).not.toMatch(/approximate/i);
  });
});

describe("power pocket: upper-arm angles", () => {
  const ARM_MEASUREMENTS = (sa: number, at: number, q: Quality = "moderate") => [
    meas("shoulder-arm-angle-power-pocket", sa, q, [46, 46]),
    meas("min-shoulder-arm-angle-pull", sa - 4, q, [48, 48]),
    meas("arm-torso-angle-power-pocket", at, q, [46, 46]),
    meas("min-arm-torso-angle-pull", at - 4, q, [48, 48]),
  ];
  const withArms = (sa: number, at: number, q: Quality = "moderate", over: Partial<ReviewInput> = {}) => {
    const base = input(over);
    const measurements = [...base.measurements, ...ARM_MEASUREMENTS(sa, at, q)];
    return { ...base, measurements, coaching: runCoaching({ setup: base.setup, fps: base.fps, events: base.events, measurements }) };
  };
  const pp = (inp: ReviewInput) => byPhase(buildReviewMoments(inp), "power-pocket");

  it("maps the new ids to the power pocket", () => {
    for (const id of ["shoulder-arm-angle-power-pocket", "arm-torso-angle-power-pocket", "min-shoulder-arm-angle-pull", "min-arm-torso-angle-pull"])
      expect(PHASE_MEASUREMENTS["power-pocket"]).toContain(id);
  });

  it("the card states both angles in plain words with the target from the ideal-positions table", () => {
    const m = pp(withArms(96, 92));
    expect(m.flag).toBe("nothing-flagged");
    expect(m.details).toContain("Upper arm vs chest line: about 96° (as seen by the camera). App target 90° or more — within the app's target range. Medium confidence.");
    expect(m.details).toContain(
      "Upper arm vs torso: about 92° — a bigger angle means the elbow is further up and away from the body (as seen by the camera). App target 80° to 115° — within the app's target range. Medium confidence.",
    );
    expect(m.narration).toMatch(/Upper arm vs chest line: about 96 degrees\. App target 90 degrees or more, within the app's target range/);
    expect(m.narration).not.toMatch(/[~°]/);
  });

  it("draws both angle arcs at the throwing shoulder (right-handed backhand)", () => {
    const arcs = pp(withArms(96, 92)).annotations.filter((a) => a.kind === "angle-arc");
    expect(arcs).toEqual([
      { kind: "angle-arc", a: LM.leftShoulder, b: LM.rightShoulder, c: LM.rightElbow, label: "Chest line 96°", tone: "nothing-flagged" },
      { kind: "angle-arc", a: LM.rightHip, b: LM.rightShoulder, c: LM.rightElbow, label: "Torso 92°", tone: "nothing-flagged" },
    ]);
  });

  it("uses the left-side landmarks for a left-handed thrower (never mirrored labels)", () => {
    const arcs = pp(withArms(96, 92, "moderate", { setup: { ...SETUP, handedness: "left" } })).annotations.filter((a) => a.kind === "angle-arc");
    expect(arcs.map((a) => a.kind === "angle-arc" && [a.a, a.b, a.c])).toEqual([
      [LM.rightShoulder, LM.leftShoulder, LM.leftElbow],
      [LM.leftHip, LM.leftShoulder, LM.leftElbow],
    ]);
  });

  it("no arc for an angle that isn't usable", () => {
    const base = input();
    const measurements = [...base.measurements, meas("shoulder-arm-angle-power-pocket", null, "insufficient", null), meas("arm-torso-angle-power-pocket", 92, "low", [46, 46])];
    const arcs = pp({ ...base, measurements }).annotations.filter((a) => a.kind === "angle-arc");
    expect(arcs).toHaveLength(1);
    expect(arcs[0]).toMatchObject({ a: LM.rightHip, label: "Torso 92°" });
  });

  it("flags 'Arm lagging' and 'Elbow tucked' when the rules fire", () => {
    const inp = withArms(78, 60);
    const m = pp(inp);
    expect(inp.coaching!.observations.map((o) => o.ruleId).sort()).toEqual(["elbow-hugging", "shoulder-collapse"]);
    expect(m.flag).toBe("worth-a-look");
    expect(m.observationIds.sort()).toEqual(["elbow-hugging", "shoulder-collapse"]);
    const markers = m.annotations.filter((a) => a.kind === "marker");
    expect(markers).toEqual(
      expect.arrayContaining([
        { kind: "marker", landmark: LM.rightShoulder, text: "Arm lagging", tone: "worth-a-look" },
        { kind: "marker", landmark: LM.rightElbow, text: "Elbow tucked", tone: "worth-a-look" },
      ]),
    );
    expect(m.details.join(" ")).toMatch(/Upper arm vs chest line: about 78° \(as seen by the camera\)\. App target 90° or more — outside the app's watch range/);
    expect(m.details.join(" ")).toMatch(/Keeping the elbow ahead of the chest line helps the arm stay sped up/);
    // The side-view caveat comes through in plain words.
    expect(m.details.join(" ")).toMatch(/Filmed from the side/);
  });

  it("never uses verdict words", () => {
    for (const inp of [withArms(96, 92), withArms(78, 60), withArms(78, 60, "low")])
      for (const m of buildReviewMoments(inp)) expect([m.headline, ...m.details, m.narration, ...m.annotations.map((a) => ("label" in a ? a.label : "text" in a ? a.text : ""))].join(" ")).not.toMatch(/\b(good|bad|perfect|correct form)\b/i);
  });

  it("only one flag fired: only its marker", () => {
    const m = pp(withArms(78, 92));
    const texts = m.annotations.filter((a) => a.kind === "marker").map((a) => a.kind === "marker" && a.text);
    expect(texts).toContain("Arm lagging");
    expect(texts).not.toContain("Elbow tucked");
  });
});

describe("hips fire moment", () => {
  const FPS = 240;
  const at = (type: ThrowEventType, frame: number, status: EventStatus = "manual", confidence: DetectedEvent["confidence"] = "high", note = ""): DetectedEvent => ({
    type, status, frame, timeMs: (frame * 1000) / FPS, uncertaintyMs: 500 / FPS, confidence, note, detectorVersion: status === "manual" ? "manual" : "test",
  });
  /** Hand marks at 240 fps, with real intervals and real coaching rules. */
  const hipsInput = (hips: DetectedEvent | null, view: ThrowSetup["view"] = "side", extra: DetectedEvent[] = []): ReviewInput => {
    const marks = [at("plant-foot-contact", 240), at("max-reach-back", 246), at("power-pocket", 262), at("release", 288), ...extra];
    const events = allEvents(Object.fromEntries([...marks, ...(hips ? [hips] : [])].map((e) => [e.type, e])));
    const setup = { ...SETUP, view };
    const measurements = computeIntervalsWithOptions(events, FPS, { view });
    return {
      setup, fps: FPS, events, measurements,
      frames: Array.from({ length: 320 }, (_, i) => ({ frameIndex: i, timeMs: (i * 1000) / FPS, landmarks: null })),
      coaching: runCoaching({ setup, fps: FPS, events, measurements }),
    };
  };
  const hips = (inp: ReviewInput) => byPhase(buildReviewMoments(inp), "hips-fire");

  it("is its own moment on the pelvis-rotation-start frame, between plant and full reach-back", () => {
    const ms = buildReviewMoments(hipsInput(at("pelvis-rotation-start", 243, "estimated", "low")));
    expect(ms.map((m) => m.phase).slice(0, 3)).toEqual(["plant", "hips-fire", "reach-back"]);
    const m = byPhase(ms, "hips-fire");
    expect(m.title).toBe("Hips fire");
    expect(m.frame).toBe(243);
    expect(m.eventType).toBe("pelvis-rotation-start");
    expect(m.eventStatus).toBe("estimated");
    expect(m.annotations).toEqual(
      expect.arrayContaining([{ kind: "segment", from: LM.leftHip, to: LM.rightHip, label: "Hip line", tone: m.flag }]),
    );
  });

  it("shows the hip-timing measurements in plain words, with ± uncertainty", () => {
    const m = hips(hipsInput(at("pelvis-rotation-start", 252)));
    expect(m.measurementIds).toEqual(expect.arrayContaining(["interval-plant-to-pelvis-start", "interval-reach-back-to-pelvis-start", "interval-pelvis-start-to-power-pocket"]));
    expect(m.details).toContain(
      "Hips fired about 50 ms after your plant foot landed (± 3 ms). App target: hips fire from 40 ms before to 40 ms after plant — this throw is just outside the target range (worth a look).",
    );
    expect(m.details).toContain(
      "Hips fired about 25 ms after full reach-back (± 3 ms). App target: hips fire from 50 ms before to 30 ms after full reach-back — this throw is within the app's target range.",
    );
    expect(m.details).toContain(
      "From hips fire to the power pocket: about 42 ms (± 3 ms). App target: hips fire at least 50 ms before the power pocket — this throw is just outside the target range (worth a look).",
    );
    // The card lists the hip-timing bands straight from the ideal-positions table.
    expect(m.details).toEqual(expect.arrayContaining(hipTimingBandLines()));
    expect(hipTimingBandLines()[0]).toBe(
      "App hip timing — Plant → hips fire: target -40 ms to 40 ms; watch -80 ms to 80 ms; outside that = fault (watch / outside edges provisional).",
    );
    expect(hipTimingBandLines()).toHaveLength(4);
    expect(m.narration).toMatch(/50 milliseconds/);
    expect(m.narration).not.toMatch(/\bms\b|±/);
    // The timing no longer appears on the full reach-back card.
    expect(byPhase(buildReviewMoments(hipsInput(at("pelvis-rotation-start", 252))), "reach-back").measurementIds).not.toContain("interval-plant-to-pelvis-start");
  });

  it("a gap within the ± uncertainty reads as 'about the same moment'", () => {
    const m = hips(hipsInput(at("pelvis-rotation-start", 246)));
    expect(m.details.some((d) => d.startsWith("Hips fired at about the same moment as full reach-back (± 3 ms)."))).toBe(true);
  });

  it("carries the hips-early finding (moved here from full reach-back)", () => {
    const ms = buildReviewMoments(hipsInput(at("pelvis-rotation-start", 216)));
    const m = byPhase(ms, "hips-fire");
    expect(m.observationIds).toContain("hips-fire-early");
    expect(m.flag).toBe("worth-a-look");
    expect(m.annotations).toContainEqual({ kind: "marker", landmark: LM.rightHip, text: "Hips early", tone: "worth-a-look" });
    expect(m.details).toContain(
      "Hips fired about 100 ms before your plant foot landed (± 3 ms). App target: hips fire from 40 ms before to 40 ms after plant — this throw is outside the app's watch range.",
    );
    expect(byPhase(ms, "reach-back").observationIds).not.toContain("hips-fire-early");
  });

  it("carries the hips-late finding", () => {
    const m = hips(hipsInput(at("pelvis-rotation-start", 270), "side"));
    expect(m.observationIds).toContain("hips-fire-late");
    expect(m.annotations).toContainEqual({ kind: "marker", landmark: LM.rightHip, text: "Hips late", tone: "worth-a-look" });
  });

  it("side-view estimate: says it's low confidence and that filming from behind is better", () => {
    const text = hips(hipsInput(at("pelvis-rotation-start", 243, "estimated", "low"))).details.join(" ");
    expect(text).toMatch(/From the side this is a rough, low-confidence estimate/);
    expect(text).toMatch(/Filming from behind/);
  });

  it("rear-view estimate: states its confidence in words", () => {
    const text = hips(hipsInput(at("pelvis-rotation-start", 243, "estimated", "moderate"), "rear")).details.join(" ");
    expect(text).toMatch(/medium confidence/);
    expect(text).not.toMatch(/Filming from behind/);
  });

  it("a hand mark says so", () => {
    const m = hips(hipsInput(at("pelvis-rotation-start", 244)));
    expect(m.eventStatus).toBe("manual");
    expect(m.details[0]).toBe("You marked this frame yourself.");
  });

  it("not located from the side: says why in plain words", () => {
    const note = "Not estimated: from this side view the hip line already looked edge-on (narrow) at plant, so its turn can't be seen.";
    const m = hips(hipsInput({ ...at("pelvis-rotation-start", 0, "not-detected", "low", note), frame: null, timeMs: null, detectorVersion: "rotation-width-side-v1" }));
    expect(m.frame).toBeNull();
    expect(m.flag).toBe("unclear");
    expect(m.headline).toBe("We couldn't locate your hips fire from this side view.");
    expect(m.details.join(" ")).toMatch(/already looked edge-on/);
    expect(m.details.join(" ")).toMatch(/Filming from behind/);
    expect(m.details.join(" ")).not.toMatch(/throwing arm/);
  });

  it("side view without a plant: asks for the plant first", () => {
    const base = hipsInput(null);
    const events = base.events.map((e) => (e.type === "plant-foot-contact" ? ev("plant-foot-contact", null) : e));
    const m = hips({ ...base, events });
    expect(m.flag).toBe("not-marked");
    expect(m.headline).toMatch(/mark the plant first/);
  });

  it("not located from behind, and a forehand from the side", () => {
    const rear = hips(hipsInput(null, "rear"));
    expect(rear.flag).toBe("unclear");
    expect(rear.headline).toBe("We couldn't locate your hips fire in this clip.");
    // Forehands from the side are estimated by the turn-angle method now; only the depth-less
    // width fallback (rotation-width-side-v1) is still backhand-only.
    const fallback = { ...at("pelvis-rotation-start", 0, "not-detected", "low", "Not estimated: from the side, hip firing is only estimated for backhands."), frame: null, timeMs: null };
    const fh = hips({ ...hipsInput(fallback), setup: { ...SETUP, style: "forehand" } });
    expect(fh.details.join(" ")).toMatch(/only estimates hips fire for backhands/);
  });

  it("a hand-cleared hips fire says it was cleared", () => {
    const cleared: DetectedEvent = { ...at("pelvis-rotation-start", 0), status: "not-detected", frame: null, timeMs: null };
    expect(hips(hipsInput(cleared)).headline).toBe("You cleared the hips-fire mark.");
  });
});
