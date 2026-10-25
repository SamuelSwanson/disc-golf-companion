import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import DrillsPage from "./DrillsPage";
import DrillDetailPage from "./DrillDetailPage";
import { RecommendationList } from "./RecommendationList";
import { filterDrills, groupByStage, groupByThrow, EMPTY_FILTERS } from "./filterDrills";
import { ALL_DRILLS } from "../../content/drills";
import { DRILL_STAGES, DRILL_STAGE_LABELS, SKILL_LEVELS } from "../../content/schema";
import { hiddenObservationsLimitation } from "../../core/coaching/engine";
import type { CoachingResult } from "../../core/coaching/types";

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/drills" element={<DrillsPage />} />
        <Route path="/drills/:id" element={<DrillDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("filterDrills", () => {
  it("returns everything with empty filters", () => {
    expect(filterDrills(ALL_DRILLS, EMPTY_FILTERS)).toHaveLength(ALL_DRILLS.length);
  });
  it("filters by style, level, topic, measurement and search words", () => {
    const fh = filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, style: "forehand" });
    expect(fh.every((d) => d.styles.includes("forehand"))).toBe(true);
    const adv = filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, skillLevel: "advanced" });
    expect(adv.length).toBeGreaterThan(0);
    expect(adv.every((d) => d.skillLevel === "advanced")).toBe(true);
    const drift = filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, measurementId: "plant-foot-drift" });
    expect(drift.map((d) => d.id)).toContain("plant-and-freeze");
    const film = filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, topic: "filming" });
    expect(film.map((d) => d.id)).toEqual(["filming-setup"]);
    expect(filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, query: "PLANT foot" }).length).toBeGreaterThan(0);
    expect(filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, query: "zzzz" })).toEqual([]);
  });
  it("filters by stage, alone and combined with other filters", () => {
    const one = filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, stage: "one-step" });
    expect(one.length).toBeGreaterThan(0);
    expect(one.every((d) => d.stage === "one-step")).toBe(true);
    expect(one.map((d) => d.id)).toContain("one-step-brace");
    const fhStandstill = filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, stage: "standstill", style: "forehand" });
    expect(fhStandstill.every((d) => d.stage === "standstill" && d.styles.includes("forehand"))).toBe(true);
    // The stage label is searchable too.
    expect(filterDrills(ALL_DRILLS, { ...EMPTY_FILTERS, query: "run-up" }).map((d) => d.id)).toContain("approach-speed-ramp");
  });
});

describe("groupByStage", () => {
  it("lists every stage in progression order and leaves out the filming guide", () => {
    const groups = groupByStage(ALL_DRILLS);
    expect(groups.map((g) => g.stage)).toEqual([...DRILL_STAGES]);
    for (const g of groups) expect(g.drills.every((d) => d.stage === g.stage)).toBe(true);
    const all = groups.flatMap((g) => g.drills.map((d) => d.id));
    expect(all).not.toContain("filming-setup");
    expect(all).toHaveLength(ALL_DRILLS.length - 1);
  });
  it("orders beginner drills first within a stage, and keeps empty stages", () => {
    for (const g of groupByStage(ALL_DRILLS)) {
      const levels = g.drills.map((d) => SKILL_LEVELS.indexOf(d.skillLevel));
      expect(levels).toEqual([...levels].sort((a, b) => a - b));
    }
    const onlyRunUp = groupByStage(ALL_DRILLS.filter((d) => d.stage === "run-up"));
    expect(onlyRunUp.map((g) => g.drills.length > 0)).toEqual([false, false, false, true]);
  });
});

