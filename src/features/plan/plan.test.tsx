import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { getDrill } from "../../content/drills";
import { db } from "../../data/db";
import { currentPlan, finishPlanDay } from "../../data/repositories/plans";
import { makeGuidedSession, makePlan, resetDb } from "../../data/testing/fixtures";
import type { PlanRecord } from "../../data/types";
import DashboardPage from "../dashboard/DashboardPage";
import { planRecord, startPlanFrom } from "./lib/planRecord";
import DayPage from "./DayPage";
import { MakePlanButton } from "./MakePlanButton";

beforeEach(resetDb);

function renderHome() {
  const router = createMemoryRouter([{ path: "/", element: <DashboardPage /> }], { initialEntries: ["/"] });
  return render(<RouterProvider router={router} />);
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
/** A plan with days 1..n ticked off on earlier days (none today). */
function planDoneThrough(n: number, overrides: Partial<PlanRecord> = {}): PlanRecord {
  const p = makePlan(overrides);
  return { ...p, days: p.days.map((d) => (d.day <= n ? { ...d, completedAt: daysAgo(20 - d.day) } : d)) };
}

describe("Today screen", () => {
  it("without a plan, home leads with the throw test", async () => {
    renderHome();
    expect(await screen.findByRole("link", { name: "Start the throw test" })).toHaveAttribute("href", "/session");
  });

  it("shows the day, the 14-day strip, today's drills and one Start; Mark today done ticks it off", async () => {
    const p = planDoneThrough(3);
    await db.plans.put(p);
    renderHome();
    expect(await screen.findByRole("heading", { name: "Day 4 of 14" })).toBeInTheDocument();
    const strip = screen.getByRole("list", { name: "Your 14 days" });
    const cells = within(strip).getAllByRole("listitem");
    expect(cells).toHaveLength(14);
    expect(cells[2]).toHaveAccessibleName("Day 3: done");
    expect(cells[3]).toHaveAccessibleName("Day 4: today");
    expect(cells[13]).toHaveAccessibleName("Day 14, throw test: to do");
    expect(cells[13]).toHaveTextContent("Test");
    expect(screen.getByText(/Today · 10 min · Slow/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: getDrill("reach-back-line-check")!.name })).toBeInTheDocument();
    expect(screen.getAllByText("5 min · 8 reps")).toHaveLength(2);
    // Start runs the whole day hands-free (issue #57).
    expect(screen.getByRole("link", { name: "Start" })).toHaveAttribute("href", "/day");

    fireEvent.click(screen.getByRole("button", { name: "Mark today done" }));
    expect(await screen.findByRole("heading", { name: "Day 4 done" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Your 14 days" })).getAllByRole("listitem")[3]).toHaveAccessibleName("Day 4: done");
    expect(screen.getByText(/40/)).toHaveTextContent("40 min practised");
    expect((await db.plans.get(p.id))?.days[3]?.completedAt).not.toBeNull();

    // Doing the next day early is allowed, but it isn't the main action.
    fireEvent.click(screen.getByRole("button", { name: "Start day 5 now" }));
    expect(await screen.findByRole("heading", { name: "Day 5 of 14" })).toBeInTheDocument();
  });

  it("day 14: Start goes to the throw test; a test saved after day 13 finishes the plan with before → after", async () => {
    const p = planDoneThrough(13, { startScore: 52 });
    await db.plans.put(p);
    const { unmount } = renderHome();
    expect(await screen.findByRole("heading", { name: "Day 14 of 14" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start" })).toHaveAttribute("href", "/session");
    expect(screen.queryByRole("button", { name: "Mark today done" })).toBeNull();
    unmount();

    const retest = makeGuidedSession({ endedAt: new Date().toISOString(), before: { score: 61, throwScores: [60, 61, 63], spread: 3 } });
    await db.guidedSessions.put(retest);
    renderHome();
    expect(await screen.findByRole("heading", { name: "Plan done" })).toBeInTheDocument();
    expect(screen.getByLabelText("Throw test: 52 before, 61 after")).toBeInTheDocument();
    expect((await db.plans.get(p.id))?.retest).toEqual({ sessionId: retest.id, score: 61 });

    fireEvent.click(screen.getByRole("button", { name: "Make my next plan" }));
    expect(await screen.findByRole("heading", { name: "Day 1 of 14" })).toBeInTheDocument();
    expect((await currentPlan())?.sessionId).toBe(retest.id);
  });
});

describe("Running a plan day (issue #57)", () => {
  function renderApp(initial: string, state?: unknown) {
    const router = createMemoryRouter(
      [
        { path: "/", element: <DashboardPage /> },
        { path: "/day", element: <DayPage /> },
      ],
      { initialEntries: [state ? { pathname: initial, state } : initial] },
    );
    return render(<RouterProvider router={router} />);
  }

  it("Today's Start opens the day and starts it straight away (no camera here, so it says so)", async () => {
    await db.plans.put(planDoneThrough(3));
    renderApp("/");
    fireEvent.click(await screen.findByRole("link", { name: "Start" }));
    // No test throws: the camera starts for the day's drills (jsdom has none).
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This browser can't use the camera");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Today" })).toHaveAttribute("href", "/");
    expect(screen.queryByText(/test throws/i)).toBeNull();
  });

  it("opened directly, it shows the day and one Start", async () => {
    await db.plans.put(planDoneThrough(3));
    renderApp("/day");
    expect(await screen.findByRole("heading", { name: "Day 4 of 14" })).toBeInTheDocument();
    expect(screen.getByText(/2 drills · Slow · about 10 min/)).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(screen.getByText(/Your browser will ask for the camera/)).toBeInTheDocument();
  });

  it("with the throw test next, it says so and leads to the test", async () => {
    await db.plans.put(planDoneThrough(13));
    renderApp("/day");
    expect(await screen.findByRole("heading", { name: "The throw test is next" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start the throw test" })).toHaveAttribute("href", "/session");
    expect(screen.getByRole("link", { name: "Back to Today" })).toHaveAttribute("href", "/");
  });

  it("with no plan, it leads to the throw test", async () => {
    renderApp("/day");
    expect(await screen.findByRole("heading", { name: "No plan yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start the throw test" })).toHaveAttribute("href", "/session");
  });

  it("a day run hands-free is ticked off with its summary; Today then shows the Day-done screen", async () => {
    const p = planDoneThrough(3);
    await db.plans.put(p);
    const summary = { startedAt: new Date().toISOString(), endedAt: new Date().toISOString(), drills: [{ drillId: "reach-back-line-check", reps: 8, target: 8, status: "done" as const }] };
    const next = await finishPlanDay(p.id, 4, summary);
    expect(next?.days[3]).toMatchObject({ summary });
    expect(next?.days[3]?.completedAt).not.toBeNull();
    // Finishing again keeps the first tick.
    const again = await finishPlanDay(p.id, 4, summary, new Date(Date.now() + 60_000));
    expect(again?.days[3]?.completedAt).toBe(next?.days[3]?.completedAt);
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "Day 4 done" })).toBeInTheDocument();
  });

  it("'Start day 5 now' at the end of a day's session shows day 5 on Today", async () => {
    const p = planDoneThrough(3);
    await db.plans.put({ ...p, days: p.days.map((d) => (d.day === 4 ? { ...d, completedAt: new Date().toISOString() } : d)) });
    renderApp("/", { ahead: true });
    expect(await screen.findByRole("heading", { name: "Day 5 of 14" })).toBeInTheDocument();
  });
});

describe("Make my 2-week plan", () => {
  it("writes the plan from the throw test, saves it and goes to Today", async () => {
    const session = makeGuidedSession({ focus: [{ ruleId: "short-reach-back", title: "Reach-back looked short", seenIn: 3, throws: 3 }] });
    const router = createMemoryRouter(
      [
        { path: "/session", element: <MakePlanButton getSession={() => session} /> },
        { path: "/", element: <DashboardPage /> },
      ],
      { initialEntries: ["/session"] },
    );
    render(<RouterProvider router={router} />);
    fireEvent.click(screen.getByRole("button", { name: "Make my 2-week plan" }));
    expect(await screen.findByRole("heading", { name: "Day 1 of 14" })).toBeInTheDocument();
    expect(screen.getByText("Working on: Reach-back looked short")).toBeInTheDocument();
    const plan = await currentPlan();
    expect(plan).toMatchObject({ sessionId: session.id, style: "backhand", startScore: 58, endedAt: null, retest: null });
    expect(plan?.days).toHaveLength(14);
    expect(plan?.days.every((d) => d.completedAt === null)).toBe(true);
  });

  it("making a plan on day 14 finishes the old one with this test as the retest", async () => {
    const old = planDoneThrough(13);
    await db.plans.put(old);
    const session = makeGuidedSession({ before: { score: 70, throwScores: [70], spread: 0 } });
    const next = await startPlanFrom(session);
    expect((await db.plans.get(old.id))?.retest).toEqual({ sessionId: session.id, score: 70 });
    expect((await currentPlan())?.id).toBe(next.id);
  });

  it("making a plan mid-way replaces the running one", async () => {
    const old = planDoneThrough(5);
    await db.plans.put(old);
    await startPlanFrom(makeGuidedSession());
    const stored = await db.plans.get(old.id);
    expect(stored?.endedAt).not.toBeNull();
    expect(stored?.retest).toBeNull();
  });

  it("a plan record has the generator's 14 days, nothing ticked off", () => {
    const r = planRecord(makeGuidedSession({ style: "forehand", focus: [] }), new Date("2026-11-04T10:00:00.000Z"), "p1");
    expect(r).toMatchObject({ id: "p1", createdAt: "2026-11-04T10:00:00.000Z", style: "forehand", fixes: [] });
    expect(r.days.map((d) => d.kind)).toEqual([...Array(13).fill("practice"), "retest"]);
  });
});
