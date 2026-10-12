import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useMemo, useState } from "react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { THROW_EVENT_TYPES, type DetectedEvent, type ThrowEventType } from "../../../core/events/types";
import type { ReviewMoment, ThrowPhase } from "../../../core/review/types";
import type { PlaybackController } from "../hooks/usePlayback";
import { ReviewPanel } from "./ReviewPanel";

function ev(type: ThrowEventType, frame: number | null, status: DetectedEvent["status"] = "auto"): DetectedEvent {
  return { type, status: frame === null ? "not-detected" : status, frame, timeMs: frame, uncertaintyMs: 17, confidence: "moderate", note: "", detectorVersion: "t" };
}

function moment(phase: ThrowPhase, frame: number | null, flag: ReviewMoment["flag"] = "nothing-flagged", drillIds: string[] = []): ReviewMoment {
  return {
    id: `moment-${phase}`, phase, title: phase === "plant" ? "Plant" : phase === "release" ? "Release" : phase, frame, eventType: null, eventStatus: null, flag,
    headline: `${phase} headline`, details: [`${phase} detail`], observationIds: [], drillIds, measurementIds: [], annotations: [], narration: phase,
  };
}

const MOMENTS = [
  moment("reach-back", null, "not-marked"),
  moment("plant", 40, "worth-a-look", ["plant-and-freeze"]),
  moment("power-pocket", 46),
  moment("release", 52),
  moment("follow-through", null, "not-marked"),
];

interface Api { setFrame: (f: number) => void; ctl: PlaybackController; setEventCalls: Array<[ThrowEventType, number]> }
let api: Api;
const holder: { current: Api | null; calls: Array<[ThrowEventType, number]> } = { current: null, calls: [] };

const editCalls: string[] = [];

function Harness({ initialEvents, moments = MOMENTS, withEditing = false }: { initialEvents: DetectedEvent[]; moments?: ReviewMoment[]; withEditing?: boolean }) {
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [events, setEvents] = useState(initialEvents);
  const ctl = useMemo<PlaybackController>(
    () => ({
      frame, frameCount: 90, fps: 60, playing, rate, hasVideo: false,
      bindVideo: () => {}, getVideoElement: () => null,
      seek: (f) => setFrame(Math.max(0, Math.min(89, f))),
      step: (d) => { setPlaying(false); setFrame((f) => f + d); },
      play: () => setPlaying(true),
      pause: () => setPlaying(false),
      toggle: () => setPlaying((p) => !p),
      setRate, notifyStopped: () => setPlaying(false), notifyVideoReady: () => {},
    }),
    [frame, playing, rate],
  );
  const setEventCalls = holder.calls;
  useEffect(() => {
    holder.current = { setFrame, ctl, setEventCalls };
    api = holder.current;
  }, [ctl, setEventCalls]);
  return (
    <MemoryRouter>
      <ReviewPanel
        moments={moments}
        events={events}
        controller={ctl}
        fps={60}
        onSetEventFrame={(type, f) => {
          setEventCalls.push([type, f]);
          setEvents((prev) => prev.map((e) => (e.type === type ? { ...e, status: "manual", frame: f } : e)));
        }}
        onClearEvent={withEditing ? (type) => editCalls.push(`clear:${type}`) : undefined}
        onResetEvent={withEditing ? (type) => editCalls.push(`reset:${type}`) : undefined}
        canResetEvent={withEditing ? (type) => type === "plant-foot-contact" : undefined}
      />
    </MemoryRouter>
  );
}

const allEvents = (over: Partial<Record<ThrowEventType, DetectedEvent>>) => THROW_EVENT_TYPES.map((t) => over[t] ?? ev(t, null));

