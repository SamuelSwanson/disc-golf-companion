# Guided Session

Status: built in the web app (issues #47–#51), **not yet tried on a real camera or phone**. Last updated 2026-10-24.

## Why
Testers said filming and uploading is a chore, and most people have no tripod. The Guided Session is the main flow now: a hands-free, audio-led session of about 10 minutes. You only look at the screen at the end. It's built in the web app first so it can be tried on a computer and shared with testers easily; mobile comes later.

## The flow (`/session`)
1. **Setup.** The voice talks you into frame. The phone never moves: every correction asks *you* to move ("take a few steps back").
2. **3 test throws.** A live wrist-speed trigger spots each throw. The camera frames around it are kept at full frame rate, run through the full pose model and the Video Analysis pipeline, and scored. The throwing hand, the style and the target side are worked out from the throws, said once, and can be corrected.
3. **Plan.** The voice says your score, the main thing to work on, and two drills.
4. **Drills.** Each runs in a view that needs no turn when it can; otherwise the voice says how to turn. Coached-sequence drills go slow → medium → game speed.
5. **3 retest throws**, then **before/after**: both scores, whether the change is bigger than your throw-to-throw wobble, and what changed per target range. The summary is saved to the history (no video, no pose frames).

Hands-free control: raise a hand above your head and hold it (≈1 s) = next. Spoken commands are an opt-in, because Chrome and Edge send speech-recognition audio to their makers.

## Where the code is
| Piece | File |
|---|---|
| Throw trigger | `src/core/session/throwTrigger.ts` |
| Score, session score, before/after | `src/core/session/score.ts` |
| Hand / style / target guess | `src/core/session/throwerGuess.ts` |
| What to work on across throws | `src/core/session/findings.ts` |
| Drill plan, view choice, turn lines, tempo ladder, per-range change | `src/core/session/plan.ts` |
| Spoken-command parser, raise-hand gesture | `src/core/session/commands.ts` |
| Rolling camera-frame buffer | `src/video/frameRing.ts` |
| Session controller (state machine) | `src/features/session/lib/controller.ts` |
| Page | `src/features/session/SessionPage.tsx` |
| History table | `guidedSessions` (database version 5), included in backups |

## Placeholder numbers to tune with real throws
- Throw trigger: peak wrist speed ≥ 3 body-heights/s, cooldown 2.5 s. **If it misses throws**, the "score the last 3 seconds" button (or saying "you missed it") is the fallback.
- Clip: 2.0 s before the fastest wrist moment, 0.7 s after. The buffer keeps 4.5 s of 480-px-wide frames, only while test throws are collected (≈ 140 MB at 60 fps).
- Score: target = 1 point, watch = ½, outside = 0. Weighted by how well the view shows each range (best 1, usable ¾, rough ½); low-quality values count half. At least 4 ranges are needed.
- Before/after is called clear when the change is ≥ 8 points **and** at least half the larger throw-to-throw spread.
- Hand/style: the faster wrist must be 1.3× the other; the lead foot must be ≥ 0.08 body heights ahead at release (side view). The style cue assumes the app's plant-foot table (backhand plants the throwing-side foot). Check this against real forehands.
- Raise-hand: wrist ≥ 0.12 body heights above the nose for 0.9 s.

## Known limits
- Laptop webcams are usually 30 fps, so timing ranges get "low" quality and count for less.
- From behind (rear view), the hand/style guess is never confident; the coach keeps your settings.
- The front view (facing the phone) is only used for drills where the disc isn't released.
- **Before mobile:** check that `createImageBitmap` resizing works on iOS Safari. If it ignores the size, the buffer holds full-size frames (several times the memory). Drawing to a small canvas instead would avoid that.
