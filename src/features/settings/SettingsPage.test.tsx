import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { createBackup, serializeBackup } from "../../data/backup";
import { db } from "../../data/db";
import { getSettings, updateSettings } from "../../data/repositories/settings";
import { makeAnalysis, resetDb } from "../../data/testing/fixtures";
import SettingsPage from "./SettingsPage";

function renderSettings() {
  const router = createMemoryRouter([{ path: "/settings", element: <SettingsPage /> }], { initialEntries: ["/settings"] });
  return render(<RouterProvider router={router} />);
}

beforeEach(resetDb);

describe("SettingsPage", () => {
  it("renders every section", async () => {
    renderSettings();
    for (const name of ["Appearance", "Defaults", "Pose model", "Where your data lives", "Export a backup", "Import a backup", "Delete all data"]) {
      expect(await screen.findByRole("heading", { name, level: 2 })).toBeInTheDocument();
    }
    expect(screen.getByText(/Safari \(iPhone, iPad and Mac\) may delete it after 7/)).toBeInTheDocument();
    expect(screen.getByText(/Your video files are not stored/)).toBeInTheDocument();
    // jsdom has no storage API: the page must still render with a fallback.
    expect(screen.getAllByText("Not reported").length).toBeGreaterThan(0);
  });

  it("saves default preferences", async () => {
    renderSettings();
    fireEvent.click(await screen.findByRole("radio", { name: "Left-handed" }));
    fireEvent.click(screen.getByRole("radio", { name: "km/h" }));
    await waitFor(async () => {
      const s = await getSettings();
      expect(s.defaultHandedness).toBe("left");
      expect(s.units).toBe("kmh");
    });
  });

  it("requires explicit consent before the heavy model can be chosen", async () => {
    renderSettings();
    const heavy = await screen.findByRole("radio", { name: /Heavy/ });
    expect(heavy).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /allow the app to download the heavy model/ }));
    await waitFor(() => expect(screen.getByRole("radio", { name: /Heavy/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("radio", { name: /Heavy/ }));
    await waitFor(async () => expect((await getSettings()).poseModel).toBe("heavy"));
    expect((await getSettings()).heavyModelConsent).toBe(true);

    // Withdrawing consent switches back to the self-hosted model.
    fireEvent.click(screen.getByRole("checkbox", { name: /allow the app to download the heavy model/ }));
    await waitFor(async () => {
      const s = await getSettings();
      expect(s.heavyModelConsent).toBe(false);
      expect(s.poseModel).toBe("full");
    });
  });

  it("delete-all needs the typed word and then removes everything", async () => {
    await db.analyses.bulkPut([makeAnalysis(), makeAnalysis()]);
    await updateSettings({ units: "kmh" });
    renderSettings();
    const button = await screen.findByRole("button", { name: "Delete everything" });
    expect(button).toBeDisabled();
    const input = screen.getByLabelText(/to confirm/);
    fireEvent.change(input, { target: { value: "delete" } });
    expect(button).toBeDisabled();
    fireEvent.change(input, { target: { value: "DELETE" } });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(await screen.findByText(/All data was deleted from this device \(2 analyses, 0 Live Coach sessions, 0 Guided Sessions, 0 throws\)/)).toBeInTheDocument();
    expect(await db.analyses.count()).toBe(0);
    expect((await getSettings()).units).toBe("mph");
  });

  it("import shows a preview with conflicts before changing anything", async () => {
    const existing = makeAnalysis({ title: "Local version" });
    await db.analyses.put(existing);
    const backup = await createBackup();
    backup.analyses = [{ ...existing, title: "Backup version", updatedAt: "2030-01-01T00:00:00.000Z" }, makeAnalysis({ title: "Brand new" })];
    const file = new File([serializeBackup(backup)], "my-backup.json", { type: "application/json" });

    renderSettings();
    const input = await screen.findByLabelText("Backup file (.json)");
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText(/Preview of “my-backup.json”/)).toBeInTheDocument();
    expect(screen.getByText(/backup is newer/)).toBeInTheDocument();
    expect(await db.analyses.count()).toBe(1); // nothing written yet

    fireEvent.click(screen.getByRole("radio", { name: /Keep both/ }));
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText(/Import from “my-backup.json” finished/)).toBeInTheDocument();
    expect(screen.getByText("1 analysis added")).toBeInTheDocument();
    expect(screen.getByText("1 added as copies")).toBeInTheDocument();
    expect(await db.analyses.count()).toBe(3);
    expect((await db.analyses.get(existing.id))!.title).toBe("Local version");
  });

  it("explains why a bad file can't be imported", async () => {
    renderSettings();
    const input = await screen.findByLabelText("Backup file (.json)");
    fireEvent.change(input, { target: { files: [new File(["not json"], "oops.json")] } });
    expect(await screen.findByText(/This file can't be imported/)).toBeInTheDocument();
    expect(screen.getByText(/not valid JSON/)).toBeInTheDocument();
  });
});
