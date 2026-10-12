import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../data/db";
import { updateSettings } from "../../data/repositories/settings";
import { makeAnalysis, resetDb } from "../../data/testing/fixtures";
import DashboardPage from "./DashboardPage";

function renderDashboard() {
  const router = createMemoryRouter([{ path: "/", element: <DashboardPage /> }], { initialEntries: ["/"] });
  return render(<RouterProvider router={router} />);
}

beforeEach(resetDb);

describe("DashboardPage", () => {
  it("first visit: explains the workflow and shows an empty state", async () => {
    renderDashboard();
    expect(screen.getByRole("link", { name: "Analyse a throw" })).toHaveAttribute("href", "/analyze");
    expect(screen.getByRole("link", { name: "How to film your throw" })).toHaveAttribute("href", "#filming");
    const steps = screen.getByRole("list", { name: "How it works" });
    expect(steps.querySelectorAll("li")).toHaveLength(6);
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
    expect(await screen.findByText("No analyses yet")).toBeInTheDocument();
    expect(screen.queryByText(/Back up your analyses/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Compare two throws" })).not.toBeInTheDocument();
    expect(screen.getByText(/never uploaded/)).toBeInTheDocument();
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
