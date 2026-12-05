import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import NetPage from "./NetPage";

describe("NetPage", () => {
  it("explains the setup, offers both modes, and starts with one button", () => {
    render(<NetPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Net accuracy" })).toBeInTheDocument();
    expect(screen.getByText(/Nothing is recorded or uploaded/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "One target" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Game" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Start the camera" })).toBeInTheDocument();
  });

  it("says why when the camera can't open, and lets the person try again", async () => {
    render(<NetPage />);
    fireEvent.click(screen.getByRole("button", { name: "Start the camera" }));
    // jsdom has no camera, so the page shows a plain camera message instead of a frozen screen.
    expect(await screen.findByText(/camera/i, { selector: "div" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Start the camera" })).toBeEnabled();
  });
});
