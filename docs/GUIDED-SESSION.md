# Guided Session

Status: built in the web app (issues #47–#51, quiet coach #53, plan days #57), **not yet tried on a real camera or phone**. Last updated 2026-11-05.

## Why
Testers said filming and uploading is a chore, and most people have no tripod. The Guided Session is the main flow now: a hands-free, audio-led session of about 10 minutes. You only look at the screen at the end. It's built in the web app first so it can be tried on a computer and shared with testers easily; mobile comes later.

## The quiet coach (#53)
A chatty voice gets annoying, so every spoken line follows these rules:
- A line is a few words (5 or fewer where possible, never more than 8). No greetings, recaps or chains of praise.
- The voice only speaks when you have to act: move, turn, throw, start, stop. It never explains why. The one exception is a drill's how-to (below).
- Scores, reasons, numbers and detail go on the screen (the caption under the camera, the drill card, the results), not into the voice.
- Drills: at most one cue per rep, only when something is off. A good rep gets silence, or short praise now and then (the first clean rep, then every third). The same fault on two reps in a row is said once, then the coach stays quiet for a rep (`src/core/live/engine.ts`). Every drill cue is at most 6 words (checked by the content schema).
- **Drill instructions are read out** (owner decision, 2026-11-05, reversing that part of #53): the person stands metres from the phone with the camera on them and can't read the screen. Every time a drill starts, the coach reads its how-to (the Live Coach script view's `instructions`) in full, then the drill's safety line (once per drill), then the short start line ("Slow. Go."). No filler: no "That's set up", no intro, no "We'll start slow". Raising a hand or saying "next" during this skips the rest and starts the reps, so people who know the drill aren't stuck listening. This is the only long speech; the same applies on the Live Coach page (its "Start now" button skips the brief there).

In code, a line is `{ say, show }` (`Spoken` in `plan.ts`): `say` is what the voice says, `show` the full text on screen (an empty `say` is only shown). A drill's how-to lines are marked `long`; the session report logs them as `brief` and everything else said as `say`, and the tests check every `say` line's length.

| When | Said | Shown |
|---|---|---|
| Start | "Prop the phone up, then step back." | Where to put the phone and how to stand |
| Setup corrections | "Step back." / "Come closer." / "Step into the picture." | What is wrong ("Head cut off: step back, or tilt the phone up") |
| Facing the phone | "Turn side-on to me." | "You seem to be facing the phone. Turn side-on to the phone…" |
| Ready, first throw | "Side on. Throw one." | "You're set. I can see you from the side. Make 6 throws…" |
| Throw spotted | "Got it." | |
| Each scored throw | "Throw two." | The score, one thing it saw, and on the retest the score before |
| Throw not scored | "Stay fully in the picture." | Why, and how to fix it |
| After 3 throws | "Turn your back to me." | "That's the side view done. Now 3 from behind." |
| Never turned | "Skipping the back view." | Why |
| Plan | "Test done." (+ "Drill one or two?" with spoken commands) | Score, main thing to work on, the drills, how to move on |
| Drill | "Drill one: Pocket-Pause Throws." (+ the turn), then **the drill's instructions and safety line, read out in full**, then "Slow. Go." | The same instructions and safety line (they stay on the drill card) |
| Tempo ladder | "Faster now." / "Game speed now." | The tempo on the drill card |
| Drill done | "Drill done." | "Say one more to go again." |
| Retest | "Retest. Back to your spot." (+ the turn) | |
| End | "Up 9. Check your phone." (a clear change) or "Done. Check your phone." | Before/after, each side, biggest improvement |
| Pause / resume | "Paused." / "Back to it." | How to resume |

## The flow (`/session`)
1. **Setup.** The voice talks you into frame. The phone never moves: every correction asks *you* to move ("take a few steps back"). While you stand ready to throw, the coach works out where the phone is from which way your head points (you look at your target): head side-on = the phone sees you from the side, back of your head = from behind. It says so once, with the first throw ("Side on. Throw one."; the screen says "I can see you from the side"). Facing the phone isn't a test-throw view, so then it asks you to turn ("Turn side-on to me."), once, and waits up to 8 s.
2. **6 test throws: 3 from the side, 3 from behind.** It starts with the view you're already standing in ("Side on. Throw one."). A live wrist-speed trigger spots each throw. The camera frames around it are kept at full frame rate, run through the full pose model and the Video Analysis pipeline, and scored for the view it was filmed from. After 3 scored throws (or 6 tries) the voice says "Turn your back to me." (the screen: "That's the side view done. Now 3 from behind."; the phone stays put), checks the turn like a drill setup, then "Throw one.". If you still clearly stand the first way after being asked twice (and 8 s), it says "Skipping the back view." (the screen says why) and carries on with what was scored.

   The throwing hand, the style and the target side are worked out from all the throws, shown (not said), and can be corrected (every throw is then re-measured for its own view). Each first-view throw's run-up is checked for the camera view too: if those throws clearly show the other view (two throws when the setup stance had already decided), the coach switches, re-scores them, and the other view comes second.

   Nobody has to pick anything: hand, style and camera angle start on "worked out automatically". The intro's "Set them myself" opens the old pickers ("Start the test throws" side-on or back to the phone); picking one there makes it your choice (and stops the coach changing it), and "Work them all out for me again" hands them back.
3. **Plan.** The voice says "Test done."; the screen shows your score ("62 out of 100: 58 from the side, 66 from behind"), the main thing to work on (from both views), and two drills.
4. **Drills.** Each runs in a view that needs no turn when it can (you're still in the second test view); otherwise the voice says how to turn ("Turn your back to me."). If you still clearly stand the old way a few seconds after that, it says the turn once more and waits up to 8 s (the retest does the same). The voice says the drill's name, then reads the drill's instructions and safety line, then "Slow. Go." (or "Go."); raising a hand or "next" skips the reading. The instructions also stay on the drill card. Coached-sequence drills go slow → medium → game speed ("Faster now.", "Game speed now.").
5. **Retest: the same views again** (3 + 3, starting with the view you're in after the drills; only the views the test throws scored), then **before/after** (said: "Up 9. Check your phone." for a clear change, else "Done. Check your phone."; shown: the combined score, whether the change is bigger than your throw-to-throw wobble, a Side / Back breakdown, and what changed per target range). The summary is saved to the history (no video, no pose frames), with each view's own scores.

**Your angles** (on the summary, under the score): the test throws at five key positions: reach-back, plant, power pocket, release, finish. Chips across the top (a dot for the worst status there), one stick figure of your pose at that moment (from the view that sees it best, the throw with the middle value) with angle arcs, and up to three rows: Leg (front-knee bend at plant), Hips (upper-body lean over the hips at plant and release) and Arm (upper arm vs torso in the power pocket, arm straight through at release). Each row is the middle value of that view's throws, judged against the ideal range (On target / Close / Fix); Close and Fix link to a drill from the coaching rule on that range. Reach-back and finish have no angle ranges yet, so they show only the figure. Nothing extra is saved to the history.

Camera problems (issue #59): before Start, the screen says what the camera is for (nothing recorded or uploaded); while starting, it shows "Starting the camera…" then "Loading the coach…" with a moving bar; if the camera can't start, each reason (blocked, busy, none found, not https, the coach didn't load) says what to do, with one Try again (`src/features/session/components/StartStatus.tsx`). If the camera stops mid-session (on /session or /day), everything pauses without a word and the screen offers "Turn the camera back on" (`restartCamera()`), which carries on where it was.

Hands-free control: raise a hand above your head and hold it (≈1 s) = next. Spoken commands are an opt-in, because Chrome and Edge send speech-recognition audio to their makers.

## Where the code is
| Piece | File |
|---|---|
| Throw trigger | `src/core/session/throwTrigger.ts` |
| Score: one throw, each view, the combined score of both views, before/after | `src/core/session/score.ts` |
| Hand / style / target guess | `src/core/session/throwerGuess.ts` |
| Camera view guess (side / rear / front) from the stance and from each throw's run-up | `src/core/session/viewGuess.ts` |
| What to work on across throws | `src/core/session/findings.ts` |
| Your angles: key positions, angle rows, stick figure, drill per range | `src/core/session/keyPositions.ts`, `src/features/session/components/KeyPositionsCard.tsx` |
| Drill plan, view choice, turn lines (`Spoken`: said / shown), tempo ladder, per-range change | `src/core/session/plan.ts` |
| Spoken-command parser, raise-hand gesture | `src/core/session/commands.ts` |
| Rolling camera-frame buffer | `src/video/frameRing.ts` |
| Session controller (state machine) | `src/features/session/lib/controller.ts` |
| What the coach says and shows | `src/features/session/lib/wording.ts` |
| Page | `src/features/session/SessionPage.tsx` |
| History table | `guidedSessions` (database version 5), included in backups. Per-view scores (`views`, `viewChanges`) are optional fields, so older one-view sessions still load |
| 2-week plan generator, plan progress | `src/core/plan/` (issue #55) |
| Today screen, "Make my 2-week plan" | `src/features/plan/` (issue #56); home (`/`) shows Today while a plan runs |
| Plans table | `plans` (database version 7: plan + each day's `completedAt`, and a hands-free day's `summary`), included in backups |
| A plan day run hands-free | `/day`: `src/features/plan/DayPage.tsx` (issue #57), the controller's plan-day mode (`setPlanDay`, `beginDay`, `finishDay`), `finishPlanDay` in `src/data/repositories/plans.ts` |

## The 2-week plan
After the throw test, "Make my 2-week plan" writes 13 practice days and a day-14 retest for the top 1–2 fixes, saves it and goes to Today.
- Every practice day: about 10 minutes, 2–3 drills, easy and **no equipment** (only drills whose `drillGear()` is `["none"]`, with a Live Coach script, not "advanced", not a workout). No rest or light days.
- Tempo: slow (days 1–5) → medium (6–9) → game speed (10–13). Reps per drill are capped (slow 8, medium and game 10) and sized so the day fits about 10 minutes.
- Drills per fix: the rule's own drills, then drills on the same measurements, topped up with drills on the same topics to at least 4. The first fix's drills rotate two a day (each drill on two days running), the second fix adds one, avoiding yesterday's. Two fixes with fewer than 6 drills between them share one rotation, two a day.
- Today's Start runs the day hands-free (below) and ticks it off at the end. "Mark today done" is still there as a quiet fallback (no camera, say). Day 14's Start opens `/session`; a throw test saved after day 13 finishes the plan with a before → after, and its summary offers the next plan.

### A plan day, hands-free (`/day`, issue #57)
Start on Today opens `/day` and starts straight away (the tap also primes the voice; opened directly, `/day` shows the day and one Start). It's the Guided Session controller in a "plan day" mode (`setPlanDay`): no test throws, no plan screen, no retest, and only the live pose model is loaded.
1. **Setup + drill 1.** "Phone up. Step back." then "First: Hip-Hinge Posture Holds." and how to stand for that drill's view ("Turn side-on to me."; the phone never moves). The usual setup corrections ("Step back.", "Come closer.") follow until you're in frame. The first drill runs in its first (most useful) view; each later drill in the view you're already in when it can, otherwise the turn line.
2. **Each drill.** The how-to and safety line are read out in full, then "Slow. Go." (coached-sequence drills: the day's tempo, kept for the whole drill, no slow → game ladder) or "Go." (holds and other drills). The plan's rep count is the target. Live cues as in any drill (at most one per rep). Two reps from the end, "Last two." when that rep got no cue of its own. When the reps are done it moves on by itself: "Next: Reach-Back Line Check." (+ the turn if needed), and so on. Raise a hand / "next" / Skip: during the how-to, skips it; during setup or reps, ends that drill.
3. **End.** "Day four done." The day is ticked off (`completedAt`) with a small summary on the day (`summary`: start and end time, reps / target / done or skipped per drill; no video, no pose frames), and the Day-done screen shows (the strip, minutes practised, "Start day 5 now"). Ending with no reps at all says "Done." and doesn't tick the day off. Pause → "End the day here" ends early (ticked off if any reps were made).

Said lines on a plan day are 5 words or fewer (the how-to aside); drill names are said short (at most three words, no "(Live)" or "(Tennis Style)"). The screen while it runs: the drill name, "Drill 1 of 3 · slow", "3 of 8" reps, the last cue big, a bar for the day's reps, Pause (and a quiet Skip).

## Placeholder numbers to tune with real throws
- Throw trigger: peak wrist speed ≥ 3 body-heights/s. It then waits for the follow-through to finish (both wrists below 1 body-height/s for 0.4 s, or 1.5 s after the peak at most) and traces the arm motion back to where it started (the reach-back; short pauses under 0.25 s, like turning at full reach-back, don’t end it; at most 2.5 s back). Cooldown 1.5 s after that. **If it misses throws**, the "score the last 3 seconds" button (or saying "you missed it") is the fallback.
- Clip (`THROW_CLIP_PARAMS`): from 0.5 s before the arm motion started to 0.25 s after it settled, but at least 1.5 s before and 0.7 s after the fastest moment, and at most 2.5 s before and 1.5 s after. A throw found by hand: 2 s before, 1 s after. The buffer keeps 4.5 s of 480-px-wide frames, only while test throws are collected (≈ 140 MB at 60 fps). The session report logs each clip’s length.
- Test sets: 3 scored throws per view (`TEST_THROWS`), side and rear (`TEST_VIEWS`), at most 6 tries per view (`MAX_ATTEMPTS`).
- Score: target = 1 point, watch = ½, outside = 0. Weighted by how well the view shows each range (best 1, usable ¾, rough ½); low-quality values count half. At least 4 ranges are needed.
- Each view's score: the median of its throws. The **combined score** counts every target range once, from the view that sees it best (best > usable > rough; a tie goes to the view that measured it in more throws, then side): the median of that view's per-throw points for it, weighted like one throw. A view with no scored throw doesn't count. (Rule in `src/core/session/score.ts`.)
- Before/after is called clear when the change is ≥ 8 points **and** at least half the larger throw-to-throw spread (for the combined score: the larger of the two views' spreads). If the retest scored fewer views than the test throws, both combined scores are rebuilt from the views both have. "What changed" compares each range from the same view, the best one both sets measured it from.
- Hand / style from several throws: the majority, where an unsure guess (every rear-view guess) counts half a vote.
- Standstill throws (no step): when no plant step is found but the plant foot was seen staying put for the 0.8 s before the arm’s fastest moment, the other moments are searched from 200 ms before that moment instead of from the plant. Plant-timed checks (knee at plant, plant → hips, stride, head movement) are skipped, so a standstill throw is scored on fewer checks (reach-back and arm angles). Thresholds: `PLANT_PARAMS.standstillLookMs`, `standstillAnchorMs`.
- Hand/style: the faster wrist must be 1.3× the other; the lead foot must be ≥ 0.08 body heights ahead at release (side view). The style cue assumes the app's plant-foot table (backhand plants the throwing-side foot). Check this against real forehands.
- Raise-hand: wrist ≥ 0.12 body heights above the nose for 0.9 s.
- Camera view (all in torso lengths, shoulder midpoint → hip midpoint):
  - Head turn (0 = face or back of the head square to the camera, 1 = profile) ≥ 0.6 = side; ≤ 0.35 = front or rear; in between = unsure. It's how far the nose sits off the middle of the ears against how far apart the ears look; the head must look ≥ 0.08 torso lengths across.
  - Front or rear, by three votes: nose and eyes visibility ≥ 0.8 (front) or ≤ 0.5 (rear); the shoulders' left/right order once they look ≥ 0.25 wide; the nose ≥ 0.05 nearer or further than the ears in the model's depth. Any disagreement = unsure. Front also needs the shoulders ≥ 0.4 wide (a face turned to the phone above a side-on body is someone looking at the phone).
  - Live: 1 s of poses, 70% of usable frames must agree with the medians, at least 8 usable frames; the answer must hold 1 s more. Each throw uses the first 60% of its clip.
  - Setup waits up to 4 s past "ready" for the stance to show the view (then the throws decide), 3 s after its instructions before pointing out a stance that doesn't match, and up to 8 s for the turn.

## Known limits
- Laptop webcams are usually 30 fps, so timing ranges get "low" quality and count for less.
- From behind (rear view), the hand/style guess is never confident; it counts for little next to the side-on throws, and with only rear throws the coach keeps your settings.
- "What to work on" ranks a problem by its share of the throws from the view it showed in most (3 of 3 from behind beats 2 of 3 from the side), since some problems only show from one side.
- The skip-a-view check relies on the stance guess. From behind it's often only "unsure", so someone asked to turn side-on who stays with their back to the phone may not be caught: their throws are then scored as side-on.
- The camera view guess assumes you look at your target while you stand ready and run up. Someone looking at the phone (to listen, or to check the screen) can look like "facing the phone": side-on with your chest to the phone and your face to it is the same picture as facing it. The coach then asks you to turn only once per setup and carries on after 8 s.
- From behind, the pose model may still report a clearly seen face, or label the body as if it faced the camera. Then the view guess is only "unsure" and the coach keeps the side view until the throws show otherwise. How faint the face really is from behind is the first thing to check on real footage.
- A view guess needs the head and torso in the picture, so drills framed from the hips down never get a turn check.
- The front view (facing the phone) is only used for drills where the disc isn't released.
- Buffered frames are drawn onto a small canvas first, so their size (and memory) is the same in every browser. On phones, still watch memory over a full session alongside the two pose models.
