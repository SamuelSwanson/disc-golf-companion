import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { CoachingResult } from "../../../core/coaching/types";
import type { DetectedEvent } from "../../../core/events/types";
import type { Measurement } from "../../../core/measurements/types";
import type { ReviewMoment } from "../../../core/review/types";
import { completeEvents } from "../lib/events";
import { MeasurementsTable } from "./MeasurementsTable";
import { PhaseStrip } from "./PhaseStrip";
import { SummaryBar } from "./SummaryBar";
import { SummaryTab } from "./SummaryTab";

const plant: DetectedEvent = {
  type: "plant-foot-contact",
  status: "manual",
  frame: 100,
  timeMs: 416,
  uncertaintyMs: 2,
  confidence: "high",
  note: "",
  detectorVersion: "manual",
};

const m = (over: Partial<Measurement>): Measurement => ({
  id: "x",
  label: "X",
  value: 10,
  unit: "deg",
  kind: "measured-2d",
  quality: "high",
  qualityReasons: [],
  methodId: "m",
  view: "side",
  frameRange: [5, 5],
  ...over,
});

describe("PhaseStrip", () => {
  it("falls back to plant/release chips from events and seeks on click", () => {
    const onSeek = vi.fn();
    render(<PhaseStrip moments={[]} events={completeEvents([plant])} frame={0} onSeek={onSeek} />);
    const nav = screen.getByRole("navigation", { name: "Throw phases" });
    const buttons = within(nav).getAllByRole("button");
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAttribute("aria-current", "step");
    expect(buttons[1]).toBeDisabled();
    expect(buttons[1]).toHaveTextContent("Not marked yet");
    fireEvent.click(buttons[0]!);
    expect(onSeek).toHaveBeenCalledWith(100);
  });

  it("shows the five moments with flag text and marks the nearest as active", () => {
    const phases = ["reach-back", "plant", "power-pocket", "release", "follow-through"] as const;
    const moments: ReviewMoment[] = phases.map((phase, i) => ({
      id: phase,
      phase,
      title: phase,
      frame: i === 2 ? null : i * 20,
      eventType: null,
      eventStatus: null,
      flag: i === 1 ? "worth-a-look" : "nothing-flagged",
      headline: "",
      details: [],
      observationIds: [],
      drillIds: [],
      measurementIds: [],
      annotations: [],
      narration: "",
    }));
    const onSeek = vi.fn();
    render(<PhaseStrip moments={moments} events={completeEvents([])} frame={58} onSeek={onSeek} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(5);
    expect(buttons[1]).toHaveTextContent("Worth a look");
    expect(buttons[2]).toBeDisabled();
    expect(buttons[3]).toHaveAttribute("aria-current", "step"); // release at 60
    fireEvent.click(buttons[1]!);
    expect(onSeek).toHaveBeenCalledWith(20);
  });
});

describe("MeasurementsTable", () => {
  const ms = [
    m({ id: "elbow", label: "Elbow angle at release", value: 142 }),
    m({ id: "lean", label: "Torso lean", value: 33, quality: "insufficient", qualityReasons: ["Hip hidden in 6 of 9 frames"] }),
    m({ id: "interval-plant-release", label: "Plant → release", unit: "ms", value: 180 }),
    m({ id: "pose-detection-rate", label: "Pose found", unit: "ratio", value: 0.9, methodId: "quality-detection" }),
  ];

  it("shows posture and quality rows, hides insufficient values and excludes timing intervals", () => {
    render(<MeasurementsTable measurements={ms} onJump={() => {}} />);
    const table = screen.getByRole("table");
    expect(within(table).getByText("142°")).toBeInTheDocument();
    expect(within(table).getByText("90 %")).toBeInTheDocument();
    expect(within(table).queryByText("33°")).toBeNull();
    expect(within(table).queryByText(/Plant → release/)).toBeNull();
    expect(within(table).queryByText("180 ms")).toBeNull();
    expect(within(table).getByRole("columnheader", { name: "Confidence" })).toBeInTheDocument();
  });

  it("expands a row to show the reason, kind and a jump button", () => {
    const onJump = vi.fn();
    render(<MeasurementsTable measurements={ms} onJump={onJump} />);
    const toggle = screen.getByRole("button", { name: /Torso lean/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Not shown — Hip hidden in 6 of 9 frames/)).toBeInTheDocument();
    expect(screen.getByText("Measured (2D)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Jump to frame 5 for Torso lean/ }));
    expect(onJump).toHaveBeenCalledWith(5);
  });
});

describe("MeasurementsTable — targets and bands", () => {
  it("shows share measurements as % of the late pull, each value's band in words and its target, marking provisional ones", () => {
    const ms = [
      m({ id: "shoulder-arm-angle-pull-in-range", label: "Share in range", unit: "ratio", value: 0.82 }),
      m({ id: "elbow-ahead-share-pull", label: "Elbow ahead", unit: "ratio", value: 0.6 }),
      m({ id: "follow-through-sway", label: "Finish sway", unit: "bodyHeights", value: 0.2 }),
      m({ id: "stride-length", label: "Stride", unit: "bodyHeights", value: 0.5, quality: "insufficient" }),
    ];
    render(<MeasurementsTable measurements={ms} onJump={() => {}} style="backhand" />);
    const table = screen.getByRole("table");
    expect(within(table).getByText("82% of the late pull")).toBeInTheDocument();
    expect(within(table).getByText("60% of the late pull")).toBeInTheDocument();
    const rowOf = (name: RegExp) => screen.getByRole("button", { name }).closest("tr")!;
    expect(within(rowOf(/Share in range/)).getByText("On target")).toBeInTheDocument();
    expect(within(rowOf(/Share in range/)).getByText(/App target 80% or more/)).toBeInTheDocument();
    expect(within(rowOf(/Share in range/)).queryByText(/provisional/)).toBeNull(); // the owner's own target
    expect(within(rowOf(/Elbow ahead/)).getByText("Just outside target")).toBeInTheDocument();
    expect(within(rowOf(/Finish sway/)).getByText("Outside watch range")).toBeInTheDocument();
    expect(within(rowOf(/Finish sway/)).getByText(/provisional/)).toBeInTheDocument();
    // A hidden value shows its target but no band.
    expect(within(rowOf(/Stride/)).getByText(/App target 0.4 body heights or more/)).toBeInTheDocument();
    expect(within(rowOf(/Stride/)).queryByText(/On target|Just outside|Outside watch/)).toBeNull();
  });

  it("an expanded row explains all three bands and where the numbers come from", () => {
    render(<MeasurementsTable measurements={[m({ id: "follow-through-sway", label: "Finish sway", unit: "bodyHeights", value: 0.04 })]} onJump={() => {}} style="backhand" />);
    fireEvent.click(screen.getByRole("button", { name: /Finish sway/ }));
    expect(screen.getByText(/What the app aims for:/).closest("p")).toHaveTextContent(/target 0.05 body heights or less; watch 0.1 body heights or less; outside that = fault/);
    expect(screen.getByText(/Provisional — the direction comes from general biomechanics reasoning/)).toBeInTheDocument();
  });
});

describe("SummaryTab", () => {
  it("tells the user what to mark when there are no observations", () => {
    const onOpen = vi.fn();
    render(<SummaryTab coaching={null} onJumpToFrame={() => {}} onOpenMarking={onOpen} />);
    expect(screen.getByText("No priorities yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go to event marking" }));
    expect(onOpen).toHaveBeenCalled();
  });

  it("shows priorities with drill links and a Show me jump; collapses long limitation lists", () => {
    const coaching: CoachingResult = {
      observations: [
        {
          id: "o1",
          ruleId: "r",
          title: "Elbow bent at release",
          explanation: "The elbow looks bent at release. Second sentence with detail.",
          confidence: "possible",
          evidence: [{ kind: "measurement", id: "elbow", summary: "Elbow 120°", frame: 77 }],
        },
      ],
      recommendations: [{ observationId: "o1", drillId: "no-such-drill", why: "Straighten the arm", followUpCheck: "Elbow angle" }],
      limitations: ["A", "B", "C"],
    };
    const onJump = vi.fn();
    render(
      <MemoryRouter>
        <SummaryTab coaching={coaching} onJumpToFrame={onJump} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: /Elbow bent at release/ })).toBeInTheDocument();
    expect(screen.getByText("The elbow looks bent at release.")).toBeInTheDocument();
    expect(screen.getByText("Possible interpretation")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /no-such-drill/ })).toHaveAttribute("href", "/drills/no-such-drill");
    fireEvent.click(screen.getByRole("button", { name: /Show me/ }));
    expect(onJump).toHaveBeenCalledWith(77);
    const limits = screen.getByRole("button", { name: /Couldn't assess \(3\)/ });
    expect(screen.queryByText("C")).toBeNull();
    fireEvent.click(limits);
    expect(screen.getByText("C")).toBeInTheDocument();
  });
});

describe("SummaryBar", () => {
  it("shows the summary line and expands the details on Edit", () => {
    const { rerender } = render(
      <SummaryBar label="Setup summary" items={["throw.mp4", "Backhand"]} expanded={false} onToggle={() => {}}>
        <p>Full form</p>
      </SummaryBar>,
    );
    const bar = screen.getByRole("region", { name: "Setup summary" });
    expect(bar).toHaveTextContent("throw.mp4");
    expect(screen.queryByText("Full form")).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toHaveAttribute("aria-expanded", "false");
    rerender(
      <SummaryBar label="Setup summary" items={["throw.mp4", "Backhand"]} expanded onToggle={() => {}}>
        <p>Full form</p>
      </SummaryBar>,
    );
    expect(screen.getByText("Full form")).toBeInTheDocument();
  });
});