describe("ReviewPanel", () => {
  it("asks for the frame rate when it isn't confirmed", () => {
    const ctl = { frame: 0, frameCount: 1, playing: false, seek: vi.fn(), pause: vi.fn(), step: vi.fn() } as unknown as PlaybackController;
    render(<ReviewPanel moments={MOMENTS} events={[]} controller={ctl} fps={null} onSetEventFrame={vi.fn()} />);
    expect(screen.getByText(/frame rate first/)).toBeInTheDocument();
  });

  it("quick check: jumps to the guessed plant, confirms it, then marks release", () => {
    holder.calls = [];
    render(<Harness initialEvents={allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40), release: ev("release", null) })} />);
    expect(screen.getByText("Quick check · Step 1 of 2")).toBeInTheDocument();
    expect(screen.getByText(/We think your plant foot landed here \(frame 40, medium confidence\)/)).toBeInTheDocument();
    expect(api.ctl.frame).toBe(40);
    fireEvent.click(screen.getByRole("button", { name: "Looks right" }));
    expect(api.setEventCalls).toEqual([["plant-foot-contact", 40]]);

    expect(screen.getByText("Quick check · Step 2 of 2")).toBeInTheDocument();
    expect(screen.getByText(/first frame the disc has clearly left your hand/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nudge forward 1 frame" }));
    fireEvent.click(screen.getByRole("button", { name: "Nudge forward 1 frame" }));
    expect(api.ctl.frame).toBe(42);
    fireEvent.click(screen.getByRole("button", { name: "Use this frame" }));
    expect(api.setEventCalls[1]).toEqual(["release", 42]);
    expect(screen.getByRole("button", { name: /Play review/ })).toBeInTheDocument();
  });

  it("play review pauses at each moment, continues, and ends with a summary", () => {
    holder.calls = [];
    render(<Harness initialEvents={allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual"), release: ev("release", 52, "manual") })} />);
    expect(screen.getByText(/Not shown in the review/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Play review/ }));
    expect(api.ctl.playing).toBe(true);
    expect(api.ctl.rate).toBe(0.25);
    expect(screen.getByText(/next stop: Plant/)).toBeInTheDocument();

    act(() => api.setFrame(41)); // playback passes the plant
    expect(api.ctl.playing).toBe(false);
    expect(api.ctl.frame).toBe(40);
    expect(screen.getByText("Moment 1 of 3")).toBeInTheDocument();
    expect(screen.getByText("plant headline")).toBeInTheDocument();
    expect(screen.getByText("Worth a look")).toBeInTheDocument();
    const cont = screen.getByRole("button", { name: "Continue ▶" });
    expect(document.activeElement).toBe(cont);
    expect(screen.getByRole("link", { name: /freeze/i })).toHaveAttribute("href", "/drills/plant-and-freeze");

    fireEvent.click(cont);
    expect(api.ctl.playing).toBe(true);
    act(() => api.setFrame(46));
    expect(screen.getByText("Moment 2 of 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "◀ Previous moment" }));
    expect(screen.getByText("Moment 1 of 3")).toBeInTheDocument();
    expect(api.ctl.frame).toBe(40);
    fireEvent.click(screen.getByRole("button", { name: "Continue ▶" }));
    act(() => api.setFrame(47));
    fireEvent.click(screen.getByRole("button", { name: "Continue ▶" }));
    act(() => api.setFrame(60));
    expect(screen.getByText("Moment 3 of 3")).toBeInTheDocument();
    expect(api.ctl.frame).toBe(52);
    fireEvent.click(screen.getByRole("button", { name: "Finish ▶" }));
    expect(screen.getByText("1 thing worth a look: Plant.")).toBeInTheDocument();
    expect(screen.getByText("Recommended drills:")).toBeInTheDocument();
  });

  it("pressing play while a card is showing continues the review", () => {
    holder.calls = [];
    render(<Harness initialEvents={allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual"), release: ev("release", 52, "manual") })} />);
    fireEvent.click(screen.getByRole("button", { name: /Play review/ }));
    act(() => api.setFrame(40));
    expect(screen.getByText("Moment 1 of 3")).toBeInTheDocument();
    act(() => api.ctl.toggle());
    expect(screen.getByText(/next stop: power-pocket/)).toBeInTheDocument();
  });

  it("reports a manual pause and can resume", () => {
    holder.calls = [];
    render(<Harness initialEvents={allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual"), release: ev("release", 52, "manual") })} />);
    fireEvent.click(screen.getByRole("button", { name: /Play review/ }));
    act(() => api.setFrame(20));
    act(() => api.ctl.pause());
    expect(screen.getByText(/Review paused/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Resume review/ }));
    expect(api.ctl.playing).toBe(true);
  });

  it("Re-check plant & release is visible before the review starts, and step 2 can go back to step 1", () => {
    holder.calls = [];
    render(<Harness initialEvents={allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40), release: ev("release", null) })} />);
    expect(screen.getByText("Quick check · Step 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Re-check plant & release" })).toBeInTheDocument();
    expect(screen.getByText(/fix any moment later/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Looks right" }));
    expect(screen.getByText("Quick check · Step 2 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "◀ Back to plant" }));
    expect(screen.getByText("Quick check · Step 1 of 2")).toBeInTheDocument();
    expect(screen.getByText(/Your plant is marked at frame 40/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use this frame" }));
    expect(screen.getByText("Quick check · Step 2 of 2")).toBeInTheDocument();
  });

  it("Re-check plant & release stays available once the review is ready", () => {
    holder.calls = [];
    render(<Harness initialEvents={allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual"), release: ev("release", 52, "manual") })} />);
    expect(screen.getByRole("button", { name: /Play review/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Re-check plant & release" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Re-check plant & release" }));
    expect(screen.getByText("Quick check · Step 1 of 2")).toBeInTheDocument();
  });

  it("a moment card can set, reset and clear its own frame", () => {
    holder.calls = [];
    editCalls.length = 0;
    const moments = MOMENTS.map((m) => (m.phase === "plant" ? { ...m, eventType: "plant-foot-contact" as const, eventStatus: "manual" as const } : m));
    render(<Harness withEditing moments={moments} initialEvents={allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual"), release: ev("release", 52, "manual") })} />);
    fireEvent.click(screen.getByRole("button", { name: /Play review/ }));
    act(() => api.setFrame(40));
    expect(screen.getByText("Moment 1 of 3")).toBeInTheDocument();
    expect(screen.getByText("You marked")).toBeInTheDocument();
    act(() => api.setFrame(38));
    fireEvent.click(screen.getByRole("button", { name: "Set Plant to the current frame (38)" }));
    expect(api.setEventCalls).toContainEqual(["plant-foot-contact", 38]);
    fireEvent.click(screen.getByRole("button", { name: "Reset Plant to automatic" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear Plant" }));
    expect(editCalls).toEqual(["reset:plant-foot-contact", "clear:plant-foot-contact"]);
  });

  it("moment cards have only Set when clear/reset handlers are not given", () => {
    holder.calls = [];
    render(<Harness initialEvents={allEvents({ "plant-foot-contact": ev("plant-foot-contact", 40, "manual"), release: ev("release", 52, "manual") })} />);
    fireEvent.click(screen.getByRole("button", { name: /Play review/ }));
    act(() => api.setFrame(40));
    expect(screen.getByRole("button", { name: "Set Plant to the current frame (40)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear Plant" })).toBeNull();
  });
});
