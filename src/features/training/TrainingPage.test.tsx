import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSyntheticThrow } from "../../core/events/testing/syntheticThrow";
import { db } from "../../data/db";
import { listTrainingItems, saveTrainingItem } from "../../data/training/repository";
import { resetDb } from "../../data/testing/fixtures";
import TrainingPage from "./TrainingPage";

const clip = makeSyntheticThrow({ fps: 30, pocketArm: true });

vi.mock("../../video/poseRunner", () => ({
  readVideoMetadata: vi.fn(async (f: File) => ({
    fileName: f.name, fileSizeBytes: f.size, mimeType: f.type, durationMs: 1500, width: 1920, height: 1080, estimatedFps: 30, fingerprint: `fp-${f.name}`,
  })),
  runPoseEstimation: vi.fn(async () => ({ frames: clip.frames, detectionRate: 1, modelUsed: "full", processingMs: 1 })),
}));

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
beforeEach(async () => {
  await resetDb();
  localStorage.clear();
});

function renderPage() {
  const router = createMemoryRouter([{ path: "/training", element: <TrainingPage /> }], { initialEntries: ["/training"] });
  return render(<RouterProvider router={router} />);
}

const video = (name: string) => new File(["x"], name, { type: "video/mp4" });

describe("TrainingPage", () => {
  it("queues many clips, labels with the keyboard and saves to the training batch only (not history)", async () => {
    renderPage();
    expect(await screen.findByText("0 throws labelled")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Choose videos to label"), { target: { files: [video("b.mp4"), video("a.mp4")] } });
    // Sorted by name; the first clip is analysed and ready to label.
    expect(await screen.findByLabelText("Moments to label", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("a.mp4", { selector: "h2" })).toBeInTheDocument();

    // Plant: Enter confirms the current frame (the app's guess was pre-placed).
    act(() => void fireEvent.keyDown(window, { key: "Enter" }));
    // Hips fire: can't see it.
    act(() => void fireEvent.keyDown(window, { key: "x" }));
    expect(screen.getByText("Can't see it")).toBeInTheDocument();
    // Save & next clip (Shift+Enter).
    act(() => void fireEvent.keyDown(window, { key: "Enter", shiftKey: true }));

    await waitFor(async () => expect(await listTrainingItems()).toHaveLength(1));
    const [saved] = await listTrainingItems();
    expect(saved!.labels["plant-foot-contact"]).toBeDefined();
    expect(saved!.notVisible).toEqual(["pelvis-rotation-start"]);
    expect(saved!.clipName).toBe("a.mp4");
    expect(await db.analyses.count()).toBe(0);
    expect(await screen.findByText("1 throw labelled — side view 1", { selector: "p" })).toBeInTheDocument();
    // On to the next clip.
    await waitFor(() => expect(screen.getByText("b.mp4", { selector: "h2" })).toBeInTheDocument());
    await screen.findByLabelText("Moments to label", {}, { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "Skip clip" }));
    expect(await screen.findByText(/All clips in the list are done/)).toBeInTheDocument();
  });

  it("won't save a clip with nothing confirmed", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Choose videos to label"), { target: { files: [video("c.mp4")] } });
    fireEvent.click(await screen.findByRole("button", { name: "Save & next clip" }));
    expect(await screen.findByText(/Nothing confirmed yet/)).toBeInTheDocument();
    expect(await listTrainingItems()).toHaveLength(0);
  });

  it("the batch can be reviewed: fix labels and delete", async () => {
    await saveTrainingItem({
      id: "t1", title: "Old clip", thrower: "Me", source: "Own clip", sourceKind: "own", createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z",
      style: "backhand", handedness: "right", view: "rear", targetDirection: "away-from-camera", playbackFps: 30, captureFps: 30,
      video: { width: 1920, height: 1080, durationMs: 1500, fingerprint: "fp" }, poseModel: "full", frames: clip.frames,
      labels: { "plant-foot-contact": { frame: 10, confirmedAt: "2026-10-01T00:00:00.000Z" } }, notVisible: [], clipName: "old.mp4", throwInClip: 1,
    });
    renderPage();
    expect(await screen.findByText("1 throw labelled — rear view 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fix labels of Old clip" }));
    expect(screen.getByText(/skeleton replay/)).toBeInTheDocument();
    // Plant is done, so hips fire is picked; mark it can't-see and save.
    fireEvent.click(screen.getByRole("button", { name: "Can't see it (X)" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(async () => expect((await listTrainingItems())[0]!.notVisible).toEqual(["pelvis-rotation-start"]));
    const fixed = (await listTrainingItems())[0]!;
    expect(fixed.labels["plant-foot-contact"]!.confirmedAt).toBe("2026-10-01T00:00:00.000Z");
    expect(fixed.title).toBe("Old clip");

    fireEvent.click(await screen.findByRole("button", { name: "Delete Old clip" }));
    fireEvent.click(screen.getByRole("button", { name: "Really delete Old clip" }));
    await waitFor(async () => expect(await listTrainingItems()).toHaveLength(0));
  });

  it("offers the download when the browser can't save into a folder", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: "Download training file" })).toBeDisabled();
    expect(screen.getByText(/needs Chrome or Edge on a computer/)).toBeInTheDocument();
  });
});
