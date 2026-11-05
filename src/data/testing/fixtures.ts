/** Test-only helpers for building realistic records. Not used by the app itself. */
import type { Landmark, PoseFrame } from "../../core/pose/types";
import { db } from "../db";
import type { GuidedSessionRecord, LiveSessionRecord, PlanDayRecord, PlanRecord, ThrowRecord, VideoAnalysisRecord } from "../types";

export function makeFrames(count: number, withPersonEvery = 1): PoseFrame[] {
  return Array.from({ length: count }, (_, i) => ({
    frameIndex: i,
    timeMs: (i * 1000) / 60,
    landmarks:
      i % withPersonEvery === 0
        ? Array.from({ length: 33 }, (_, j): Landmark => ({ x: 0.3 + j / 100, y: 0.2 + i / 1000, z: -0.1, visibility: 0.9, presence: 0.95 }))
        : null,
  }));
}

let counter = 0;

export function makeAnalysis(overrides: Partial<VideoAnalysisRecord> = {}): VideoAnalysisRecord {
  counter++;
  return {
    id: `analysis-${counter}`,
    createdAt: new Date(Date.UTC(2026, 8, counter)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 8, counter, 12)).toISOString(),
    title: `Throw ${counter}`,
    setup: { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" },
    video: {
      fileName: `throw-${counter}.mp4`,
      fileSizeBytes: 12_345_678,
      mimeType: "video/mp4",
      durationMs: 3000,
      width: 1920,
      height: 1080,
      estimatedFps: 60,
      fingerprint: `fp-${counter}`,
    },
    fps: 60,
    frames: makeFrames(4),
    modelUsed: "full",
    events: [
      {
        type: "plant-foot-contact",
        status: "manual",
        frame: 2,
        timeMs: 33.3,
        uncertaintyMs: 8.3,
        confidence: "high",
        note: "Marked by user",
        detectorVersion: "manual",
      },
    ],
    measurements: [
      {
        id: "elbow-angle-at-release",
        label: "Elbow angle at release",
        value: 150,
        unit: "deg",
        kind: "measured-2d",
        quality: "moderate",
        qualityReasons: ["test"],
        methodId: "joint-angle-2d",
        view: "side",
        frameRange: [2, 2],
      },
    ],
    notes: "",
    thumbnail: "data:image/jpeg;base64,AAAA",
    isSample: false,
    ...overrides,
  };
}

let liveCounter = 0;

export function makeLiveSession(overrides: Partial<LiveSessionRecord> = {}): LiveSessionRecord {
  liveCounter++;
  return {
    id: `live-${liveCounter}`,
    drillId: "pocket-elbow-up-reps",
    startedAt: new Date(Date.UTC(2026, 9, liveCounter, 10)).toISOString(),
    endedAt: new Date(Date.UTC(2026, 9, liveCounter, 10, 12)).toISOString(),
    totalReps: 8,
    views: [{ view: "side", reps: 8, target: 8 }],
    checks: [{ id: "elbow-ahead", label: "Elbow ahead of chest line", judged: 8, passed: 6, close: 1, failed: 1, unknown: 0, passRate: 0.75 }],
    mostCommonFault: { id: "elbow-ahead", label: "Elbow ahead of chest line", count: 1 },
    suggestedDrillId: null,
    freeReps: false,
    tempo: "slow",
    ...overrides,
  };
}

let guidedCounter = 0;

export function makeGuidedSession(overrides: Partial<GuidedSessionRecord> = {}): GuidedSessionRecord {
  guidedCounter++;
  return {
    id: `guided-${guidedCounter}`,
    startedAt: new Date(Date.UTC(2026, 9, guidedCounter, 10)).toISOString(),
    endedAt: new Date(Date.UTC(2026, 9, guidedCounter, 10, 12)).toISOString(),
    view: "side",
    style: "backhand",
    handedness: "right",
    playerSource: "auto",
    before: { score: 58, throwScores: [55, 58, 61], spread: 6 },
    after: { score: 67, throwScores: [64, 67, null, 70], spread: 6 },
    change: { delta: 9, clear: true },
    focus: [{ ruleId: "short-reach-back", title: "Reach-back looked short", seenIn: 2, throws: 3 }],
    drills: [{ id: "reach-back-line-check", status: "done", reps: 10 }],
    items: [{ key: "reach-back-distance", label: "Full reach-back distance", before: 0.33, after: 1, delta: 0.67 }],
    captureFps: 30,
    ...overrides,
  };
}

let throwCounter = 0;

/** A TechDisc-imported throw (45 mph backhand) on 1 Oct 2026 plus `throwCounter` minutes. */
export function makeThrow(overrides: Partial<ThrowRecord> = {}): ThrowRecord {
  throwCounter++;
  return {
    id: `throw-${throwCounter}`,
    source: "techdisc",
    sourceId: String(1790000000 + throwCounter),
    dedupeKey: `techdisc:${1790000000 + throwCounter}`,
    thrownAt: new Date(Date.UTC(2026, 9, 1, 10, throwCounter)).toISOString(),
    style: "backhand",
    styleRaw: "Backhand",
    shapeRaw: "Hyzer",
    metrics: { speedMps: 20.1168, spinRpm: 800, launchDeg: 8, noseDeg: -1, hyzerDeg: 6, wobbleDeg: 5, advanceRatio: 30, distanceM: 60.96 },
    tags: "",
    notes: "",
    importInfo: { batchId: "batch-1", fileName: "throws.csv", importedAt: "2026-10-30T12:00:00.000Z", line: throwCounter + 1, format: "techdisc" },
    ...overrides,
  };
}

let planCounter = 0;

/** A fresh 2-week plan (nothing ticked off) for one fix, created on `planCounter` Nov 2026. */
export function makePlan(overrides: Partial<PlanRecord> = {}): PlanRecord {
  planCounter++;
  const days: PlanDayRecord[] = Array.from({ length: 14 }, (_, i) =>
    i < 13
      ? {
          day: i + 1,
          kind: "practice",
          tempo: i < 5 ? "slow" : i < 9 ? "medium" : "game",
          minutes: 10,
          drills: [
            { drillId: "reach-back-line-check", ruleId: "short-reach-back", tempo: i < 5 ? "slow" : i < 9 ? "medium" : "game", reps: 8, minutes: 5 },
            { drillId: "spring-back-rhythm", ruleId: "short-reach-back", tempo: i < 5 ? "slow" : i < 9 ? "medium" : "game", reps: 8, minutes: 5 },
          ],
          completedAt: null,
        }
      : { day: 14, kind: "retest", tempo: null, minutes: 10, drills: [], completedAt: null },
  );
  return {
    id: `plan-${planCounter}`,
    // Well in the past (a plan made "now" in a test must be the newest), one day apart.
    createdAt: new Date(Date.UTC(2026, 0, planCounter, 10)).toISOString(),
    sessionId: "guided-1",
    style: "backhand",
    fixes: [{ ruleId: "short-reach-back", title: "Reach-back looked short" }],
    startScore: 58,
    days,
    retest: null,
    endedAt: null,
    ...overrides,
  };
}

export async function resetDb(): Promise<void> {
  await db.liveSessions.clear();
  await db.guidedSessions.clear();
  await db.throws.clear();
  await db.plans.clear();
  await db.analyses.clear();
  await db.settings.clear();
  await db.trainingItems.clear();
  await db.appState.clear();
}
