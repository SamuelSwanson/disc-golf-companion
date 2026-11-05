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
  it("shows Today, Progress and Me first, then the tools, with Lab folded away", () => {
    renderShell("/");
    const main = screen.getByRole("navigation", { name: "Main" });
    const links = within(main).getAllByRole("link");
    expect(links.slice(0, 3).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Today", "/"],
      ["Progress", "/progress"],
      ["Me", "/me"],
    ]);
    expect(within(main).getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
    for (const name of ["Guided Session", "Drills", "Live Coach", "Video Analysis", "Compare", "Throws", "Resources", "Settings"]) {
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

  it("the Me tab stands for the pages it leads to", () => {
    renderShell("/settings");
    const main = screen.getByRole("navigation", { name: "Main" });
    const me = within(main).getByRole("link", { name: "Me" });
    expect(me.className).toMatch(/activeOnPhone/);
    expect(within(main).getByRole("link", { name: "Today" }).className).not.toMatch(/active/);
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
