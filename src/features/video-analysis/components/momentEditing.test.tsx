import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useMemo, useReducer, useState } from "react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { makeSyntheticThrow } from "../../../core/events/testing/syntheticThrow";
import type { DetectedEvent, ThrowEventType } from "../../../core/events/types";
import { buildReviewMoments } from "../../../core/review/build";
import type { ReviewMoment } from "../../../core/review/types";
import { analysisReducer, hasAutoAlternative, initialAnalysisState, type AnalysisState } from "../lib/analysisState";
import { completeEvents } from "../lib/events";
import type { MomentEditing } from "./MomentEditControls";
import { MomentsTab } from "./MomentsTab";
import { PhaseStrip } from "./PhaseStrip";

const clip = makeSyntheticThrow();

function loadedState(): AnalysisState {
  let s = analysisReducer(initialAnalysisState(clip.setup), { type: "setFps", fps: clip.fps });
  s = analysisReducer(s, { type: "setPoseResult", frames: clip.frames, modelUsed: "full", aspect: clip.aspect });
  return analysisReducer(s, { type: "setEventFrame", eventType: "release", frame: clip.truth.releaseFrame });
}

const holder: { state: AnalysisState | null; setFrame: ((f: number) => void) | null } = { state: null, setFrame: null };

/** Real reducer + real review build, like AnalysisWorkspace, without the video player. */
function Harness({ initial, tab = false }: { initial: AnalysisState; tab?: boolean }) {
  const [state, dispatch] = useReducer(analysisReducer, initial);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    holder.state = state;
    holder.setFrame = setFrame;
  }, [state]);
  const moments = useMemo<ReviewMoment[]>(
    () =>
      buildReviewMoments({ setup: state.setup, fps: state.fps!, frames: state.frames, events: state.events, measurements: state.measurements, coaching: state.coaching }),
    [state],
  );
  const editing: MomentEditing = {
    currentFrame: frame,
    canEdit: true,
    events: state.events,
    onSet: (eventType, f) => dispatch({ type: "setEventFrame", eventType, frame: f }),
    onClear: (eventType) => dispatch({ type: "clearEvent", eventType }),
    onReset: (eventType) => dispatch({ type: "resetEvent", eventType }),
    canReset: (t) => hasAutoAlternative(state, t),
  };
  return (
    <MemoryRouter>
      {tab ? (
        <MomentsTab moments={moments} onJumpToFrame={() => {}} editing={editing} />
      ) : (
        <PhaseStrip moments={moments} events={state.events} frame={frame} onSeek={setFrame} editing={editing} />
      )}
    </MemoryRouter>
  );
}

const ev = (t: ThrowEventType) => holder.state!.events.find((e) => e.type === t)!;
const rbFrame = () => holder.state!.measurements.find((m) => m.id === "reach-back-wrist-distance")!.frameRange![0];

