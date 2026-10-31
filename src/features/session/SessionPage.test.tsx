import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import SessionPage from "./SessionPage";

describe("Guided Session page", () => {
  it("shows the intro with everything worked out automatically and a Start button", () => {
    render(
      <MemoryRouter>
        <SessionPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Guided Session" })).toBeInTheDocument();
    expect(screen.getByText("Hand, style and camera angle are worked out from you automatically.")).toBeInTheDocument();
    expect(screen.getByText(/side-on to it, or with your back to it/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();

    // The pickers are tucked away; picking the rear view sets it and changes the placement advice.
    fireEvent.click(screen.getByText("Set them myself"));
    fireEvent.click(screen.getByRole("button", { name: "Back to the phone" }));
    expect(screen.getByText(/with your back to it, facing your target\. Throw into a net/)).toBeInTheDocument();
    expect(screen.getByText(/the camera angle is as you set it/)).toBeInTheDocument();

    // Picking a hand makes that a choice too; one button hands everything back to the coach.
    fireEvent.click(screen.getByRole("button", { name: "Left" }));
    expect(screen.getByText("Hand, style and camera angle are as you set them.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Work them all out for me again" }));
    expect(screen.getByText("Hand, style and camera angle are worked out from you automatically.")).toBeInTheDocument();
  });
});
