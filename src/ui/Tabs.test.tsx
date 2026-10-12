import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Accordion, AccordionItem } from "./Accordion";
import { nextTabIndex, Tabs } from "./Tabs";

const items = [
  { id: "one", label: "One", content: <p>Panel one</p> },
  { id: "two", label: "Two", content: <p>Panel two</p> },
  { id: "three", label: "Three", content: <p>Panel three</p> },
];

describe("nextTabIndex", () => {
  it("wraps arrows and handles Home/End", () => {
    expect(nextTabIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextTabIndex("Home", 2, 3)).toBe(0);
    expect(nextTabIndex("End", 0, 3)).toBe(2);
    expect(nextTabIndex("a", 0, 3)).toBeNull();
    expect(nextTabIndex("ArrowRight", 0, 0)).toBeNull();
  });
});

describe("Tabs", () => {
  it("uses a roving tabindex and aria-selected", () => {
    render(<Tabs items={items} label="Results" />);
    const tabs = screen.getAllByRole("tab");
    expect(screen.getByRole("tablist", { name: "Results" })).toBeInTheDocument();
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveAttribute("tabindex", "0");
    expect(tabs[1]).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Panel one");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", tabs[0]!.id);
  });

  it("moves selection and focus with arrow keys, Home and End", () => {
    render(<Tabs items={items} label="Results" />);
    const tabs = () => screen.getAllByRole("tab");
    tabs()[0]!.focus();
    fireEvent.keyDown(tabs()[0]!, { key: "ArrowRight" });
    expect(tabs()[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs()[1]).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Panel two");
    fireEvent.keyDown(tabs()[1]!, { key: "End" });
    expect(tabs()[2]).toHaveFocus();
    fireEvent.keyDown(tabs()[2]!, { key: "ArrowRight" });
    expect(tabs()[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tabs()[0]!, { key: "ArrowLeft" });
    expect(tabs()[2]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tabs()[2]!, { key: "Home" });
    expect(tabs()[0]).toHaveFocus();
    expect(tabs()[0]).toHaveAttribute("tabindex", "0");
    expect(tabs()[2]).toHaveAttribute("tabindex", "-1");
  });

  it("prevents the default action so global arrow-key shortcuts don't also fire", () => {
    const onWindowKey = vi.fn((e: KeyboardEvent) => e.defaultPrevented);
    window.addEventListener("keydown", onWindowKey);
    render(<Tabs items={items} label="Results" />);
    fireEvent.keyDown(screen.getAllByRole("tab")[0]!, { key: "ArrowRight" });
    window.removeEventListener("keydown", onWindowKey);
    // Either stopped before reaching window, or reached it already handled.
    expect(onWindowKey.mock.results.every((r) => r.value === true)).toBe(true);
  });

  it("selects on click and reports changes when controlled", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Tabs items={items} label="Results" value="one" onChange={onChange} />);
    fireEvent.click(screen.getByRole("tab", { name: "Three" }));
    expect(onChange).toHaveBeenCalledWith("three");
    expect(screen.getByRole("tab", { name: "One" })).toHaveAttribute("aria-selected", "true");
    rerender(<Tabs items={items} label="Results" value="three" onChange={onChange} />);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Panel three");
  });
});

describe("AccordionItem", () => {
  it("toggles aria-expanded and renders the region only while open", () => {
    render(
      <Accordion>
        <AccordionItem title="More">Hidden body</AccordionItem>
      </Accordion>,
    );
    const btn = screen.getByRole("button", { name: /More/ });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Hidden body")).toBeNull();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: /More/ })).toHaveTextContent("Hidden body");
  });
});
