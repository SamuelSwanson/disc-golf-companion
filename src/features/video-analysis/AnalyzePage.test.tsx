import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { saveAnalysis } from "../../data/repositories/analyses";
import type { VideoAnalysisRecord } from "../../data/types";
import AnalysisDetailPage from "./AnalysisDetailPage";
import AnalyzePage from "./AnalyzePage";
import ComparePage from "./ComparePage";

vi.mock("../../video/poseRunner", () => ({
  readVideoMetadata: vi.fn(async (f: File) => ({
    fileName: f.name, fileSizeBytes: f.size, mimeType: f.type, durationMs: 2000, width: 1920, height: 1080, estimatedFps: 30, fingerprint: "fp",
  })),
  runPoseEstimation: vi.fn(async () => {
    throw new Error("runPoseEstimation not implemented yet");
  }),
}));

beforeAll(() => {
  // jsdom has no canvas implementation.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/analyze", element: <AnalyzePage /> },
      { path: "/analyze/:id", element: <AnalysisDetailPage /> },
      { path: "/compare", element: <ComparePage /> },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

const record = (id: string, title: string): VideoAnalysisRecord => ({
  id,
  createdAt: new Date(2026, 0, 1).toISOString(),
  updatedAt: new Date(2026, 0, 1).toISOString(),
  title,
  setup: { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" },
  video: { fileName: "throw.mp4", fileSizeBytes: 1000, mimeType: "video/mp4", durationMs: 2000, width: 1920, height: 1080, estimatedFps: 240, fingerprint: "fp" },
  fps: 240,
  frames: [],
  modelUsed: null,
  events: [
    { type: "plant-foot-contact", status: "manual", frame: 100, timeMs: 416.7, uncertaintyMs: 2.08, confidence: "high", note: "Marked by you.", detectorVersion: "manual" },
  ],
  measurements: [],
  notes: "",
  thumbnail: null,
  isSample: false,
});

describe("AnalyzePage", () => {
  it("renders the recording guide, file picker and saved list", async () => {
    renderAt("/analyze");
    expect(screen.getByRole("heading", { name: "Video analysis" })).toBeInTheDocument();
    expect(screen.getByText(/Recording guide/)).toBeInTheDocument();
    expect(screen.getByLabelText("Choose a video")).toHaveAttribute("accept", "video/mp4,video/quicktime,video/webm");
    expect(screen.getAllByText(/never uploaded/).length).toBeGreaterThan(0);
    expect(await screen.findByRole("heading", { name: "Saved analyses" })).toBeInTheDocument();
  });

  it("rejects non-video files", () => {
    renderAt("/analyze");
    const input = screen.getByLabelText("Choose a video");
    fireEvent.change(input, { target: { files: [new File(["x"], "notes.txt", { type: "text/plain" })] } });
    expect(screen.getByRole("alert")).toHaveTextContent(/isn't a supported video/);
  });
});

describe("AnalysisDetailPage", () => {
  it("opens a saved analysis in skeleton-only mode and marks an event", async () => {
    await saveAnalysis(record("detail-1", "My throw"));
    renderAt("/analyze/detail-1");
    expect(await screen.findByRole("heading", { name: "My throw" })).toBeInTheDocument();
    expect(screen.getByText(/Skeleton replay/)).toBeInTheDocument();
    expect(screen.getByText("Attach video file")).toBeInTheDocument();
    // Video-first layout: phase strip (fallback chips from events), tabs with Summary selected.
    const phases = screen.getByRole("navigation", { name: "Throw phases" });
    expect(phases).toHaveTextContent("Plant");
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
    // Phase chip seeks to the plant frame.
    fireEvent.click(within(phases).getByRole("button", { name: /go to frame 100/ }));
    expect(screen.getAllByText(/Frame 100 \//).length).toBeGreaterThan(0);
    for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole("button", { name: "Back 10 frames" }));
    expect(screen.getAllByText(/Frame 10 \//).length).toBeGreaterThan(0);
    // Event marking lives in the Advanced tab, with the tempo bar and timing intervals.
    fireEvent.click(screen.getByRole("tab", { name: "Advanced" }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("figure", { name: "Throw tempo" })).toBeInTheDocument();
    expect(within(panel).getByRole("heading", { name: "Timing intervals" })).toBeInTheDocument();
    const setButtons = within(panel).getAllByRole("button", { name: /Set to current frame \(10\)/ });
    fireEvent.click(setButtons[1]!); // release (second key event)
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  });

  it("shows an in-page delete confirmation", async () => {
    await saveAnalysis(record("detail-2", "Delete me"));
    renderAt("/analyze/detail-2");
    fireEvent.click(await screen.findByRole("button", { name: /Delete this analysis/ }));
    expect(screen.getByRole("button", { name: "Yes, delete" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Yes, delete" })).toBeNull();
  });
});

describe("ComparePage", () => {
  it("compares two analyses from query params", async () => {
    await saveAnalysis(record("cmp-a", "Throw one"));
    await saveAnalysis(record("cmp-b", "Throw two"));
    renderAt("/compare?a=cmp-a&b=cmp-b");
    expect(await screen.findByRole("heading", { name: "Synchronise" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Align" }));
    expect(screen.getAllByText(/Frame 100 \//)).toHaveLength(2);
  });
});

describe("AnalyzePage new-analysis flow", () => {
  it("file → confirm fps → pose fails gracefully → manual marking still works", async () => {
    renderAt("/analyze");
    const input = screen.getByLabelText("Choose a video");
    fireEvent.change(input, { target: { files: [new File(["x"], "throw.mp4", { type: "video/mp4" })] } });
    expect(await screen.findByText(/Confirm the frame rate the clip was recorded at/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "240 fps" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm 240 fps" }));
    expect(screen.getAllByText(/Timing analysis enabled/).length).toBeGreaterThan(0);
    // Setup steps collapse into a one-line summary bar once fps is confirmed.
    const summary = screen.getByRole("region", { name: "Setup summary" });
    expect(summary).toHaveTextContent(/throw.mp4.*Backhand.*Right hand.*Side view.*240 fps/);
    expect(screen.queryByText(/Confirm the frame rate the clip was recorded at/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "2. Throw setup" })).toBeNull();
    const edit = within(summary).getByRole("button", { name: "Edit setup" });
    fireEvent.click(edit);
    expect(edit).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "2. Throw setup" })).toBeInTheDocument();
    fireEvent.click(edit);
    expect(screen.queryByRole("heading", { name: "2. Throw setup" })).toBeNull();
    expect(screen.getByText(/Skeleton replay/)).toBeInTheDocument(); // no object URLs in jsdom
    // Pose button stays visible (not collapsed) until pose is done.
    fireEvent.click(screen.getByRole("button", { name: "Analyse movement" }));
    expect(await screen.findByText(/can still/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Forward 1 frame" }));
    fireEvent.click(screen.getByRole("tab", { name: "Advanced" }));
    fireEvent.click(within(screen.getByRole("tabpanel")).getAllByRole("button", { name: /Set to current frame \(1\)/ })[0]!);
    expect(screen.getAllByText("Manual").length).toBeGreaterThan(0);
    // Measurements tab never lists timing intervals.
    fireEvent.click(screen.getByRole("tab", { name: "Measurements" }));
    expect(screen.getByRole("tabpanel")).not.toHaveTextContent(/→/);
    // Compact save bar under the tabs.
    expect(screen.getByRole("button", { name: "Save analysis" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Save" })).toBeInTheDocument();
  });
});
