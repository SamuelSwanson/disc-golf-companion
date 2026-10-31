/**
 * Detector accuracy benchmark over the labelled-throw dataset files in datasets/.
 *
 *   npm run benchmark                     # all datasets/*.json, detectors from the skeleton only
 *   npm run benchmark -- --anchored       # give the detectors the confirmed plant first
 *   npm run benchmark -- --throws         # also list every throw's errors (worst first)
 *   npm run benchmark -- --dir other/dir  # read another folder
 *   npm run benchmark -- --windows        # also report the WINDOW measurement values (median and
 *                                         # spread per camera view) against the ideal-position bands,
 *                                         # to tune the provisional targets in idealRanges.ts
 *   npm run benchmark -- --private        # also read datasets/private (pro clips without permission
 *                                         # yet; that folder is git-ignored and never shipped)
 *   npm run benchmark -- --synthetic      # score the detectors on computer-made throws whose true
 *                                         # plant and hips-fire frames are known (normal, spinning
 *                                         # out, arm-led; rear, front-oblique and side; 60–240 fps;
 *                                         # clean and noisy depth). Checks the SOFTWARE, not real
 *                                         # throws. Add --no-depth to blank the depth (z) and see the
 *                                         # older hip-width fallback.
 *
 * Runs the SAME pure detectors as the app (src/core) on the stored landmarks, so you can change a
 * threshold in src/core/events and re-run this to see if it got better. Runs with vite-node (it
 * comes with Vitest), so no extra tools are needed.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { accuracyTable, benchmarkThrows, formatAccuracyTable, type BenchmarkMode, type ReferenceThrowInput } from "../src/core/benchmark";
import { makeSyntheticThrow } from "../src/core/events/testing/syntheticThrow";
import { formatWindowValueTable, windowValueTable } from "../src/core/benchmark/windowValues";
import { THROW_EVENT_LABELS } from "../src/core/events/types";
import { datasetThrowToReference, parseDataset, type DatasetThrow } from "../src/data/dataset/schema";

declare const process: { argv: string[]; exitCode?: number; cwd(): string };

const args = process.argv.slice(2);
const mode: BenchmarkMode = args.includes("--anchored") ? "anchored" : "blind";
const showThrows = args.includes("--throws");
const showWindows = args.includes("--windows");
const dirArg = args.indexOf("--dir");
const dir = resolve(process.cwd(), dirArg >= 0 && args[dirArg + 1] ? (args[dirArg + 1] as string) : "datasets");

let files: string[] = [];
try {
  files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".json"));
} catch {
  console.error(`Can't read the folder ${dir}.`);
  process.exitCode = 1;
}
const includePrivate = args.includes("--private");
if (includePrivate) {
  try {
    files.push(...readdirSync(join(dir, "private")).filter((f) => f.toLowerCase().endsWith(".json")).map((f) => join("private", f)));
  } catch {
    console.log(`(No ${join(dir, "private")} folder — nothing private to add.)`);
  }
}

if (args.includes("--synthetic")) {
  runSynthetic(args.includes("--no-depth"));
  files = [];
}

/** Synthetic labelled throws (test generator): true plant and hips-fire frames are known. */
function runSynthetic(noDepth: boolean): void {
  const refs: ReferenceThrowInput[] = [];
  let n = 0;
  for (const view of ["rear", "front-oblique", "side"] as const)
    for (const hipsFireAfterPlantS of [-0.1, 0.02, 0.1])
      for (const fps of [60, 120, 240])
        for (const noisy of [false, true]) {
          const clip = makeSyntheticThrow({
            view, fps, hipsFireAfterPlantS, sideHipTurn: true, seed: ++n,
            ...(noisy ? { zScale: 0.6, zNoiseSd: 0.01, noiseSd: 0.002 } : {}),
          });
          const frames = noDepth ? clip.frames.map((f) => ({ ...f, landmarks: f.landmarks?.map((l) => ({ ...l, z: 0 })) ?? null })) : clip.frames;
          refs.push({
            id: `synthetic-${n}`, title: `${view}, hips ${hipsFireAfterPlantS >= 0 ? "+" : ""}${hipsFireAfterPlantS * 1000} ms, ${fps} fps${noisy ? ", noisy" : ""}`,
            thrower: "synthetic", setup: clip.setup, playbackFps: fps, captureFps: fps, aspect: clip.aspect, frames,
            labels: { "plant-foot-contact": clip.truth.plantFrame, "pelvis-rotation-start": clip.truth.hipsFireFrame as number },
          });
        }
  const scores = benchmarkThrows(refs, mode);
  console.log(`Detector accuracy — ${refs.length} SYNTHETIC throws (software check only)${noDepth ? ", depth blanked (hip-width fallback)" : ""}, mode: ${mode}`);
  console.log("Error = detected frame − true frame (+ = late).\n");
  console.log(formatAccuracyTable(accuracyTable(scores)));
}

