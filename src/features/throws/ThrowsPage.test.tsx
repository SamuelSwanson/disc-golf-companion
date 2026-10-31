import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../data/db";
import { updateSettings } from "../../data/repositories/settings";
import { makeThrow, resetDb } from "../../data/testing/fixtures";
import ThrowsPage from "./ThrowsPage";

const TECHDISC_CSV = [
  "id,time,timeSeconds,speedMph,speedKmh,advanceRatio,spinRpm,launchAngle,noseAngle,hyzerAngle,wobbleAngle,distanceFeet,distanceMeters,throwType,primaryThrowType,tags,notes",
  '1778166000,"5/7/2026, 11:00:00 AM EDT",1778166000,45.00,72.42,30.00,800.0,8.00,-1.00,6.00,5.00,200.00,60.96,Hyzer,Backhand,,',
  '1778166060,"5/7/2026, 11:01:00 AM EDT",1778166060,47.00,75.64,29.00,820.0,9.00,0.50,4.00,3.00,210.00,64.01,Flat,Backhand,,',
  "",
].join("\r\n");

function renderThrows() {
  const router = createMemoryRouter([{ path: "/throws", element: <ThrowsPage /> }], { initialEntries: ["/throws"] });
  return render(<RouterProvider router={router} />);
}

function chooseFile(text: string, name: string) {
  fireEvent.change(screen.getAllByLabelText("Import CSV")[0]!, { target: { files: [new File([text], name, { type: "text/csv" })] } });
}

beforeEach(resetDb);

describe("ThrowsPage", () => {
  it("explains itself when empty, with the not-affiliated note", async () => {
    renderThrows();
    expect(await screen.findByRole("heading", { name: "No throws yet", level: 2 })).toBeInTheDocument();
    expect(screen.getByText(/haven't confirmed the exact menu path/)).toBeInTheDocument();
    expect(screen.getByText(/never uploaded/)).toBeInTheDocument();
    expect(screen.getByText(/isn't affiliated with or endorsed by TechDisc/)).toBeInTheDocument();
  });

  it("imports a TechDisc CSV after a preview, and a second import finds them already imported", async () => {
    renderThrows();
    await screen.findByRole("heading", { name: "No throws yet" });
    chooseFile(TECHDISC_CSV, "techdisc.csv");
    expect(await screen.findByText("Recognised as a TechDisc export.")).toBeInTheDocument();
    expect(await db.throws.count()).toBe(0); // nothing saved before confirming
    fireEvent.click(screen.getByRole("button", { name: "Import 2 throws" }));

    expect(await screen.findByRole("heading", { name: "Summary" })).toBeInTheDocument();
    expect(await db.throws.count()).toBe(2);
    expect(screen.getByText("46.0 mph")).toBeInTheDocument(); // average speed
    expect(screen.getAllByText("47.0 mph").length).toBeGreaterThan(0); // best speed and the row

    chooseFile(TECHDISC_CSV, "techdisc.csv");
    const preview = await screen.findByText(/already imported/);
    expect(preview.textContent).toMatch(/0 new · 2 already imported · 0 rows skipped/);
    expect(screen.getByRole("button", { name: "Nothing new to import" })).toBeDisabled();
  });

  it("asks which column is which for an unknown CSV", async () => {
    renderThrows();
    await screen.findByRole("heading", { name: "No throws yet" });
    chooseFile("When,Velocity,Spin\n2026-05-07T15:00:00Z,45,800\n2026-05-07T15:01:00Z,46,\nnot a date,1,1\n", "sheet.csv");
    expect(await screen.findByRole("heading", { name: "Which column is which?" })).toBeInTheDocument();
    // Guessed from the names: When and Spin. Speed must be picked by hand.
    expect(screen.getByLabelText("When the throw happened")).toHaveValue("0");
    expect(screen.getByLabelText("Spin (rpm)")).toHaveValue("2");
    fireEvent.change(screen.getByLabelText("Speed"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Speed is in"), { target: { value: "kmh" } });
    fireEvent.click(screen.getByRole("button", { name: "Check these columns" }));

    expect(await screen.findByText("Read with the columns you picked.")).toBeInTheDocument();
    expect(screen.getByText(/1 row: no readable date or time \(line 4\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import 2 throws" }));
    await waitFor(async () => expect(await db.throws.count()).toBe(2));
    const stored = await db.throws.orderBy("thrownAt").first();
    expect(stored?.source).toBe("csv");
    expect(stored?.metrics.speedMps).toBeCloseTo(12.5, 6); // 45 km/h
  });

  it("shows units from Settings, filters by style and deletes a throw and an import", async () => {
    await updateSettings({ units: "kmh" });
    const now = Date.now();
    await db.throws.bulkPut([
      makeThrow({ thrownAt: new Date(now - 60_000).toISOString(), metrics: { speedMps: 20 } }),
      makeThrow({ thrownAt: new Date(now - 120_000).toISOString(), style: "forehand", styleRaw: "Forehand", metrics: { speedMps: 25 }, importInfo: null }),
    ]);
    renderThrows();
    const bestSpeed = async () => within((await screen.findByText("Best speed")).closest("div")!);
    expect((await bestSpeed()).getByText("90.0 km/h")).toBeInTheDocument(); // best of both
    const styleGroup = within(screen.getByRole("group", { name: "Style" }));
    fireEvent.click(styleGroup.getByRole("radio", { name: "Backhand" }));
    expect((await bestSpeed()).getByText("72.0 km/h")).toBeInTheDocument();

    fireEvent.click(styleGroup.getByRole("radio", { name: "All" }));
    // Newest first, so the first row is the backhand.
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete the throw from/ })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(async () => expect(await db.throws.count()).toBe(1));
    expect((await db.throws.toArray())[0]!.style).toBe("forehand");
  });

  it("deletes everything from one import", async () => {
    await db.throws.bulkPut([makeThrow(), makeThrow()]);
    renderThrows();
    fireEvent.click(await screen.findByRole("button", { name: "Delete these 2 throws" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByRole("heading", { name: "No throws yet" })).toBeInTheDocument();
    expect(await db.throws.count()).toBe(0);
  });
});
