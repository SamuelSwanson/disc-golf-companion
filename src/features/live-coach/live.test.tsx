import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FRAMING_TEXT, viewFraming } from "../../core/live";
import { MemoryRouter, Route, Routes } from "react-router";
import LiveCoachPage from "./LiveCoachPage";
import LiveSessionPage from "./LiveSessionPage";
import DrillDetailPage from "../drills/DrillDetailPage";
import { ALL_DRILLS } from "../../content/drills";
import { SummaryView } from "./components/SummaryView";

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/live" element={<LiveCoachPage />} />
        <Route path="/live/:id" element={<LiveSessionPage />} />
        <Route path="/drills/:id" element={<DrillDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const liveDrills = ALL_DRILLS.filter((d) => d.live);
/** A drill without a live script (scripts are being added, so pick one at run time). */
const plainDrill = ALL_DRILLS.find((d) => !d.live);

describe("Live Coach pages", () => {
  it("there are at least three live drills, including a workout", () => {
    expect(liveDrills.length).toBeGreaterThanOrEqual(3);
    expect(liveDrills.some((d) => d.live!.repType === "workout-rep")).toBe(true);
  });

  it("lists every live drill with a coach link and the safety line", () => {
    at("/live");
    expect(screen.getByRole("heading", { level: 1, name: "Live Coach" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Coach me live/ })).toHaveLength(liveDrills.length);
    expect(screen.getByText(/out of the disc's line/)).toBeInTheDocument();
  });

  it("drill detail shows 'Coach me live' only for drills with a script", () => {
    const { unmount } = at(`/drills/${liveDrills[0]!.id}`);
    expect(screen.getByRole("link", { name: "Coach me live" })).toHaveAttribute("href", `/live/${liveDrills[0]!.id}`);
    unmount();
    if (!plainDrill) return; // every drill is scripted: nothing to check
    at(`/drills/${plainDrill.id}`);
    expect(screen.queryByRole("link", { name: "Coach me live" })).toBeNull();
  });

  it("session intro explains views, checks, limits and has a start button", async () => {
    const d = liveDrills[0]!;
    at(`/live/${d.id}`);
    expect(await screen.findByRole("button", { name: /Start camera/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Camera views/ })).toBeInTheDocument();
    expect(screen.getByText(/Limits:/)).toBeInTheDocument();
    for (const c of d.live!.checks) expect(screen.getAllByText(c.label, { exact: false }).length).toBeGreaterThan(0);
  });

  it("unknown live drill shows a friendly message", () => {
    // An unknown id, and (if there is one) a real drill without a script.
    const { unmount } = at("/live/no-such-drill");
    expect(screen.getByRole("heading", { name: /No live script/ })).toBeInTheDocument();
    unmount();
    if (!plainDrill) return;
    at(`/live/${plainDrill.id}`);
    expect(screen.getByRole("heading", { name: /No live script/ })).toBeInTheDocument();
  });

  it("summary screen shows reps, pass rates, the main fault and a next drill", () => {
    render(
      <MemoryRouter>
        <SummaryView
          saved="saved"
          onAgain={() => undefined}
          summary={{
            drillId: "x",
            startedAt: "a",
            endedAt: "b",
            totalReps: 6,
            views: [{ view: "rear", reps: 6, target: 6 }],
            checks: [{ id: "c", label: "Plant foot across the line", judged: 5, passed: 3, close: 1, failed: 1, unknown: 1, passRate: 0.6 }],
            mostCommonFault: { id: "c", label: "Plant foot across the line", count: 1 },
            suggestedDrillId: "closed-plant-step-throughs",
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("6 reps")).toBeInTheDocument();
    expect(screen.getByText("3 of 5 (60%)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Closed-Plant Step-Throughs" })).toBeInTheDocument();
    expect(screen.getByText(/Saved to your history/)).toBeInTheDocument();
  });

  it("a coached-sequence drill lists the calls and offers slow / medium / game speed", async () => {
    const d = liveDrills.find((x) => x.live!.repType === "sequence")!;
    at(`/live/${d.id}`);
    expect(await screen.findByRole("heading", { name: /calls each step/ })).toBeInTheDocument();
    for (const st of d.live!.sequence!.steps) expect(screen.getByText(`“${st.cue}”`)).toBeInTheDocument();
    for (const name of ["Slow", "Medium", "Game speed"]) expect(screen.getByRole("button", { name })).toBeInTheDocument();
    const framing = FRAMING_TEXT[viewFraming(d.live!.views[0]!)].show.toLowerCase();
    expect(screen.getAllByText(new RegExp(framing.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")).length).toBeGreaterThan(0);
  });

  it("a coached-sequence drill has a 'Free reps' switch that hides the tempo and is remembered per drill", async () => {
    window.localStorage.clear();
    const d = liveDrills.find((x) => x.live!.repType === "sequence")!;
    const { unmount } = at(`/live/${d.id}`);
    const sw = await screen.findByRole("switch", { name: /Free reps/ });
    expect(sw).not.toBeChecked();
    fireEvent.click(sw);
    expect(screen.getByRole("switch", { name: /Free reps/ })).toBeChecked();
    expect(screen.queryByRole("button", { name: "Game speed" })).toBeNull();
    expect(screen.getByRole("heading", { name: /without calling them/ })).toBeInTheDocument();
    unmount();
    at(`/live/${d.id}`);
    expect(await screen.findByRole("switch", { name: /Free reps/ })).toBeChecked();
    window.localStorage.clear();
  });

  it("drills that aren't coached sequences have no 'Free reps' switch", async () => {
    const d = liveDrills.find((x) => x.live!.repType !== "sequence")!;
    at(`/live/${d.id}`);
    await screen.findByRole("button", { name: /Start camera/ });
    expect(screen.queryByRole("switch", { name: /Free reps/ })).toBeNull();
  });
});
