import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../data/db";
import { updateSettings } from "../../data/repositories/settings";
import { makeAnalysis, makeLiveSession, resetDb } from "../../data/testing/fixtures";
import { ALL_DRILLS } from "../../content/drills";
import DrillDetailPage from "../drills/DrillDetailPage";
import ProgressPage from "../progress/ProgressPage";
import DashboardPage from "./DashboardPage";

function renderAt(path: string, element: React.ReactNode) {
  const router = createMemoryRouter([{ path, element }], { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}
const renderDashboard = () => renderAt("/", <DashboardPage />);

beforeEach(resetDb);

describe("DashboardPage (no plan running)", () => {
  it("first run: one line on what this is, then one main action, the throw test", async () => {
    renderDashboard();
    expect(await screen.findByRole("heading", { level: 1, name: "A better throw in 10 minutes a day" })).toBeInTheDocument();
    expect(screen.getByText("Test your throw, get a 2-week plan, test again.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start the throw test" })).toHaveAttribute("href", "/session");
    expect(screen.getByText(/Nothing is recorded or uploaded/)).toBeInTheDocument();
    // Nothing else competes with it on a first run.
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByText("Recent analyses")).toBeNull();
    expect(screen.queryByText(/Back up your analyses/)).toBeNull();
  });

  it("lists recent analyses, offers compare, and reminds about backups", async () => {
    const a = makeAnalysis({ title: "Morning field session", isSample: true });
    const b = makeAnalysis({ title: "Rear view check", setup: { style: "forehand", handedness: "left", view: "rear", targetDirection: "away-from-camera" } });
    await db.analyses.bulkPut([a, b]);
    renderDashboard();

    const link = await screen.findByRole("link", { name: /Morning field session/ });
    expect(link).toHaveAttribute("href", `/analyze/${a.id}`);
    expect(screen.getByRole("link", { name: /Rear view check/ })).toHaveTextContent(/Forehand.*Left hand.*Rear view/);
    expect(screen.getByText("Sample")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Compare two throws" })).toHaveAttribute("href", "/compare");
    expect(screen.getByText(/Back up your analyses/)).toBeInTheDocument();
    expect(screen.getByText(/haven't made a backup yet/)).toBeInTheDocument();
    // The throw test is still the main action.
    expect(screen.getByRole("link", { name: "Start the throw test" })).toBeInTheDocument();
  });

  it("hides the backup reminder after a recent backup", async () => {
    await db.analyses.put(makeAnalysis({ title: "Only throw" }));
    await updateSettings({ lastBackupAt: new Date().toISOString() });
    renderDashboard();
    await screen.findByRole("link", { name: /Only throw/ });
    expect(screen.queryByText(/Back up your analyses/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Compare two throws" })).not.toBeInTheDocument();
  });
});

describe("Live Coach history", () => {
  it("Progress lists recent live sessions with pass rates; the drill page shows the trend", async () => {
    const drill = ALL_DRILLS.find((d) => d.live)!;
    const check = (rate: number) => [{ id: "c1", label: "Elbow ahead of chest line", judged: 10, passed: rate * 10, close: 0, failed: 10 - rate * 10, unknown: 0, passRate: rate }];
    await db.liveSessions.bulkPut([
      makeLiveSession({ drillId: drill.id, endedAt: "2026-10-01T10:00:00.000Z", checks: check(0.5) }),
      makeLiveSession({ drillId: drill.id, endedAt: "2026-10-03T10:00:00.000Z", checks: check(0.9), freeReps: true, tempo: null, mostCommonFault: null }),
    ]);
    const { unmount } = renderAt("/progress", <ProgressPage />);
    expect(await screen.findByRole("heading", { name: "Recent Live Coach sessions" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: drill.name })[0]).toHaveAttribute("href", `/drills/${drill.id}#live-history`);
    expect(screen.getByText(/Elbow ahead of chest line: 90%/)).toBeInTheDocument();
    expect(screen.getByText(/Free reps/)).toBeInTheDocument();
    unmount();

    const router = createMemoryRouter([{ path: "/drills/:id", element: <DrillDetailPage /> }], { initialEntries: [`/drills/${drill.id}`] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole("heading", { name: "Your Live Coach history" })).toBeInTheDocument();
    const row = (await screen.findByText("50% → 90%")).closest("tr")!;
    expect(row).toHaveTextContent("Elbow ahead of chest line");
    expect(row).toHaveTextContent("Improving");
  });

  it("Progress shows no live section before any session is saved", async () => {
    renderAt("/progress", <ProgressPage />);
    await screen.findByRole("heading", { name: "Progress" });
    expect(screen.queryByText("Recent Live Coach sessions")).toBeNull();
  });
});
