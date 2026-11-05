import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../data/db";
import { makeGuidedSession, makePlan, resetDb } from "../../data/testing/fixtures";
import MePage from "../me/MePage";
import ProgressPage from "./ProgressPage";

beforeEach(resetDb);

const renderAt = (path: string, element: React.ReactNode) =>
  render(<RouterProvider router={createMemoryRouter([{ path, element }], { initialEntries: [path] })} />);

describe("Progress", () => {
  it("without a plan, points to the throw test", async () => {
    renderAt("/progress", <ProgressPage />);
    expect(await screen.findByRole("heading", { name: "Nothing here yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start the throw test" })).toHaveAttribute("href", "/session");
  });

  it("lists plans with days done and before → after, then the session history", async () => {
    const done = makePlan({ createdAt: "2026-10-01T10:00:00.000Z", startScore: 50, endedAt: "2026-10-15T10:00:00.000Z", retest: { sessionId: null, score: 63 } });
    done.days = done.days.map((d) => ({ ...d, completedAt: "2026-10-10T10:00:00.000Z" }));
    const running = makePlan({ createdAt: "2026-11-01T10:00:00.000Z" });
    running.days[0]!.completedAt = "2026-11-01T18:00:00.000Z";
    await db.plans.bulkPut([done, running]);
    await db.guidedSessions.put(makeGuidedSession());
    renderAt("/progress", <ProgressPage />);
    const plans = await screen.findByRole("region", { name: "Your plans" });
    expect(within(plans).getByText(/Running · .* · 1 of 13 practice days done/)).toBeInTheDocument();
    expect(within(plans).getByText("Throw test: 50 → 63")).toBeInTheDocument();
    expect(within(plans).getAllByRole("list", { name: "Your 14 days" })).toHaveLength(2);
    expect(await screen.findByRole("heading", { name: "Your recent sessions" })).toBeInTheDocument();
  });
});

describe("Me", () => {
  it("gathers settings and the other tools", () => {
    renderAt("/me", <MePage />);
    for (const [name, href] of [
      ["Guided Session", "/session"],
      ["Video Analysis", "/analyze"],
      ["Drills", "/drills"],
      ["Settings & data", "/settings"],
      ["Labels & Accuracy", "/accuracy"],
    ])
      expect(screen.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("href", href);
  });
});