describe("PhaseStrip — adjust any moment", () => {
  it("each chip shows its status; Set / Reset / Clear go through the reducer and everything recomputes", () => {
    render(<Harness initial={loadedState()} />);
    const nav = screen.getByRole("navigation", { name: "Throw phases" });
    const rbChip = () => within(nav).getByRole("button", { name: /^Full reach-back:/ });
    expect(rbChip()).toHaveTextContent("Estimated");
    const autoFrame = ev("max-reach-back").frame as number;

    const mark = clip.truth.plantFrame - 12;
    act(() => holder.setFrame!(mark));
    fireEvent.click(within(nav).getByRole("button", { name: "Adjust Full reach-back" }));
    expect(within(nav).getByRole("button", { name: "Adjust Full reach-back" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("button", { name: "Reset Full reach-back to automatic" })).toBeNull(); // nothing to reset yet
    fireEvent.click(screen.getByRole("button", { name: `Set Full reach-back to the current frame (${mark})` }));

    expect(ev("max-reach-back")).toMatchObject({ status: "manual", frame: mark });
    expect(rbFrame()).toBe(mark); // measurement recomputed at the hand-marked frame
    expect(rbChip()).toHaveTextContent("You marked");
    expect(rbChip()).toHaveAccessibleName(new RegExp(`go to frame ${mark}$`));

    fireEvent.click(within(nav).getByRole("button", { name: "Adjust Full reach-back" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset Full reach-back to automatic" }));
    expect(ev("max-reach-back")).toMatchObject({ status: "estimated", frame: autoFrame });
    expect(rbChip()).toHaveTextContent("Estimated");

    fireEvent.click(within(nav).getByRole("button", { name: "Adjust Plant" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear Plant" }));
    expect(ev("plant-foot-contact")).toMatchObject({ status: "not-detected", frame: null });
    const plantChip = within(nav).getByRole("button", { name: /^Plant:/ });
    expect(plantChip).toHaveTextContent("Not marked");
    expect(plantChip).toBeDisabled();
    // A moment without a frame can still be adjusted.
    fireEvent.click(within(nav).getByRole("button", { name: "Adjust Plant" }));
    expect(screen.getByRole("button", { name: "Reset Plant to automatic" })).toBeInTheDocument();
  });

  // Changed when the dedicated "power-pocket" event was added: it used to edit "arm-acceleration".
  it("power pocket edits the power-pocket event", () => {
    render(<Harness initial={loadedState()} />);
    act(() => holder.setFrame!(clip.truth.plantFrame + 5));
    fireEvent.click(screen.getByRole("button", { name: "Adjust Power pocket" }));
    expect(screen.queryByText(/Edits “Upper-arm acceleration”/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Set Power pocket to the current frame/ }));
    expect(ev("power-pocket")).toMatchObject({ status: "manual", frame: clip.truth.plantFrame + 5 });
    expect(ev("arm-acceleration").status).not.toBe("manual");
  });

  it("hips fire has its own chip that marks, resets and clears the pelvis-rotation-start event", () => {
    render(<Harness initial={loadedState()} />);
    const nav = screen.getByRole("navigation", { name: "Throw phases" });
    expect(within(nav).getByRole("button", { name: /^Hips fire:/ })).toBeInTheDocument();
    const f = clip.truth.plantFrame + 1;
    act(() => holder.setFrame!(f));
    fireEvent.click(within(nav).getByRole("button", { name: "Adjust Hips fire" }));
    fireEvent.click(screen.getByRole("button", { name: `Set Hips fire to the current frame (${f})` }));
    expect(ev("pelvis-rotation-start")).toMatchObject({ status: "manual", frame: f });
    expect(within(nav).getByRole("button", { name: /^Hips fire:/ })).toHaveTextContent("You marked");
    // Hip timing is recomputed from the hand mark.
    expect(holder.state!.measurements.find((m) => m.id === "interval-plant-to-pelvis-start")!.value).not.toBeNull();
    fireEvent.click(within(nav).getByRole("button", { name: "Adjust Hips fire" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear Hips fire" }));
    expect(ev("pelvis-rotation-start")).toMatchObject({ status: "not-detected", frame: null });
  });

  it("shows chips in the order they happened in the video", () => {
    const m = (phase: ReviewMoment["phase"], frame: number | null): ReviewMoment => ({
      id: phase,
      phase,
      title: phase,
      frame,
      eventType: null,
      eventStatus: frame === null ? null : "auto",
      flag: frame === null ? "not-marked" : "nothing-flagged",
      headline: "",
      details: [],
      observationIds: [],
      drillIds: [],
      measurementIds: [],
      annotations: [],
      narration: "",
    });
    render(
      <PhaseStrip
        moments={[m("plant", 50), m("hips-fire", 44), m("reach-back", 40), m("power-pocket", null), m("release", 70), m("follow-through", 80)]}
        events={completeEvents([])}
        frame={0}
        onSeek={vi.fn()}
      />,
    );
    const labels = within(screen.getByRole("navigation", { name: "Throw phases" }))
      .getAllByRole("button")
      .map((b) => b.querySelector("span")!.textContent);
    // Actual frames win over the default order (here hips fire came before plant).
    expect(labels).toEqual(["Full reach-back", "Hips fire", "Plant", "Power pocket", "Release", "Follow-through"]);
  });

  it("has no Adjust controls without editing", () => {
    const plant: DetectedEvent = { type: "plant-foot-contact", status: "manual", frame: 10, timeMs: 1, uncertaintyMs: 1, confidence: "high", note: "", detectorVersion: "manual" };
    render(<PhaseStrip moments={[]} events={completeEvents([plant])} frame={0} onSeek={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /^Adjust/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Plant:/ })).toHaveTextContent("You marked · frame 10");
  });
});

describe("MomentsTab — adjust from the row", () => {
  it("Set and Clear from an expanded moment", () => {
    render(<Harness initial={loadedState()} tab />);
    fireEvent.click(screen.getByRole("button", { name: /^Release/ }));
    const f = clip.truth.releaseFrame + 2;
    act(() => holder.setFrame!(f));
    fireEvent.click(screen.getByRole("button", { name: `Set Release to the current frame (${f})` }));
    expect(ev("release")).toMatchObject({ status: "manual", frame: f });
    fireEvent.click(screen.getByRole("button", { name: "Clear Release" }));
    expect(ev("release").frame).toBeNull();
    expect(screen.getByRole("button", { name: /^Release/ })).toHaveTextContent("Not marked");
  });
});
