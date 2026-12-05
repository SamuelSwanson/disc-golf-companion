import { describe, expect, it } from "vitest";
import { getDrill } from "../../../content/drills";
import { planLines, plannedDrills } from "./planSession";
import type { SetPart } from "./types";

const part = (score: number | null, focus: SetPart["focus"] = []): SetPart => ({ score: { score } as never, views: {}, focus });

describe("plannedDrills", () => {
  it("falls back to a default drill when nothing was found, for either style", () => {
    for (const style of ["backhand", "forehand"] as const) {
      const d = plannedDrills(part(60), style, "side", getDrill);
      expect(d.length).toBeGreaterThan(0);
      expect(d[0]).toMatchObject({ reps: 0, status: "todo" });
      expect(d[0]!.name).not.toMatch(/\(Live\)/);
    }
  });
});

describe("planLines", () => {
  const drills = plannedDrills(part(60), "backhand", "side", getDrill);
  const base = { before: part(61), drills, retestViews: 2, gesture: false, voiceCommands: false };

  it("says only Test done; the score and plan are shown", () => {
    const lines = planLines(base);
    expect(lines[0]).toMatchObject({ say: "Test done." });
    expect(lines[0]!.show).toContain("Your score is 61");
    expect(lines.slice(1).every((l) => l.say === "")).toBe(true);
    expect(lines.some((l) => l.show.includes("6 more throws"))).toBe(true);
  });

  it("explains how to move on early when hands-free control is on", () => {
    const text = planLines({ ...base, gesture: true, voiceCommands: true }).map((l) => l.show).join(" ");
    expect(text).toContain("raise a hand above your head and hold it, or say next");
  });

  it("asks which drill to start with only with spoken commands and a choice", () => {
    const two = [...drills, { ...drills[0]!, id: "b" }];
    const spoken = (n: typeof two, vc: boolean) => planLines({ ...base, drills: n, voiceCommands: vc }).filter((l) => l.say).length;
    expect(spoken(two, true)).toBe(2);
    expect(spoken(two, false)).toBe(1);
    expect(spoken([two[0]!], true)).toBe(1);
  });

  it("says so when nothing could be scored", () => {
    expect(planLines({ ...base, before: part(null) })[0]!.show).toContain("couldn't score");
  });
});
