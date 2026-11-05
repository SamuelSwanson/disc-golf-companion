import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { startProblem } from "./components/StartStatus";
import SessionPage from "./SessionPage";

describe("Guided Session page", () => {
  it("shows the intro with everything worked out automatically and a Start button", () => {
    render(
      <MemoryRouter>
        <SessionPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Throw test" })).toBeInTheDocument();
    expect(screen.getByText(/side-on to it, or with your back to it/)).toBeInTheDocument();
    // What the camera is for, before the browser asks.
    expect(screen.getByText(/Your browser will ask for the camera/)).toBeInTheDocument();
    expect(screen.getByText(/nothing is\s+recorded or uploaded/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();

    // Settings and testing tools are one tap away, all in one place.
    const more = screen.getByText("Settings and testing tools").closest("details")!;
    expect(more).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Settings and testing tools"));
    expect(more).toHaveAttribute("open");
    expect(screen.getByText("Hand, style and camera angle are worked out from you automatically.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Testing tools" })).toBeInTheDocument();

    // Picking the rear view sets it and changes the placement advice.
    fireEvent.click(screen.getByRole("button", { name: "Back to the phone" }));
    expect(screen.getByText(/with your back to it, facing your target\. Throw into a net/)).toBeInTheDocument();
    expect(screen.getByText(/the camera angle is as you set it/)).toBeInTheDocument();

    // Picking a hand makes that a choice too; one button hands everything back to the coach.
    fireEvent.click(screen.getByRole("button", { name: "Left" }));
    expect(screen.getByText("Hand, style and camera angle are as you set them.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Work them all out for me again" }));
    expect(screen.getByText("Hand, style and camera angle are worked out from you automatically.")).toBeInTheDocument();
  });

  it("when the camera can't start, says what happened and what to do, with one Try again", async () => {
    render(
      <MemoryRouter>
        <SessionPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    // jsdom has no camera at all.
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This browser can't use the camera");
    expect(alert).toHaveTextContent("Open the app in Chrome, Safari or Edge instead.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("startProblem", () => {
  it("turns each camera error into plain words with what to do", () => {
    expect(startProblem({ code: "denied", message: "Permission denied" })).toMatchObject({ title: "The camera is blocked", text: expect.stringMatching(/allow the camera/i) });
    expect(startProblem({ code: "in-use", message: "" }).title).toBe("The camera is busy");
    expect(startProblem({ code: "no-camera", message: "" }).title).toBe("No camera found");
    expect(startProblem({ code: "insecure", message: "" }).text).toMatch(/https/);
    expect(startProblem({ code: "model", message: "fetch failed" })).toMatchObject({ title: "The coach didn't load", text: expect.stringMatching(/internet connection/) });
    expect(startProblem({ code: "failed", message: "" }).title).toBe("The camera didn't start");
  });
});
