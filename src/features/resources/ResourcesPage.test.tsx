import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import ResourcesPage from "./ResourcesPage";
import { ALL_CREATORS } from "../../content/creators";

describe("ResourcesPage", () => {
  it("groups by creator, shows status, not-affiliated note and safe external links", () => {
    render(
      <MemoryRouter>
        <ResourcesPage />
      </MemoryRouter>,
    );
    for (const c of ALL_CREATORS) expect(screen.getByRole("heading", { level: 2, name: c.name })).toBeInTheDocument();
    expect(screen.getByText(/not affiliated with/)).toBeInTheDocument();
    expect(screen.queryAllByText("Link pending verification.").length).toBe(ALL_CREATORS.filter((c) => c.officialUrls.length === 0).length);
    expect(screen.getAllByText("Partly verified").length).toBeGreaterThan(0);
    const external = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("https://"));
    expect(external.length).toBeGreaterThan(5);
    for (const a of external) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a).toHaveAttribute("rel", "noopener noreferrer");
    }
  });
});
