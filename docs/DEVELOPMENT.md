# Development guide

For anyone changing the code (including future you). Read [ARCHITECTURE.md](ARCHITECTURE.md) first for the *why*; this file is the *how*.

---

## 1. Module boundaries

The code is split into layers. Arrows mean "may import from".

```
features/*  ──►  ui/   core/   data/   video/   content/
app/        ──►  features/ (lazy-loaded by routes), ui/
video/      ──►  core/
workers/    ──►  video/, core/
data/       ──►  core/ (types only), video/types.ts (types only)
content/    ──►  core/ (ids and types)
core/       ──►  nothing outside core/
```

| Folder | Rule |
|---|---|
| `src/core/` | **Plain TypeScript only.** No React, no DOM/browser UI, no Dexie, no imports from `features/`, `ui/` or `app/`. ESLint enforces this (`eslint.config.js`). Everything here is a pure function of its inputs, so it can be unit-tested in isolation and replaced piece by piece. |
| `src/features/<screen>/` | React screens. Keep them thin: call `core/` for calculations and `data/` for storage. Page styles go in a CSS Module next to the page (`Page.module.css`). |
| `src/ui/` | Shared components (`Button`, `Card`, `Badge`, `Notice`, `QualityBadge`, `InterpretationBadge`) and design tokens (`tokens.css`). Use the CSS variables (`var(--accent)`, `var(--space-3)`…) instead of hard-coded colours or sizes, so light/dark themes keep working. |
| `src/data/` | The only place that talks to IndexedDB. Other code uses the repository functions, not `db` directly (backup/storage code inside `data/` is the exception). |
| `src/video/`, `src/workers/` | Browser video handling and running the pose model off the main thread. |
| `src/content/` | Drills, resources, creators, coaching rules — **data, not code**, validated by zod schemas in `content/schema.ts`. |

**Routes** are in `src/app/routes.tsx`. Each page is lazy-loaded and must be the file's **default export**.

---

## 2. Contracts (shared types — change with care)

Several modules depend on these. Changing a field's meaning or removing it breaks other parts of the app and old backups. **Adding a new optional field is safe; renaming or removing is not.**

