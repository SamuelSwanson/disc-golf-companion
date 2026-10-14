# Next session plan (written 2026-10-13)

Nothing from 2026-10-12/13 is committed or pushed yet. All the work is in the working tree.

> **Update 2026-10-13 (later):** step 0 is done. The ideal-ranges integration finished, and the full check passed on the combined tree: 935 tests, lint clean, build OK. Still waiting on the owner's OK to commit and push. Open question for the owner: a reach-back hold of 92 ms counts as "a split second" (limit 120 ms) but also as "just outside the target" (target ≤ 80 ms). Pick one limit.

## 0. First: check where we left off
- The last builder ("wire ideal ranges into review + drills") may not have finished. Check `git status` and `git diff`: the review using `describeTarget()`, ratio ids shown as %, drill `relatedMeasurementIds` links, and benchmark window values.
  - If it's unfinished, resume or redo that task.
- Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` on the combined tree. Two flaky UI tests (`live.test.tsx`, `TrainingPage.test.tsx`) were seen once each; check whether they still fail.
- Ask the owner before committing or pushing. When they agree, commit and push so the phone can test the live site.

## 1. Live scripts for every drill (agreed with the owner)
Read `docs/LIVE-COACH-AUTHORING.md` first. Split the drills across 2–3 parallel agents (backhand / forehand + general / workouts).
- **Technique drills** (power pocket, plant & hips, reach-back timing, standstill, x-step/run-up, forehand):
  - Default to a **coached sequence**: the coach calls each step and waits for it.
  - Tempo: slow / medium / game speed.
  - Add a **"Free reps" switch**: no step calls, one cue after each rep.
  - Add a "fire the hips to pull through" sequence (plant → hips fire → pull through, elbow up).
- **Workouts:** counted reps with form cues, not sequences.
- **Holds/balance:** a hold timer with cues.
- **Framing per drill:** upper-body drills don't need the feet in view.
- **Thresholds:** live checks take theirs from `src/core/measurements/idealRanges.ts`, so live cues and video analysis agree.
- **Decide:** keep the old slow-rep Power Pocket as well as the new sequence? Ask the owner.

## 2. Save Live Coach sessions to history
Done (2026-10-13): Dexie version 4 adds `liveSessions` (summary only). Shown on the dashboard and the drill page (pass-rate trend per check), included in backups and in "Delete everything". The "Free reps" switch and `idealRangeId` (live thresholds from IDEAL_RANGES) are also in; see docs/LIVE-COACH-AUTHORING.md.

## 3. Owner testing to collect feedback on
- Each live drill on a phone and a laptop: does the coach wait for each step, do the cues land on time, the "voice delay" number, whether the overlay covers the body, whether the glow is readable at 6 m, and whether reps are counted right.
- **Training mode:** label 20–30 side-view throws (plus some rear-view), then save into `datasets/`.

## 4. Once labelled throws exist
- Run `npm run benchmark` and the Labels & Accuracy page. Find the worst detector first.
  - Known issue: the hips-fire guess lands before plant on synthetic throws.
- Tune the provisional ideal ranges and the window bands against the real numbers.
- Then try template matching through the `EventGuesser` interface (`src/core/learning`). Keep it only if the benchmark shows it beats the current detectors.

## Open items for the owner
- The Anthem Disc Golf permission email (offered, not drafted yet). Pro-derived data stays in the git-ignored `datasets/private/` until permission.

## Live engine requests from the drill-script agents (2026-10-13)
Most important first:
1. **Per-view step detectors** (or one sequence per view). This lets sequences use the rear view for hip timing: fire-hips-pull-through, one-step-brace, standstill-ladder.
2. **Tempo-specific checks or limits.** The upper timing limits (plant→hips ≤ 60 ms, hips→shoulders ≤ 120 ms) can't be judged at slow tempo.
3. **Reach-back hold measured from the rep's own deepest point,** so live uses IDEAL_RANGES["reach-back-hold"].
4. **A release event,** for at-release elbow extension and lean checks.
5. **A plant-ankle position along the target line** (a real foot-slide check), a "change" aggregate (knee give), and allowing `step:<id>:end` in event names.
6. **A rear-view "disc line" measure** for reach-back-line-check; a view-independent "facing target" signal for finish-and-hold.
7. **Workout time-per-rep, x-step rhythm evenness, and keeping a few frames after rep-end.**
8. **Style-specific scripts** for drills tagged both backhand and forehand (standstill-ladder, plant-and-freeze, hips-lead-rotations).
9. **Rear-view live shoulder-arm and arm-torso angles** that refuse when the person turns.
10. **Forehand agent requests:**
    - Skip timing checks between called steps at slow tempo.
    - Keep finish holds at game speed.
    - A forehand plant-foot direction check (front-oblique).
    - A wrist-roll / disc-tilt measure.
    - DONE: live sessions now use the drill's own style (forehand drills no longer use the backhand plant leg); see `src/features/live-coach/lib/sessionStyle.ts`.

## Content fixes noticed
- `filming-setup` drill:
  - It says "neither side-on nor from behind" is a mistake, but forehands and Live Coach use a front-oblique view.
  - It should say its head-to-feet framing is for Video Analysis clips, since Live Coach drills may use head-to-hips or hips-to-feet framing.
  - For side-view Live Coach drills, it should mention standing with your chest toward the phone.
- `nose-angle-check-set` is deliberately not live-scripted: pose tracking can't see disc tilt.

## Status at end of 2026-10-13
All live scripts are written (23 drills scripted). The full check passes: 1024 tests, lint, build. Nothing committed or pushed yet; waiting on the owner's OK.