describe("DrillsPage", () => {
  it("lists drills and filters with the search box", () => {
    at("/drills");
    expect(screen.getByRole("heading", { level: 1, name: "Drills" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(`${ALL_DRILLS.length} of ${ALL_DRILLS.length}`);
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "extension snaps" } });
    expect(screen.getByRole("status")).toHaveTextContent(`1 of ${ALL_DRILLS.length}`);
    expect(screen.getByRole("link", { name: /Towel Extension Snaps/ })).toHaveAttribute("href", "/drills/towel-extension-snaps");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("status")).toHaveTextContent(`${ALL_DRILLS.length} of`);
  });

  it("filters by skill level select", () => {
    at("/drills");
    fireEvent.change(screen.getByLabelText("Skill level"), { target: { value: "advanced" } });
    const n = ALL_DRILLS.filter((d) => d.skillLevel === "advanced").length;
    expect(screen.getByRole("status")).toHaveTextContent(`${n} of`);
  });

  it("filters by stage select and shows the stage on cards", () => {
    at("/drills");
    fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "run-up" } });
    const n = ALL_DRILLS.filter((d) => d.stage === "run-up").length;
    expect(screen.getByRole("status")).toHaveTextContent(`${n} of`);
    expect(screen.getAllByText("Stage: X-step / run-up")).toHaveLength(n);
  });

  it("Progression tab groups drills by stage, top to bottom", () => {
    at("/drills");
    fireEvent.click(screen.getByRole("tab", { name: "Progression" }));
    expect(screen.getByText(/Start at the top\. Move down a stage when the drill feels easy/)).toBeInTheDocument();
    const stages = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent?.trim());
    expect(stages).toEqual(DRILL_STAGES.map((st, i) => `${i + 1} ${DRILL_STAGE_LABELS[st]}`));
    const runUp = screen.getByRole("heading", { level: 2, name: /X-step \/ run-up/ }).closest("li")!;
    expect(within(runUp).getByRole("link", { name: /Approach Speed Ramp/ })).toBeInTheDocument();
    expect(within(runUp).queryByRole("link", { name: /Standstill Distance Ladder/ })).toBeNull();
    // Filters apply here too; an emptied stage says so.
    fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "standstill" } });
    expect(screen.getAllByText("No drills at this stage match your filters.")).toHaveLength(3);
  });
});

describe("drills by throw and workouts", () => {
  it("By throw (the first tab) shows backhand, forehand and both, without workouts", () => {
    at("/drills");
    expect(screen.getByRole("tab", { name: "By throw", selected: true })).toBeInTheDocument();
    const fh = screen.getByRole("heading", { level: 2, name: "Forehand" }).closest("section")!;
    expect(within(fh).getByRole("link", { name: /Forehand Rocker Throws/ })).toBeInTheDocument();
    expect(within(fh).queryByRole("link", { name: /Towel Extension Snaps/ })).toBeNull();
    const bh = screen.getByRole("heading", { level: 2, name: "Backhand" }).closest("section")!;
    expect(within(bh).getByRole("link", { name: /Backhand Shadow Swings/ })).toBeInTheDocument();
    const both = screen.getByRole("heading", { level: 2, name: "Both throws" }).closest("section")!;
    expect(within(both).queryByRole("link", { name: /Reverse Lunges/ })).toBeNull();
  });

  it("Workouts tab lists the bodyweight workouts; the equipment filter narrows them", () => {
    at("/drills");
    fireEvent.click(screen.getByRole("tab", { name: "Workouts" }));
    const none = screen.getByRole("heading", { level: 2, name: "No equipment" }).closest("section")!;
    for (const name of [/Reverse Lunges/, /Push-Up Plus/, /Lateral Bounds/]) expect(within(none).getByRole("link", { name })).toBeInTheDocument();
    // The band drill teaches the elbow position, so it sits with the technique drills.
    fireEvent.change(screen.getByLabelText("Equipment"), { target: { value: "band" } });
    expect(screen.queryByRole("link", { name: /Reverse Lunges/ })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "By throw" }));
    expect(screen.getByRole("link", { name: /Elbow-Up Band Pulls/ })).toBeInTheDocument();
  });

  it("groupByThrow puts each technique drill in exactly one group", () => {
    const groups = groupByThrow(ALL_DRILLS);
    const ids = groups.flatMap((g) => g.drills.map((d) => d.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(groups.find((g) => g.group === "forehand")!.drills.every((d) => d.styles.join() === "forehand")).toBe(true);
  });
});

