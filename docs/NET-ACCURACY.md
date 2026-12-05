# Net accuracy, the net game and the whip score

Status: built in the web app, **not yet tried with a real camera**. Issues #63, #64, #65, #66. Last updated 2026-12-05.

## Net accuracy (`/net`, #63)
The phone stands behind the thrower, facing a practice net (about 3–5 m). Nothing is recorded or uploaded; nothing is saved.

1. Tap **Start the camera**.
2. Tap two opposite corners of the target. One target is a 1 ft square; the game uses a 3 ft square split into 9 cells.
3. Throw, then **tap where the disc hit**. The app says "Hit." or "Miss. 8 in left." and keeps the throws on screen.
4. After 4 or more throws it reports a drift ("Your throws drift right by about 4 in.") when the average miss is 2 in or more.

How the distances work (`src/core/net/geometry.ts`): the two taps give the cell size on the picture; one cell is 1 ft, so a miss in the picture converts to inches. Perspective is ignored, so keep the phone level, behind the thrower and square to the net. The page says these are estimates.

**Auto-detect (beta, off by default):** with a target set, the "Auto-detect (beta)" button makes the page watch the picture for a small disc-sized patch moving steadily and stopping (`src/core/net/impact.ts`). It only *suggests* a spot (a dashed ring and "Hit spotted. Use it / Ignore"); you can always tap the real one. Tuned on synthetic frames only, so expect misses and false alarms until it has been tried on real net footage at 30–60 fps.

## The net game (#64)
Pick **Game**. The coach calls a cell ("Top left."), you throw, tap the hit, and it scores: 1 point a hit, +1 once three in a row have hit. 10 throws. Short spoken lines only (the quiet coach). Logic: `src/core/net/game.ts`, flow: `src/features/net/lib/netFlow.ts`.

## Whip score (#65)
"The plant leg and hip are the handle: when they stop, the hand whips through." From a test throw (`src/core/whip/whip.ts`), three parts, each 0–100:

| Part | Measures | Placeholder rule |
|---|---|---|
| Order | Do hips → shoulders → elbow → hand peak in that order? | A link may peak 15 ms early; credit fades to 0 over 150 ms |
| Hand speed-up | Hand peak speed ÷ elbow peak speed | 1× = 0, 1.6× or more = 100 |
| Plant brake | How much the body's forward travel has stopped when the hand peaks | A 70% drop or more = 100 |

It is an **estimate from one camera** (2D, and the hip and shoulder turn leans on the model's rough depth). Every number above is a placeholder, checked on synthetic throws only. It shows on the results screen as a "Whip" card, with one short line for the weakest part ("Hips first, then arm." / "Stop the hip." / "Let it whip.").

## TechDisc numbers (#66)
There is no TechDisc API, so the numbers come from the Throws page (manual or CSV import). On the net page, **Match with TechDisc numbers** pairs each net throw with the nearest imported throw within 20 s (`pairByTime`) and, with 5+ pairs, says what lines up with where the throws went ("Throws with more hyzer angle (9° vs 3°) went right, by about 5 in more."). It compares numbers with outcomes only; it uses no flight physics. With few throws it says there isn't enough yet.

## For the TechDisc pitch
What the demo shows: aim-and-hit scoring on a net, a game, drift, and the body-plus-disc pairing. What TechDisc data would add: the release numbers explain *why* a throw missed, and the same numbers could feed a flight simulator (#26) later.
