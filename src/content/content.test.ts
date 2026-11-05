import { describe, expect, it } from "vitest";
import { ALL_DRILLS, getDrill, type DrillSummary } from "./drills";
import { ALL_CREATORS, getCreator } from "./creators";
import { ALL_RESOURCES, getResource } from "./resources";
import { COACHING_RULES } from "./rules";
import { creatorSchema, DRILL_STAGES, drillGear, drillSchema, isWorkout, resourceSchema } from "./schema";
import { MAX_CUE_WORDS } from "./liveSchema";
import { MEASUREMENT_CATALOG } from "../core/measurements/catalog";
import { THROW_EVENT_TYPES } from "../core/events/types";
import { checkFitsView, validateLiveScript } from "../core/live/validate";
import { viewFraming } from "../core/live/types";

const measurementIds = new Set(Object.keys(MEASUREMENT_CATALOG));
const eventTypes = new Set<string>(THROW_EVENT_TYPES);

function expectUnique(ids: string[]) {
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  expect(dupes).toEqual([]);
}

describe("content schemas", () => {
  it.each(ALL_DRILLS.map((d) => [d.id, d] as const))("drill %s is valid", (_id, d) => {
    const r = drillSchema.safeParse(d);
    expect(r.success, r.error?.message).toBe(true);
  });
  it.each(ALL_RESOURCES.map((r) => [r.id, r] as const))("resource %s is valid", (_id, res) => {
    const r = resourceSchema.safeParse(res);
    expect(r.success, r.error?.message).toBe(true);
  });
  it.each(ALL_CREATORS.map((c) => [c.id, c] as const))("creator %s is valid", (_id, c) => {
    const r = creatorSchema.safeParse(c);
    expect(r.success, r.error?.message).toBe(true);
  });

  it("rejects an evidence note that claims validation", () => {
    const bad = { ...ALL_DRILLS[0]!, evidenceNote: "Scientifically proven to add 50 ft." };
    expect(drillSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects links on an unverified creator", () => {
    const bad = { ...getCreator("dg-spin-doctor")!, verificationStatus: "unverified", officialUrls: [{ label: "x", url: "https://example.com" }] };
    expect(creatorSchema.safeParse(bad).success).toBe(false);
  });

  it("ids are unique", () => {
    expectUnique(ALL_DRILLS.map((d) => d.id));
    expectUnique(ALL_RESOURCES.map((r) => r.id));
    expectUnique(ALL_CREATORS.map((c) => c.id));
    expectUnique(COACHING_RULES.map((r) => r.id));
  });
});

describe("drill library", () => {
  it("has 12–60 drills, all app-original, covering every skill level and both styles", () => {
    expect(ALL_DRILLS.length).toBeGreaterThanOrEqual(12);
    expect(ALL_DRILLS.length).toBeLessThanOrEqual(60);
    expect(ALL_DRILLS.every((d) => d.origin === "app-original")).toBe(true);
    expect(new Set(ALL_DRILLS.map((d) => d.skillLevel))).toEqual(new Set(["beginner", "intermediate", "advanced"]));
    expect(ALL_DRILLS.filter((d) => d.styles.includes("forehand") && !d.styles.includes("backhand")).length).toBeGreaterThanOrEqual(2);
  });

  it("every drill mentions pain/stop safety guidance", () => {
    for (const d of ALL_DRILLS) {
      expect(d.safety.join(" "), d.id).toMatch(/pain|range|camera/i);
    }
  });

  it("every drill has a footwork stage, and every stage has drills", () => {
    // The schema already requires `stage`; this guards the progression view from an empty stage.
    for (const d of ALL_DRILLS) expect(DRILL_STAGES, d.id).toContain(d.stage);
    for (const stage of DRILL_STAGES) expect(ALL_DRILLS.some((d) => d.stage === stage), stage).toBe(true);
  });

  it("the key backhand skills have drills at standstill, one step and run-up (issue #42)", () => {
    const skills = ["plant-and-brace", "sequencing", "arm-path", "reach-back"] as const;
    const stages = ["standstill", "one-step", "run-up"] as const;
    for (const topic of skills) {
      for (const stage of stages) {
        const found = ALL_DRILLS.some((d) => d.topics.includes(topic) && d.stage === stage && d.styles.includes("backhand"));
        expect(found, `${topic} has no ${stage} drill`).toBe(true);
      }
    }
  });

  it("every technique drill is live-coachable (filming tips and nose angle are left out on purpose)", () => {
    // Workouts may be unscripted: floor work, quick bounds and small balance reaches aren't
    // something the camera can judge reliably.
    const unscripted = ALL_DRILLS.filter((d) => !d.live && !isWorkout(d)).map((d) => d.id);
    expect(unscripted.sort()).toEqual(["filming-setup", "nose-angle-check-set"]);
  });

  it("drills list their training gear; the new workouts need none", () => {
    expect(drillGear(getDrill("elbow-up-band-pulls")!)).toEqual(["band"]);
    for (const d of ALL_DRILLS.filter(isWorkout)) if (d.id !== "elbow-up-band-pulls") expect(drillGear(d), d.id).toEqual(["none"]);
  });

  it("getDrill resolves and Drill stays assignable to DrillSummary", () => {
    const summary: DrillSummary | undefined = getDrill("plant-and-freeze");
    expect(summary?.name).toBe("Plant-and-Freeze");
    expect(getDrill("nope")).toBeUndefined();
  });
});

describe("referential integrity", () => {
  it("drills reference existing measurements, events and resources", () => {
    for (const d of ALL_DRILLS) {
      for (const m of d.relatedMeasurementIds) expect(measurementIds.has(m), `${d.id} → ${m}`).toBe(true);
      for (const e of d.relatedEvents) expect(eventTypes.has(e), `${d.id} → ${e}`).toBe(true);
      for (const r of d.relatedResourceIds) expect(getResource(r), `${d.id} → resource ${r}`).toBeDefined();
    }
  });

  it("resources reference existing creators, measurements and drills; only verified-ish creators have resources", () => {
    for (const r of ALL_RESOURCES) {
      const c = getCreator(r.creatorId);
      expect(c, `${r.id} → creator ${r.creatorId}`).toBeDefined();
      expect(c!.verificationStatus, r.id).not.toBe("unverified");
      for (const m of r.relatedMeasurementIds) expect(measurementIds.has(m), `${r.id} → ${m}`).toBe(true);
      for (const d of r.relatedDrillIds) expect(getDrill(d), `${r.id} → drill ${d}`).toBeDefined();
      expect(r.lastVerified).toBe("2026-10-11");
    }
  });

  it("resource URLs live on the creator's official domains or YouTube", () => {
    for (const r of ALL_RESOURCES) {
      const c = getCreator(r.creatorId)!;
      const hosts = new Set(c.officialUrls.map((u) => new URL(u.url).hostname));
      const host = new URL(r.url).hostname;
      expect(hosts.has(host) || host === "www.youtube.com", `${r.id}: ${host}`).toBe(true);
    }
  });

  it("rules reference existing measurements, events and drills, and direct rules have 'supported' wording", () => {
    for (const rule of COACHING_RULES) {
      for (const m of [...rule.requiredMeasurements, ...(rule.optionalMeasurements ?? []), ...rule.triggers.map((t) => t.measurementId)]) {
        expect(measurementIds.has(m), `${rule.id} → ${m}`).toBe(true);
      }
      for (const t of rule.triggers) expect([...rule.requiredMeasurements, ...(rule.optionalMeasurements ?? [])]).toContain(t.measurementId);
      // "any" rules still need a required measurement, so the rule has something it always checks.
      expect(rule.requiredMeasurements.length, rule.id).toBeGreaterThan(0);
      for (const e of rule.requiredEvents) expect(eventTypes.has(e), `${rule.id} → ${e}`).toBe(true);
      expect(rule.drillIds.length).toBeGreaterThan(0);
      for (const d of rule.drillIds) expect(getDrill(d), `${rule.id} → drill ${d}`).toBeDefined();
      // At least one drill must match each style the rule applies to.
      for (const style of rule.styles) {
        expect(rule.drillIds.some((d) => getDrill(d)!.styles.includes(style)), `${rule.id} has no ${style} drill`).toBe(true);
      }
      if (rule.claimType === "direct") expect(rule.wording.supported, rule.id).toBeTruthy();
      for (const t of rule.triggers) expect(t.above !== undefined || t.below !== undefined).toBe(true);
    }
  });

  it("wording never asserts a universal diagnosis", () => {
    const forbidden = /\b(always|never|you must|is wrong|the cause|caused by|proves?)\b/i;
    for (const rule of COACHING_RULES) {
      for (const w of [rule.wording.supported, rule.wording.possible, rule.wording.insufficient, rule.caveat, ...Object.values(rule.viewCaveats ?? {})]) {
        if (w) expect(w, rule.id).not.toMatch(forbidden);
      }
    }
  });
});

describe("live coach scripts", () => {
  const live = ALL_DRILLS.filter((d) => d.live);

  it.each(live.map((d) => [d.id, d] as const))("%s: checks, rep signal and sequence only use body parts its framing shows", (_id, d) => {
    expect(validateLiveScript(d.live!)).toEqual([]);
    for (const v of d.live!.views) {
      for (const c of d.live!.checks.filter((x) => x.views.includes(v.view))) {
        expect(checkFitsView(c, v), `${d.id}: ${c.id} in ${v.view} (${viewFraming(v)})`).toBe(true);
      }
    }
  });

  it("rejects a drill whose check needs body parts outside the view's framing", () => {
    const d = live.find((x) => x.live!.checks.some((c) => c.measure.kind === "value" && c.measure.source === "knee-angle"))!;
    const upper = { ...d, live: { ...d.live!, views: d.live!.views.map((v) => ({ ...v, framing: "upper-body" as const })) } };
    const r = drillSchema.safeParse(upper);
    expect(r.success).toBe(false);
    expect(r.error?.message).toMatch(/framing doesn't show/);
  });

  it("sequence calls are short (speech has latency)", () => {
    for (const d of live) for (const st of d.live!.sequence?.steps ?? []) expect(st.cue.split(/\s+/).length, `${d.id}: ${st.cue}`).toBeLessThanOrEqual(5);
  });

  it("spoken cues are a few words (the quiet coach)", () => {
    const words = (s: string) => s.trim().split(/\s+/).length;
    for (const d of live) {
      const s = d.live!;
      const cues = [
        ...s.checks.flatMap((c) => [...(c.cues.belowMin ?? []), ...(c.cues.aboveMax ?? []), ...c.cues.pass, c.cues.fixed, c.cues.cantSee]),
        ...(s.sequence?.steps.flatMap((st) => [st.cue, st.reCue ?? st.cue]) ?? []),
        ...(s.sequence?.readyCue ? [s.sequence.readyCue] : []),
        ...Object.values(s.sequence?.readyCueByView ?? {}),
      ];
      for (const cue of cues) expect(words(cue), `${d.id}: ${cue}`).toBeLessThanOrEqual(MAX_CUE_WORDS);
    }
    // The schema rejects a long one.
    const d = live[0]!;
    const c = d.live!.checks[0]!;
    const long = { ...d, live: { ...d.live!, checks: [{ ...c, cues: { ...c.cues, fixed: "That's better, the elbow stayed ahead of the chest." } }, ...d.live!.checks.slice(1)] } };
    expect(drillSchema.safeParse(long).success).toBe(false);
  });
});
