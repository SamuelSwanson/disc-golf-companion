# Next session plan

> **2026-12-05: MVP direction.** Camera-only, no accounts. New in this branch: net accuracy + game (`/net`), whip score, TechDisc-number pairing (see `docs/NET-ACCURACY.md`), and the first cuts of the session-controller cleanup (#67: `types.ts`, `results.ts`, `speechMemory.ts`). Still to do: hosting + merge (#68, needs the owner's Cloudflare), real-camera tuning (#58), automatic net hit detection, more controller splitting.

> **2026-10-24: product pivot.** The hands-free **Guided Session** (test throws → drills → retest, before/after score) is now the main flow. See `docs/GUIDED-SESSION.md` and milestone "0. Guided Session (hands-free)" (#47–#51). It is built on branch `guided-session` (local, not pushed) but **untested on a real camera**.
>
> Start of next session:
> 1. Ask the owner for laptop test notes and **session report files** ("Download session report"; skeleton and log only). Tune the placeholder numbers in `docs/GUIDED-SESSION.md` from them: throw trigger, score weights, hand/style cues.
> 2. Recorded clips can replay a session ("Testing tools" → video file), to check a change on the same throws.
> 3. Hosting (#20) is prepared for Cloudflare Pages (README §9). The owner connects the repo in the Cloudflare dashboard. Each branch gets a preview link for testers once it's pushed.
> 4. Waiting for real data: rear-view versions of sequence drills (#9), forehand plant-foot check. Mobile after the laptop flow feels right.

> **2026-10-15: work is tracked in GitHub Issues now** (40 issues in 5 milestones; `gh issue list`). This file is background. The repo is **private**, so the GitHub Pages site is offline until hosting moves to Cloudflare Pages (issue #20). The owner has a Cloudflare account and plans to get a domain.

Last updated 2026-10-14. Everything is committed and pushed, and the live site is up to date.

## Where things stand
- **Live Coach:** 23 drills have live scripts, plus the new "Fire the Hips to Pull Through" drill.
  - Coached sequences with slow / medium / game tempo, and a Free reps switch.
  - Framing per drill, a minimal overlay, and session history.
  - Reach-back steps never pause (`passThrough`), following the owner's split-second rule.
- **Video analysis:**
  - A "Filmed at" fps setting for slow-motion clips.
  - New power-pocket and Hips fire moments, each with its own review step.
  - One ideal-ranges table (`src/core/measurements/idealRanges.ts`) drives the targets in the review and in live cues.
  - Window (multi-frame) measurements.
- **Training mode** and the Labels & Accuracy page exist, but **the owner is not labelling for now.** Improve detection from their feedback instead (see step 3).
- **Research:** `docs/RESEARCH-THROWING-BIOMECHANICS.md` (2026-10-13) has sources for every number and proposed target changes. Spot-check the cited sources before relying on a number.
- **Checks:** 1024 tests pass; lint and build are clean. Nothing has been tried on a real phone or with real clips yet.

## Start of next session
1. **Ask the owner for their testing notes** (live drills and video analysis). Fix what they found first.
2. **Research decisions.** Apply only what the owner approves:

   | # | Proposed change in idealRanges.ts | Owner decision |
   |---|---|---|
   | 1 | `hips-before-shoulders` target 10–120 → 15–80 ms, watch 0–150 (pitching shows a peak-to-peak gap of about 24 ms) | ? |
   | 2 | `plant-knee-give`: target ≥ 0° (holding or straightening the front knee counts as good); fault edge unchanged | ? |
   | 3 | `plant-knee-at-plant` target 145–175 → 130–175°, watch 120–180 | ? |
   | 4 | `plant-to-hips-fire` −20..+60 → −40..+40 ms. Coaching call: may the hips start turning just before the foot lands, as pitchers' do, or keep "land first, then fire" strict? | ? |
   | 5 | Forehand-specific ranges: plant foot roughly at the target (0–35° toward closed), forehand arm–torso ≥ 70° | ? |

   - The smaller proposals are in the research file (reach-back peak up to 30 ms before plant, arm–torso soft max of 115°, power-pocket elbow about 90°).
   - After changing ranges, run the tests. Live cues update automatically through `idealRangeId`.
3. **Detection improvement without a labelling session:**
   - Make the owner's moment corrections in normal Video Analysis count as labels in the accuracy report (opt-in; they're already stored as manual events).
   - When the owner reports "X was off on this clip", they export that analysis (skeleton only). Read the signals frame by frame and fix the detector.
   - Known issue: the hips-fire guess lands before plant on synthetic throws.
4. **Live engine improvements** (requests from the drill-script agents, most important first):
   1. Per-view step detectors, so sequences can use the rear view for hip timing (fire-hips-pull-through, one-step-brace, standstill-ladder).
   2. Tempo-specific checks: skip timing checks between called steps at slow tempo, and keep finish holds at game speed.
   3. Reach-back hold measured from the rep's own deepest point, so live can use IDEAL_RANGES["reach-back-hold"].
   4. A release event, for at-release elbow and lean checks.
   5. Plant-ankle position along the target line (foot slide), a "change" aggregate (knee give), and allowing `step:<id>:end` in event names.
   6. A rear-view "disc line" measure; a view-independent "facing target" signal.
   7. Workout time per rep, x-step rhythm evenness, and keeping a few frames after rep-end.
   8. Style-specific scripts for drills tagged both backhand and forehand.
   9. Rear-view live shoulder–arm and arm–torso angles; a forehand plant-foot direction check (front-oblique); wrist-roll / disc tilt.
5. **New drills from the research:** 9 camera-checkable ideas borrowed from pitching, batting and boxing, listed in the research file. Ask the owner which ones they want.

## Content fixes
- `filming-setup` drill:
  - Allow the front-oblique view (forehands and Live Coach use it).
  - Say its head-to-feet framing is for Video Analysis clips.
  - Mention standing chest-to-phone for side-view Live Coach drills.
- `nose-angle-check-set` stays unscripted on purpose: pose tracking can't see disc tilt.

## Open questions for the owner
- The reach-back "split second" target: 80 ms (current) or 120 ms?
- Keep the old slow-rep Power Pocket alongside the coached sequence?
- The Anthem Disc Golf permission email (offered, not drafted). Pro-derived data stays in the git-ignored `datasets/private/`.

## Later: bigger features
See `docs/FUTURE-DISC-TRACKING-AND-COURSES.md` (2026-10-15): camera disc tracking (speed, launch, nose, hyzer, spin with tape markers), our own flight simulator, and 3D holes from elevation data or drone scans. Do these after detection and drill refinement.
