import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { setThemePref } from "../ui/theme";
import { AppLayout } from "./AppLayout";

function renderShell(path = "/") {
  const router = createMemoryRouter([{ path: "/", element: <AppLayout />, children: [{ path: "*", element: <p>page</p> }, { index: true, element: <p>home</p> }] }], {
    initialEntries: [path],
  });
  return render(<RouterProvider router={router} />);
}

afterEach(() => setThemePref("system"));

describe("AppLayout", () => {
  it("shows the five main pages, then More, with Lab folded away", () => {
    renderShell("/");
    const main = screen.getByRole("navigation", { name: "Main" });
    const links = within(main).getAllByRole("link");
    expect(links.slice(0, 5).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Home", "/"],
      ["Session", "/session"],
      ["Drills", "/drills"],
      ["Throws", "/throws"],
      ["Settings", "/settings"],
    ]);
    expect(within(main).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    for (const name of ["Live Coach", "Video Analysis", "Compare", "Resources"]) {
      expect(within(main).getByRole("link", { name })).toBeInTheDocument();
    }
    expect(within(main).queryByRole("link", { name: "Training" })).toBeNull();
    fireEvent.click(within(main).getByRole("button", { name: "Lab" }));
    expect(within(main).getByRole("link", { name: "Training" })).toHaveAttribute("href", "/training");
    expect(within(main).getByRole("link", { name: "Labels & Accuracy" })).toHaveAttribute("href", "/accuracy");
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
  });

  it("opens Lab by itself when one of its pages is showing", () => {
    renderShell("/accuracy");
    const main = screen.getByRole("navigation", { name: "Main" });
    expect(within(main).getByRole("link", { name: "Labels & Accuracy" })).toHaveAttribute("aria-current", "page");
  });

  it("the More menu lists the other pages and closes with Escape", () => {
    renderShell("/");
    const more = screen.getByRole("button", { name: "More" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    const menu = screen.getByRole("navigation", { name: "More pages" });
    expect(within(menu).getByRole("link", { name: "Live Coach" })).toHaveAttribute("href", "/live");
    expect(within(menu).getByRole("link", { name: "Training" })).toHaveAttribute("href", "/training");
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("navigation", { name: "More pages" })).toBeNull();
    expect(more).toHaveAttribute("aria-expanded", "false");
  });

  it("the theme button cycles System → Light → Dark and sets <html data-theme>", () => {
    renderShell("/");
    const button = () => screen.getByRole("button", { name: /^Theme:/ });
    expect(button()).toHaveAccessibleName("Theme: System. Switch to Light");
    fireEvent.click(button());
    expect(document.documentElement.dataset.theme).toBe("light");
    fireEvent.click(button());
    expect(document.documentElement.dataset.theme).toBe("dark");
    // The sidebar switch shows the same choice.
    expect(screen.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button());
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
