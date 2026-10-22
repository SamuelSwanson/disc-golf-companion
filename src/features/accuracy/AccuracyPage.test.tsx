import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSyntheticThrow } from "../../core/events/testing/syntheticThrow";
import { db } from "../../data/db";
import { MANUAL_DETECTOR_VERSION } from "../../core/events/types";
import { getSettings } from "../../data/repositories/settings";
import { makeAnalysis, resetDb } from "../../data/testing/fixtures";
import type { ReferenceThrowInput } from "../../core/benchmark";
import { saveTrainingItem } from "../../data/training/repository";
import AccuracyPage, { combineLabelledThrows } from "./AccuracyPage";

function renderPage() {
  const router = createMemoryRouter([{ path: "/accuracy", element: <AccuracyPage /> }], { initialEntries: ["/accuracy"] });
  return render(<RouterProvider router={router} />);
}

beforeEach(resetDb);

describe("AccuracyPage", () => {
  it("explains what to do when nothing is labelled", async () => {
    renderPage();
    expect(await screen.findByText(/No labelled throws yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export 0 labelled throws/ })).toBeDisabled();
  });

  it("runs the detectors on labelled throws and shows per-moment and per-throw tables", async () => {
    const clip = makeSyntheticThrow({ fps: 120, pocketArm: true });
    await db.analyses.put(
      makeAnalysis({
        title: "Reference 1",
        fps: 120,
        captureFps: 120,
        frames: clip.frames,
        reference: {
          isReference: true,
          thrower: "Me",
          source: "own",
          labels: { "plant-foot-contact": { frame: clip.truth.plantFrame, confirmedAt: "2026-10-12T00:00:00.000Z" }, release: { frame: clip.truth.releaseFrame, confirmedAt: "2026-10-12T00:00:00.000Z" } },
        },
      }),
    );
    renderPage();
    const table = await screen.findByRole("table", { name: "Accuracy per moment and camera view" });
    expect(table).toHaveTextContent(/Plant-foot contact/);
    expect(screen.getByRole("table", { name: "Errors per throw" })).toHaveTextContent(/Reference 1.*Me.*missed/);
    expect(screen.getByText(/Release is never detected automatically/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export 1 labelled throw$/ })).toBeEnabled();
  });

  it("includes Training mode's batch and shows the training-set count per view", async () => {
    const clip = makeSyntheticThrow({ fps: 120, pocketArm: true, view: "rear" });
    await saveTrainingItem({
      id: "batch-1", title: "Batch throw", thrower: "Friend A", source: "", sourceKind: "friend", createdAt: "2026-10-12T00:00:00.000Z", updatedAt: "2026-10-12T00:00:00.000Z",
      ...clip.setup, playbackFps: 120, captureFps: 120, video: { width: 1920, height: 1080, durationMs: 1500, fingerprint: "fp" }, poseModel: "full",
      frames: clip.frames, labels: { "plant-foot-contact": { frame: clip.truth.plantFrame, confirmedAt: "2026-10-12T00:00:00.000Z" } }, notVisible: [],
      clipName: "x.mp4", throwInClip: 1,
    });
    renderPage();
    expect(await screen.findByText("Training set: 1 throw — rear view 1")).toBeInTheDocument();
    expect(screen.getByText(/on this device: 1 from Training mode, 0/)).toBeInTheDocument();
    expect(await screen.findByRole("table", { name: "Errors per throw" })).toHaveTextContent("Batch throw (training batch)Friend A");
    // The analyses export only covers labelled analyses, not the batch (that is exported from Training).
    expect(screen.getByRole("button", { name: /Export 0 labelled throws/ })).toBeDisabled();
  });

  it("one throw per id: the local batch wins over the shipped copy", () => {
    const t = (id: string, title: string) => ({ id, title, thrower: "", setup: { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" }, playbackFps: 30, captureFps: 30, aspect: null, frames: [], labels: {} }) as ReferenceThrowInput;
    const all = combineLabelledThrows([t("a", "analysis")], [t("s", "batch copy")], [t("s", "shipped copy"), t("z", "shipped")]);
    expect(all.map((x) => [x.input.id, x.origin, x.input.title])).toEqual([["s", "batch", "batch copy"], ["a", "analysis", "analysis"], ["z", "shipped", "shipped"]]);
  });

  it("counts moments fixed in Video Analysis only after opting in, and remembers the choice", async () => {
    const clip = makeSyntheticThrow({ fps: 120, pocketArm: true });
    await db.analyses.put(
      makeAnalysis({
        title: "My throw",
        fps: 120,
        captureFps: 120,
        frames: clip.frames,
        events: [{ type: "plant-foot-contact", status: "manual", frame: clip.truth.plantFrame, timeMs: 0, uncertaintyMs: 4, confidence: "high", note: "Marked by you.", detectorVersion: MANUAL_DETECTOR_VERSION }],
      }),
    );
    renderPage();
    const box = await screen.findByRole("checkbox", { name: /Count moments I fixed in Video Analysis as labels \(1 analysis/ });
    expect(screen.getByText(/No labelled throws yet/)).toBeInTheDocument();
    fireEvent.click(box);
    expect(await screen.findByRole("table", { name: "Errors per throw" })).toHaveTextContent("My throw (fixed moments)");
    expect(screen.getByRole("button", { name: /Export 1 labelled throw$/ })).toBeEnabled();
    await vi.waitFor(async () => expect((await getSettings()).countCorrectionsAsLabels).toBe(true));
  });
});