describe("DrillDetailPage", () => {
  it("shows all main sections, origin badge, safety and evidence note", () => {
    at("/drills/pocket-pause-throws");
    expect(screen.getByRole("heading", { level: 1, name: "Pocket-Pause Throws" })).toBeInTheDocument();
    for (const h of ["Setup", "Steps", "Common mistakes", "What to observe", "Follow-up test", "Related third-party resources"]) {
      expect(screen.getByRole("heading", { name: h })).toBeInTheDocument();
    }
    expect(screen.getByText(/Origin: app-original/)).toBeInTheDocument();
    expect(screen.getByText("Stage: Standstill")).toBeInTheDocument();
    expect(screen.getByText(/Stop if you feel pain/)).toBeInTheDocument();
    expect(screen.getByText(/not scientifically validated/)).toBeInTheDocument();
    const ext = screen.getByRole("link", { name: /Correct Backhand Timing/ });
    expect(ext).toHaveAttribute("target", "_blank");
    expect(ext).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("handles unknown ids", () => {
    at("/drills/does-not-exist");
    expect(screen.getByRole("heading", { name: "Drill not found" })).toBeInTheDocument();
  });
});

describe("RecommendationList", () => {
  const result: CoachingResult & { additionalObservationCount: number } = {
    observations: [
      {
        id: "plant-foot-slide",
        ruleId: "plant-foot-slide",
        title: "Plant foot moved after landing",
        explanation: "Your plant foot moved about 0.12 body heights.",
        confidence: "supported",
        evidence: [
          { kind: "measurement", id: "plant-foot-drift", summary: "Plant-foot drift: 0.12 body heights (high quality)", frame: 41 },
          { kind: "event", id: "release", summary: "Release: frame 52", frame: null },
        ],
      },
    ],
    recommendations: [{ observationId: "plant-foot-slide", drillId: "plant-and-freeze", why: "Practise a still plant.", followUpCheck: "Film 5 throws." }],
    limitations: ["Release not marked.", hiddenObservationsLimitation(3)],
    additionalObservationCount: 3,
  };

  it("renders observation, badge, evidence with jump-to-frame, drills and limitations", () => {
    const onJump = vi.fn();
    render(
      <MemoryRouter>
        <RecommendationList result={result} onJumpToFrame={onJump} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Plant foot moved after landing" })).toBeInTheDocument();
    expect(screen.getByText("Supported by your data")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Go to frame 41/ }));
    expect(onJump).toHaveBeenCalledWith(41);
    expect(screen.getAllByRole("button")).toHaveLength(1); // null frame → no button
    expect(screen.getByRole("link", { name: "Plant-and-Freeze" })).toHaveAttribute("href", "/drills/plant-and-freeze");
    expect(screen.getByText(/3 more observations not shown/)).toBeInTheDocument();
    const notes = screen.getByText(/can’t tell you/).parentElement!;
    expect(within(notes).getAllByRole("listitem")).toHaveLength(1); // hidden-count line not duplicated
  });

  it("shows frame text without a callback, and an empty state", () => {
    render(
      <MemoryRouter>
        <RecommendationList result={result} showLimitations={false} />
      </MemoryRouter>,
    );
    expect(screen.getByText("(frame 41)")).toBeInTheDocument();
    expect(screen.queryByText(/can’t tell you/)).toBeNull();
  });

  it("renders an empty result", () => {
    render(
      <MemoryRouter>
        <RecommendationList result={{ observations: [], recommendations: [], limitations: ["No usable measurements."] }} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/No observations for this clip/)).toBeInTheDocument();
    expect(screen.getByText("No usable measurements.")).toBeInTheDocument();
  });
});
