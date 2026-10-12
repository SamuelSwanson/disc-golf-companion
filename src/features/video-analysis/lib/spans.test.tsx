import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DetectedEvent, ThrowEventType } from "../../../core/events/types";
import type { Measurement } from "../../../core/measurements/types";
import { TempoBar } from "../components/TempoBar";
import { Timeline } from "../components/Timeline";
import { spanItems, tempoSpans, timelineSpans } from "./spans";
import { tempoLayout } from "./tempo";

function m(id: string, value: number | null, frameRange: [number, number] | null, unit: Measurement["unit"] = "ms", quality: Measurement["quality"] = "high"): Measurement {
  return { id, label: id, value, unit, kind: "measured-2d", quality, qualityReasons: [], methodId: "x", view: "side", frameRange };
}

function ev(type: ThrowEventType, frame: number, fps = 100): DetectedEvent {
  return { type, status: "manual", frame, timeMs: (frame * 1000) / fps, uncertaintyMs: 5, confidence: "high", note: "", detectorVersion: "manual" };
}

const HOLD = m("reach-back-hold-time", 90, [42, 50]);
const DRIFT = m("plant-foot-drift", 0.02, [40, 70], "bodyHeights");

describe("spanItems", () => {
  it("keeps only catalog span measurements with a multi-frame range and a usable value", () => {
    const items = spanItems(
      [
        HOLD,
        DRIFT,
        m("interval-plant-to-release", 300, [40, 70]), // not a span in the catalog
        m("reach-back-hold-time", 90, [45, 45]), // duplicate id is ignored anyway
        m("elbow-angle-at-release", 150, [70, 70], "deg"),
      ],
      100,
    );
    expect(items.map((i) => i.id)).toEqual(["plant-foot-drift", "reach-back-hold-time"]);
    const hold = items.find((i) => i.id === "reach-back-hold-time")!;
    expect(hold.label).toBe("Reach-back hold ~90 ms");
    expect(hold.title).toMatch(/frames 42–50/);
    expect(items.find((i) => i.id === "plant-foot-drift")!.ms).toBeCloseTo(310, 6);
    expect(spanItems([m("reach-back-hold-time", null, [42, 50], "ms", "insufficient")])).toEqual([]);
  });
});

describe("timelineSpans", () => {
  it("covers the first frame's left edge to the last frame's right edge, with lanes for overlaps", () => {
    const placed = timelineSpans(spanItems([HOLD, DRIFT], 100), 100);
    const hold = placed.find((p) => p.id === "reach-back-hold-time")!;
    expect(hold.leftPct).toBeCloseTo(42, 6);
    expect(hold.widthPct).toBeCloseTo(9, 6);
    expect(new Set(placed.map((p) => p.lane))).toEqual(new Set([0, 1]));
    expect(timelineSpans(spanItems([HOLD]), 0)).toEqual([]);
  });
});

describe("tempo spans", () => {
  it("places spans on the tempo bar by time and clips to the bar", () => {
    const layout = tempoLayout([ev("plant-foot-contact", 40), ev("release", 70)], { measurements: [HOLD], fps: 100 })!;
    expect(layout.spans).toHaveLength(1);
    expect(layout.spans[0]!.leftPct).toBeCloseTo((2 / 30) * 100, 6);
    expect(layout.spans[0]!.widthPct).toBeCloseTo((8 / 30) * 100, 6);
    expect(tempoLayout([ev("plant-foot-contact", 40), ev("release", 70)])!.spans).toEqual([]);
    const clipped = tempoSpans(spanItems([m("reach-back-hold-time", 90, [30, 45])]), 400, 700, (f) => f * 10);
    expect(clipped[0]!.leftPct).toBe(0);
    expect(tempoSpans(spanItems([m("reach-back-hold-time", 90, [80, 90])]), 400, 700, (f) => f * 10)).toEqual([]);
  });
});

describe("span rendering", () => {
  it("Timeline draws a labelled span that seeks to its start", () => {
    const onSeek = vi.fn();
    render(<Timeline frameCount={100} frame={0} onSeek={onSeek} events={[]} frames={[]} measurements={[HOLD]} fps={100} />);
    const b = screen.getByRole("button", { name: /Time the throwing hand stays near full reach-back: frames 42–50/ });
    expect(b).toHaveTextContent("Reach-back hold ~90 ms");
    fireEvent.click(b);
    expect(onSeek).toHaveBeenCalledWith(42);
    expect(screen.getByText(/shaded = a measured span of frames/)).toBeInTheDocument();
  });

  it("TempoBar draws the span too", () => {
    const onJump = vi.fn();
    render(<TempoBar events={[ev("plant-foot-contact", 40), ev("release", 70)]} onJump={onJump} measurements={[HOLD]} fps={100} />);
    fireEvent.click(screen.getByRole("button", { name: /near full reach-back.*go to frame 42/ }));
    expect(onJump).toHaveBeenCalledWith(42);
  });
});
