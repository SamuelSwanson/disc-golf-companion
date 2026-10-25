import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import SessionPage from "./SessionPage";

describe("Guided Session page", () => {
  it("shows the intro with the player choices and a Start button", () => {
    render(
      <MemoryRouter>
        <SessionPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Guided Session" })).toBeInTheDocument();
    expect(screen.getByLabelText("Work out my hand and style from my throws")).toBeChecked();
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    // Picking the rear view changes the placement advice.
    fireEvent.click(screen.getByRole("button", { name: "Back to the phone" }));
    expect(screen.getByText(/with your back to it/)).toBeInTheDocument();
  });
});
