import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { makeSyntheticThrow } from "../../../core/events/testing/syntheticThrow";
import { IDEAL_RANGES, type IdealKey } from "../../../core/measurements/idealRanges";
import { drillsForRange } from "../../../core/session/keyPositions";
import type { ScoreItem } from "../../../core/session/score";
import { getDrill } from "../../../content/drills";
import type { TestThrow } from "../lib/controller";
import { KeyPositionsCard } from "./KeyPositionsCard";

const item = (key: IdealKey, value: number): ScoreItem => {
  const r = IDEAL_RANGES[key];
  return { key, view: "side", label: r.label, phase: r.phase, measurementId: r.measurementIds[0]!, value, unit: r.unit, verdict: "target", points: 1, weight: 1 };
};

/** A side-view test throw: the synthetic clip's poses, its plant and release marked, and the given values. */
function testThrow(attempt: number, values: Partial<Record<IdealKey, number>>): TestThrow {
  const clip = makeSyntheticThrow({ fps: 30 });
  const ev = (type: "plant-foot-contact" | "release", frame: number) => ({ type, status: "auto" as const, frame, timeMs: 0, uncertaintyMs: 17, confidence: "high" as const, note: "", detectorVersion: "test" });
  return {
    attempt,
    view: "side",
    posed: { frames: clip.frames, fps: clip.fps, detectionRate: 1 },
    measured: {
      setup: clip.setup,
      events: [ev("plant-foot-contact", clip.truth.plantFrame), ev("release", clip.truth.releaseFrame)],
      measurements: [],
      coaching: null,
      score: { score: 60, items: (Object.entries(values) as [IdealKey, number][]).map(([k, v]) => item(k, v)) },
      whip: { version: "whip-v1", links: [], order: null, speedUp: null, brake: null, score: null, cue: null, notes: [] },
      errors: [],
    },
    guess: null,
    viewGuess: null,
    manual: false,
  };
}

function show(throws: TestThrow[]) {
  render(
    <MemoryRouter>
      <KeyPositionsCard throws={throws} aspect={16 / 9} />
    </MemoryRouter>,
  );
}

describe("KeyPositionsCard", () => {
  it("opens on the main fix, with its figure, rows and a drill link", () => {
    show([testThrow(0, { "plant-knee-at-plant": 150, "torso-lean-at-plant": -5, "elbow-at-release": 120 }), testThrow(1, { "plant-knee-at-plant": 150, "elbow-at-release": 125 })]);
    expect(screen.getByRole("heading", { name: "Your angles" })).toBeInTheDocument();
    expect(screen.getByText(/Main fix:/)).toHaveTextContent("Main fix: arm at release (arm straight through), 123°, aim 155° or more.");
    const chips = within(screen.getByRole("group", { name: "Key positions" })).getAllByRole("button");
    expect(chips.map((c) => c.getAttribute("aria-label"))).toEqual(["Reach-back", "Plant: On target", "Power pocket", "Release: Fix", "Finish"]);
    expect(screen.getByRole("button", { name: "Release: Fix" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: "Your pose at release" })).toBeInTheDocument();
    expect(screen.getByText("Release · Side view, throw 1")).toBeInTheDocument();
    expect(screen.getByText("Fix")).toBeInTheDocument();
    const drill = getDrill(drillsForRange("elbow-at-release", "backhand")[0]!)!;
    expect(screen.getByRole("link", { name: drill.name })).toHaveAttribute("href", `/drills/${drill.id}`);
  });

  it("switches position with the chips", () => {
    show([testThrow(0, { "plant-knee-at-plant": 150, "torso-lean-at-plant": -5 })]);
    expect(screen.getByText("Every angle the app could judge is on target.")).toBeInTheDocument();
    expect(screen.getByText("aim 130–175°")).toBeInTheDocument();
    expect(screen.getByText("5° back")).toBeInTheDocument();
    expect(screen.getAllByText("On target")).toHaveLength(2);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reach-back" }));
    expect(screen.getByText("The app has no angle target for this moment yet.")).toBeInTheDocument();
    expect(screen.getByText("No clear picture of this moment in your test throws.")).toBeInTheDocument();
  });

  it("shows nothing without throws", () => {
    const { container } = render(
      <MemoryRouter>
        <KeyPositionsCard throws={[]} aspect={1} />
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("marks rows whose aim is only proposed, and never makes them the main fix", () => {
    const t = testThrow(0, { "plant-knee-at-plant": 150 });
    const m = (id: string, value: number) => ({ id, label: id, value, unit: "deg" as const, kind: "measured-2d" as const, quality: "moderate" as const, qualityReasons: [], methodId: "test", view: "side" as const, frameRange: [5, 5] as [number, number] });
    t.measured.measurements = [m("elbow-angle-at-reach-back", 100), m("plant-knee-angle-at-finish", 160)];
    show([t]);
    expect(screen.getByText(/Main fix:|Every angle/)).toHaveTextContent(
      "Every angle with an approved aim is on target. Some angles are off their proposed aims (early, not yet in your score).",
    );
    fireEvent.click(screen.getByRole("button", { name: "Reach-back: Fix" }));
    expect(screen.getByText("Arm long at the back")).toBeInTheDocument();
    expect(screen.getByText("· proposed aim", { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Finish: On target" }));
    expect(screen.getByText("Front leg posted")).toBeInTheDocument();
  });
});