| Contract | File | Notes |
|---|---|---|
| `PoseFrame`, `Landmark`, `ThrowSetup`, `LM` indices | `src/core/pose/types.ts` | Normalised image coordinates (0–1, y down). 33 MediaPipe landmarks. |
| `DetectedEvent`, `THROW_EVENT_TYPES` | `src/core/events/types.ts` | Every event has a status (auto/manual/estimated/not-detected), uncertainty and confidence. |
| `Measurement`, `Quality` | `src/core/measurements/types.ts` | Every number carries kind, quality, reasons, method id and view. |
| Coaching input/output | `src/core/coaching/types.ts` | Interpretation confidence is separate from measurement quality. |
| `VideoMetadata`, pose runner options | `src/video/types.ts` | |
| `VideoAnalysisRecord`, `SettingsRecord` | `src/data/types.ts` | What's stored in the database **and in backup files**. |
| Repository functions | `src/data/repositories/*.ts` | `saveAnalysis`, `getAnalysis`, `listAnalyses`, `deleteAnalysis`, `countAnalyses`, `getSettings`, `updateSettings`. |
| Backup file format | `src/data/backup/schema.ts` | See [section 4](#4-backups). |
| `KEY_LABEL_EVENTS`, `ReferenceInfo` | `src/core/events/types.ts`, `src/data/types.ts` | The key moments a person can confirm as labels, and the reference-throw metadata. |
| Dataset file format | `src/data/dataset/schema.ts` | Labelled throws, skeleton only. See [datasets/README.md](../datasets/README.md). |
| Real-world timing | `src/core/timing` | Playback fps vs capture ("filmed at") fps. Core code always receives real-time frames + capture fps. |

If you add a field to `VideoAnalysisRecord` or `SettingsRecord`:
1. Make it **optional** (`newField?: string`) — old databases and old backup files won't have it.
2. Add it to the zod schema in `src/data/backup/schema.ts` as `.optional()`. (The schemas are "loose", so unknown fields are kept anyway, but adding it means it's validated.) A compile-time check in that file fails if the schema and the type drift apart.
3. If existing records need a value, add a database migration (next section).

---

## 3. Adding a database migration

The database is IndexedDB, managed by Dexie, defined in `src/data/db.ts`. Dexie upgrades a user's database automatically the next time they open the app, **but only if each version is defined correctly**.

**Golden rule: never edit an existing `.version(n)` block once it has been released.** Users' browsers already ran it. Always add a new version below.

Current version: **3**. Version 2 added `captureFps` (the "filmed at" frame rate); version 3 added two new
tables for Training mode, `trainingItems` and `appState` (see `db.ts`, `db.test.ts` and
`data/training/training.test.ts`). The example below shows the pattern as it was written for version 2 —
a new change would be version 4.

Example — adding version 2 that indexes `setup.view` and gives every analysis an empty `tags` list:

```ts
// src/data/db.ts
constructor(name = "disc-golf-companion") {
  super(name);
  this.version(1).stores({
    analyses: "id, createdAt, updatedAt, isSample",
    settings: "id",
  });
  // NEW — only list tables whose indexes change. The string lists INDEXED fields only;
  // you can store any other fields without listing them.
  this.version(2)
    .stores({ analyses: "id, createdAt, updatedAt, isSample, setup.view" })
    .upgrade(async (tx) => {
      await tx.table("analyses").toCollection().modify((a) => {
        a.tags ??= [];
      });
    });
}

export const SCHEMA_VERSION = 2; // bump this too
```

Then:
1. Add `tags?: string[]` (optional) to `VideoAnalysisRecord` in `src/data/types.ts`.
2. Add the field to `analysisRecordSchema` in `src/data/backup/schema.ts`.
3. In `src/data/db.test.ts`, extend the "opens a database created with the version-1 schema" test to check `tags` was added and nothing else changed. The file's top comment has the full pattern.
4. Think about backups: a backup made with schema version 1 can still be imported (the record just won't have `tags`, which is why the field is optional). Backups record their `schemaVersion`; one from a *newer* app is accepted with a warning.
5. Run `npm test`.

---

## 4. Backups

Code: `src/data/backup/` (start with the comment at the top of `backup.ts`).

```
createBackup()          → Backup object (all analyses + settings)
serializeBackup(b)      → JSON text;  downloadBackup(b) saves it as disc-golf-companion-backup-YYYY-MM-DD.json
parseBackup(text)       → { ok: true, backup, warnings } | { ok: false, error: { code, message, details } }
planImport(backup)      → { newRecords, identical, conflicting }   (reads the DB, writes nothing)
applyImport(plan, { conflict: "skip" | "replace" | "keep-both", restoreSettings? })
                        → { added, replaced, keptBoth, skipped, identical, settingsRestored, preImportBackup }
```

The file format (`formatVersion: 1`):

```json
{ "app": "disc-golf-companion", "formatVersion": 1, "schemaVersion": 1,
  "exportedAt": "2026-10-11T12:00:00.000Z", "analyses": [ ... ], "settings": { ... } }
```

Safety rules built in:
- A file with **any** invalid record is rejected entirely, with the record number and the problem.
- Nothing is overwritten silently. Same id + different content = conflict; the user chooses.
- "Replace" makes an in-memory backup of the current data first and the UI offers it as a download.
- If the data changes between preview and apply, the import is refused (`StalePlanError`).
- Thumbnails must be embedded `data:image/...` URLs (a web address would leak a request to another server).
- Importing settings keeps this device's `lastBackupAt` and heavy-model consent.

**Only bump `formatVersion`** if the envelope itself changes shape (e.g. a new top-level section that old apps can't ignore). Adding new optional record fields does **not** need a new format version.

Storage helpers (`src/data/storage.ts`): `requestPersistentStorage`, `getPersistenceStatus`, `getStorageEstimate`, `deleteAllData`, `markBackupDone`, `isBackupDue`. All return a fallback value instead of throwing when the browser lacks the API.

---

## 4b. Labelled throws, datasets and the detector benchmark

- A saved analysis becomes a **labelled reference** in its **Label** tab (`ReferencePanel`). Pressing
  Confirm stores `reference.labels[event] = { frame, confirmedAt }` *and* makes the event a hand mark.
  Moving, clearing or resetting that event removes the confirmation (reducer: `dropLabelUnlessAt`).
- `src/core/benchmark` is pure: `benchmarkThrows(throws, "blind" | "anchored")` runs the current
  detectors (`detectEventsRealTime`) on stored landmarks and `accuracyTable()` summarises errors per
  event × view. The in-app page (`src/features/accuracy`) and `npm run benchmark` (`scripts/benchmark.ts`,
  run with vite-node, which comes with Vitest) both use it.
- Dataset export/import: `src/data/dataset/`. Import adds new ids only (never overwrites).
- To tune a detector: change it in `src/core/events`, run `npm run benchmark` (and `npm test`), compare.
- **Training mode** (`src/features/training`, route `/training`) is the main way to label: a queue of
  clips (pose runs up to two clips ahead in the background), sticky clip details, keyboard labelling.
  Labelled throws go to `db.trainingItems` (`src/data/training`), **never** to `analyses`. Export:
  `exportTrainingBatch()` splits public throws from `pro-no-permission` ones; `folderSave.ts` writes
  them into the project's `datasets/` (and git-ignored `datasets/private/`) with the File System Access
  API, merging with what's there (`mergeDatasetThrows`), or the page offers a download.
- **Shipped training set:** `src/data/dataset/bundled.ts` lazy-loads every top-level `datasets/*.json`
  with `import.meta.glob` (one small chunk per file, not in the main bundle). The Labels & Accuracy page
  scores shipped + local batch + labelled analyses (one per id). `npm run benchmark -- --private` adds
  `datasets/private`.
- **Plug-in point for a future matcher/model:** `src/core/learning` — implement `EventGuesser`
  (`guess(GuessInput) → EventGuess[]`: pose frames + setup + fps → a frame and 0–1 confidence per key
  moment). Score it with `benchmarkGuesser()` + `accuracyTable()` against `currentDetectorsGuesser` on
  the training set; switch the Training page's pre-placed guesses (and later the app) to it only when
  it is measurably better. No template matching or learned model exists yet.

---

## 5. Adding content: drills, resources, coaching rules

Content lives in `src/content/` as typed TypeScript data files validated by zod schemas in `src/content/schema.ts`. Adding content means adding data — the engine and screens don't change.

**A drill**
1. Add an object to the right file in `src/content/drills/` (e.g. `backhand.ts`), following the existing entries and the `drillSchema` in `content/schema.ts`.
2. Give it a unique, stable, lowercase id (`"x-step-walkthrough"`). Rules and saved data refer to drills **by id**, so never change an id after release.
3. Write the description in your own words. Include safety notes where relevant.
4. Run `npm run typecheck` and `npm test`. The `Drill` type catches missing or misspelled fields; content tests (in `src/content/`) should check every entry against its zod schema and that ids are unique — add one if it doesn't exist yet.

**A resource or creator**
1. Add the creator (if new) in `src/content/creators/index.ts` and the resource in `src/content/resources/index.ts`.
2. Only use URLs you have checked on the creator's **own** channel or website, and record the date verified. Write an original summary — never copy descriptions or transcripts.

**A coaching rule**
1. Rules are data (`CoachingRule` in `src/core/coaching/ruleTypes.ts`): the measurements and events they need, which styles and views they apply to, a trigger threshold, and wording for each confidence level. They refer to measurements, events and drills **by id only**.
2. Thresholds are hand-picked placeholders until validated against real labelled clips — say so in a comment.
3. Add a test with a synthetic measurement that should trigger the rule and one that shouldn't.

**A measurement**
Add it to the catalog in `src/core/measurements/catalog.ts` (so rules can refer to its id), calculate it in `core/measurements/`, give it quality rules, and test it with synthetic poses.

---

## 6. Testing philosophy

Run everything with `npm test`; while working, `npm run test:watch`.

- **Core logic** (`src/core/`): unit tests with synthetic, hand-built inputs where the right answer is known (e.g. a right angle must measure 90°). Test all four style × hand combinations wherever left/right matters.
- **Data** (`src/data/`): tests run against a fake in-memory IndexedDB (`fake-indexeddb`, loaded automatically by `src/test-setup.ts`). Use `makeAnalysis()` / `resetDb()` from `src/data/testing/fixtures.ts`.
- **Screens**: smoke tests with React Testing Library inside a `createMemoryRouter`. Check that key content renders and the main actions work; don't test styling.
- Tests live next to the file they test: `thing.ts` → `thing.test.ts`.

**Important: software correctness is not biomechanical validation.** A passing test proves the code does what we *intended* (the angle formula is implemented correctly, events are ordered, a backup round-trips). It does **not** prove that a measurement reflects what the thrower's body actually did, that a detector finds the true plant-foot moment, or that a coaching rule is good advice. Those need real labelled clips, comparison against human-marked events, and published error figures (ARCHITECTURE.md §5, phase 4). Until then, numbers are labelled as 2D estimates with quality ratings, and rule thresholds are marked as placeholders.

---

## 7. Before you finish a change

```
npm run typecheck     # types
npm run lint          # rules, incl. core/ staying framework-free
npm test              # all tests
npm run build         # full production build
```

Never commit throw videos (`.gitignore` blocks `.mp4`/`.mov`). Don't add a new dependency without a reason that's written down (ARCHITECTURE.md §4).