const throws: DatasetThrow[] = [];
const seen = new Set<string>();
let problems = 0;
for (const f of files) {
  const parsed = parseDataset(readFileSync(join(dir, f), "utf8"));
  if (!parsed.ok) {
    console.error(`✗ ${f}: ${parsed.error}`);
    problems++;
    continue;
  }
  for (const w of parsed.warnings) console.warn(`! ${f}: ${w}`);
  let dup = 0;
  for (const t of parsed.dataset.throws) {
    if (seen.has(t.id)) { dup++; continue; }
    seen.add(t.id);
    throws.push(t);
  }
  console.log(`✓ ${f}: ${parsed.dataset.throws.length} throws${dup ? ` (${dup} already seen in another file, skipped)` : ""}`);
}

if (args.includes("--synthetic")) {
  // already printed above
} else if (throws.length === 0) {
  console.log(`\nNo labelled throws found in ${dir}. Label clips on the app's Training page, then use “Save straight into the datasets folder”, or put the downloaded training file there.`);
} else {
  const scores = benchmarkThrows(throws.map(datasetThrowToReference), mode);
  console.log(`\nDetector accuracy — ${throws.length} labelled throws${includePrivate ? " (including datasets/private)" : ""}, mode: ${mode === "blind" ? "skeleton only" : "given the confirmed plant"}`);
  console.log("Error = detected frame − confirmed frame (+ = late). ms are real-world (filmed-at fps). Missed = outside ±1/±2.\n");
  console.log(formatAccuracyTable(accuracyTable(scores)));
  if (showThrows) {
    console.log("\nPer throw (worst first):");
    const worst = (e: { errorMs: number | null }) => (e.errorMs === null ? Infinity : Math.abs(e.errorMs));
    for (const t of [...scores].sort((a, b) => Math.max(0, ...b.events.map(worst)) - Math.max(0, ...a.events.map(worst)))) {
      const parts = t.events.map((e) =>
        `${THROW_EVENT_LABELS[e.type]}: ${e.errorFrames === null ? "missed" : `${e.errorFrames > 0 ? "+" : ""}${e.errorFrames} fr / ${Math.round(e.errorMs as number)} ms`}`,
      );
      console.log(`- ${t.title || t.id} [${t.thrower || "?"}, ${t.view}, ${t.captureFps} fps] ${parts.join(" · ")}`);
    }
  }
  if (showWindows) {
    console.log(`\nWindow (multi-frame) measurement values on the ${throws.length} labelled throws, against the app's ideal bands`);
    console.log("Windows are anchored on your CONFIRMED moments (unlabelled moments come from the detectors).");
    console.log("Usable = rated above \"insufficient\"; Low q = how many of those are low quality. Middle half = 25th to 75th percentile.");
    console.log("On / near / out = usable values in the target band / in the watch band / outside it.\n");
    console.log(formatWindowValueTable(windowValueTable(throws.map(datasetThrowToReference))));
  } else {
    console.log("\n(Add --windows to also see the window measurement values against the ideal bands.)");
  }
}
if (problems) process.exitCode = 1;
