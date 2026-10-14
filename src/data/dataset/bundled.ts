/**
 * The SHIPPED training set: every datasets/*.json file in the repository is bundled with the
 * website at build time, so every user's accuracy report (and, later, any trained matcher/model)
 * benefits from the owner's labelling.
 *
 * - Only top-level files: datasets/private/ is NOT matched by the pattern (and is git-ignored), so
 *   pro clips without permission never ship.
 * - Lazy: each file becomes its own small chunk, downloaded only when something asks for the
 *   training set (the Labels & Accuracy page), never in the main bundle.
 * - Files are validated with the same schema as an import; a broken file is reported, not used.
 */
import { parseDataset, type DatasetThrow } from "./schema";

/** Path → loader returning the file's text. Vite resolves this at build time. */
const FILES = import.meta.glob<string>("../../../datasets/*.json", { query: "?raw", import: "default" });

export interface BundledTrainingSet {
  throws: DatasetThrow[];
  /** File names that were loaded. */
  files: string[];
  /** Plain-language problems (bad files, duplicates). */
  problems: string[];
}

/** Parses loaded files (pure; exported for tests). Duplicate ids across files are kept once. */
export function combineDatasetFiles(files: ReadonlyArray<{ name: string; text: string }>): BundledTrainingSet {
  const throws: DatasetThrow[] = [];
  const seen = new Set<string>();
  const problems: string[] = [];
  const names: string[] = [];
  for (const f of files) {
    const parsed = parseDataset(f.text);
    if (!parsed.ok) {
      problems.push(`${f.name}: ${parsed.error}`);
      continue;
    }
    names.push(f.name);
    for (const t of parsed.dataset.throws) {
      if (seen.has(t.id)) continue;
      // Belt and braces: a "no permission yet" throw must never be used from a public file.
      if (t.sourceKind === "pro-no-permission") {
        problems.push(`${f.name}: "${t.title || t.id}" is a pro clip without permission and belongs in datasets/private/ — skipped.`);
        continue;
      }
      seen.add(t.id);
      throws.push(t);
    }
  }
  return { throws, files: names, problems };
}

let cache: Promise<BundledTrainingSet> | null = null;

/** Loads (once) and validates the shipped training files. Never throws. */
export function loadBundledTrainingSet(): Promise<BundledTrainingSet> {
  cache ??= (async () => {
    const entries = Object.entries(FILES).sort(([a], [b]) => a.localeCompare(b));
    const files: Array<{ name: string; text: string }> = [];
    const problems: string[] = [];
    for (const [path, load] of entries) {
      const name = path.split("/").pop() ?? path;
      try {
        files.push({ name, text: await load() });
      } catch (e) {
        problems.push(`${name}: couldn't be loaded (${e instanceof Error ? e.message : String(e)})`);
      }
    }
    const res = combineDatasetFiles(files);
    return { ...res, problems: [...problems, ...res.problems] };
  })();
  return cache;
}

/** Number of shipped training files (known at build time, no download needed). */
export const BUNDLED_FILE_COUNT = Object.keys(FILES).length;
