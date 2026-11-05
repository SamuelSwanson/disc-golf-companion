# Writing a Live Coach script

A drill becomes live-coachable when it has a `live` field (type `LiveScript`, `src/core/live/types.ts`;
schema `src/content/liveSchema.ts`). This guide covers everything a script can say. The three worked
examples are in `src/content/drills/live.ts`.

All thresholds are **placeholders** until checked on labelled clips. Every number is a 2D estimate
from one camera. Say so in `limits`.

`npm test` checks every script: the schema, plus `validateLiveScript` (`src/core/live/validate.ts`),
which rejects anything that needs body parts the view's framing doesn't show, values that can't be
measured from that camera position, a missing target side, and unknown events, steps or checks.

## 1. Shape of a script

```ts
live: {
  repType: "slow-rep",          // hold | slow-rep | full-speed-rep | workout-rep | sequence
  intro: "…",                   // shown before the first view's reps in Live Coach (not spoken)
  safety: "…",                  // one short line, read out once before the first view's reps
  limits: "…",                  // honest: what the camera can and can't judge here
  views: [ /* in the order to do them; the first is the most useful */ ],
  checks: [ /* in priority order: when several fail, the first one is cued */ ],
  sequence: { … },              // only for repType "sequence"
  nextDrillId: "…",
}
```

### Rep types

| repType | Use for | Cues |
|---|---|---|
| `hold` | Positions and holds (plant-and-freeze, "hold your finish for 2 s") | Live while holding; the rep number is said when `rep.holdMs` is reached (time to let go) |
| `slow-rep` | Slow-motion technique reps | Live during the rep for live checks; after the rep for window checks |
| `full-speed-rep` | Standstill throws, x-step / run-up at speed | One short cue after each rep, never mid-movement |
| `workout-rep` | Band, strength, mobility sets | At most one short cue after each rep (the count is on screen) |
| `sequence` | The coach calls each step and waits for it (section 6) | Calls during the rep, one feedback cue after |

**The quiet coach** (issue #53): at most one fault cue per rep, only when something is off. A good
rep gets silence, or a short praise now and then (the first clean rep, then every third). The same
fault on two reps in a row is said once, then the coach stays quiet for a rep. Every spoken cue
(faults, `pass`, `fixed`, `cantSee`, step calls, `reCue`, `readyCue`) is at most 6 words
(`MAX_CUE_WORDS`, checked by the schema): say what to do, never why. "Firm up the front leg.", not
"The knee kept folding. Firm up the front leg." Reasons and numbers belong on the screen.

## 2. Views and framing

```ts
{
  view: "side",                 // side | rear | front
  framing: "upper-body",        // full-body (default) | upper-body | lower-body
  requiredLandmarks: ["throw-elbow"],  // optional: setup won't finish until these are clearly seen
  repTarget: 8,
  placement: "Put the phone …", // shown; include distance and height
  instructions: "…",            // read out in full before the reps (the person can't read the screen), then "Go."; also shown
  rep: { … },                   // how a rep is detected (not for sequence drills)
  needsTarget: true,            // side view checks that need to know which way the target is
}
```

**Framing** decides what setup asks for and what checks may use:

| framing | Shows | Setup says | Body size measured from |
|---|---|---|---|
| `full-body` | head → feet | "Frame your whole body, from your head to your feet." | nose → ankles |
| `upper-body` | head, shoulders, elbows, wrists, hips | "Frame yourself from the head to the hips." | torso length (shoulder mid → hip mid) ÷ 0.34 |
| `lower-body` | hips, knees, ankles, feet | "Frame yourself from the hips to the feet." | thigh + shin length ÷ 0.55 |

Pick the **tightest** framing that shows everything the checks need. A tighter frame lets the
person stand closer, so the joints that matter are bigger in the picture and track better. Example:
the power pocket only needs shoulders, elbows and hips → `upper-body`, phone 3–5 m away at chest
height. A plant-knee check only needs hips to feet → `lower-body`, phone at knee height.

All "bh" (body-height) numbers stay in nose-to-ankle units whatever the framing, so thresholds
don't change when you change framing. Setup calibrates the size while the person stands still.

### Choosing a view

| What you want to judge | View | Why |
|---|---|---|
| Elbow ahead of / behind the chest line, arm–torso angle | side, chest to phone | the arm angle faces the camera |
| Knee bend, trunk lean, knee over foot, reach-back, hand position | side | these move across the picture |
| Plant-foot direction (open / closed) | rear (or front) | the foot's sideways direction is seen at full size |
| Hip / shoulder turn timing, knees caving in | rear or front | side-on hips look narrow and visibly widen as they open |
| Step counting, run-up rhythm | side, full-body or lower-body | feet travel across the picture |
| Balance / sway | the plane the wobble happens in (side for forward/back, rear/front for sideways) |

`SOURCE_VIEWS` in `types.ts` lists where each named value can be computed; the validator rejects
others. Joint angles (below) are allowed in every view, so think about whether the angle actually
faces the camera: an angle in a plane pointing at the camera looks wrong in 2D.

## 3. Values ("sources")

A source gives one number per frame. Use a named one, or any joint angle.

| Source | Unit | Meaning |
|---|---|---|
| `shoulder-arm-angle` | ° | Throwing shoulder: line to the other shoulder vs upper arm (≥ ~90° = elbow ahead of the chest line). Side only. Refuses when the chest turns away or the arm points at the camera. |
| `arm-torso-angle` | ° | Throwing shoulder: torso vs upper arm (~90° = up and away, small = hugging). Side only. |
| `plant-foot-direction` | ° | Plant foot vs target line: 90 = perpendicular, more = closed. Rear/front. |
| `plant-knee-angle` | ° | Plant hip–knee–ankle (180 = straight). Side. |
| `plant-knee-ahead` | bh | Plant knee ahead of the ankle toward the target. Side, needs target. |
| `knee-angle` | ° | Mean knee angle of the visible legs. |
| `trunk-lean` | ° | Hips→shoulders lean from vertical. Side. |
| `knee-width-ratio` | ratio | Knee gap ÷ ankle gap (< 1 = knees in). Front/rear. |
| `hand-forward` | bh | Throwing wrist along the target line vs the shoulders: −0.45 reach-back, 0 pocket, + through. Side, needs target. |
| `stride-width` | bh | Distance between the ankles across the picture. |
| `shoulder-width` / `hip-width` | bh | Apparent width of the shoulder / hip line (turning changes it). |
| `hip-position` | bh | Hip midpoint across the picture (toward the target when known). Use with `transform: "abs-rate"` for travel speed. |
| `{ angle: [a, b, c] }` | ° | Interior angle at `b`. Roles: `nose` or `<side>-<part>` with side `throw`, `off`, `plant`, `trail`, `left`, `right` and part `shoulder`, `elbow`, `wrist`, `hip`, `knee`, `ankle`, `heel`, `toe`. Example: `{ angle: ["throw-shoulder", "throw-elbow", "throw-wrist"] }`. |

Roles are anatomical and follow the player's style and hand (from Settings): `throw` is the
throwing arm, `plant` the plant leg (RHBH plants the right foot; RHFH the left).

`transform: "rate"` turns any source into its change per second; `"abs-rate"` into speed.

## 4. Detecting reps

```ts
rep: { signal: "knee-angle", armAbove: 160, activeMax: 140, exitMargin: 10, minActiveMs: 250 }
```

1. The signal must first reach the **arm** zone (`armBelow` / `armAbove`).
2. It then enters the **active** band [`activeMin`, `activeMax`].
3. The rep counts when it leaves the band (widened by `exitMargin`) after `minActiveMs`, or —
   with `holdMs` — as soon as it has stayed in the band that long.

The arm zone must not overlap the active band (schema-checked), so a rep can't double count.
Examples: squats (above); a hold — `{ signal: "stride-width", armBelow: 0.15, activeMin: 0.3, exitMargin: 0.05, minActiveMs: 0, holdMs: 1000 }`;
a run-up — `{ signal: "hip-position", transform: "abs-rate", armBelow: 0.03, activeMin: 0.08, exitMargin: 0.04, minActiveMs: 500 }`
(a rep = one burst of travel); band pulls — a joint angle signal on the elbow.

## 5. Checks

```ts
{
  id: "elbow-ahead",
  label: "Elbow ahead of chest line",          // ≤ 40 chars, shown on screen
  measures: "One honest sentence: what and why this view.",
  measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
  window: { from: "plant", to: "plant", endOffsetMs: 150 },   // optional
  pass: { min: 90 },                           // and/or max
  warnMargin: 10,                              // amber band outside pass
  views: ["side"],
  cues: { belowMin: […], aboveMax: […], pass: […], fixed: "…", cantSee: "…" },
  tryDrillId: "…",                             // suggested when this is the most common fault
  idealRangeId: "shoulder-arm-angle",          // optional: thresholds from IDEAL_RANGES (section 5a)
}
```

Every check looks at a **window of frames** (default: the whole rep; for a check attached to a
sequence step: from the previous step to the end of that step). The window can be moved with
`from` / `to` (events below) and `startOffsetMs` / `endOffsetMs`.

A `value` check **without** a `window` is a *live* check: it also has a live, smoothed status per
frame (drives the edge glow and the angle arc, and the live cues in hold / slow-rep drills). Every
other check is judged when the rep ends and cued after it.

### Check primitives (`measure.kind`)

| kind | Fields | Value | Typical use |
|---|---|---|---|
| `value` | `source`, `aggregate`: `min` / `max` / `median` / `mean` / `range` | the source combined over the window (min/max/range use a 3-frame running median first) | "a joint angle in a range": knee bend at the plant, pocket angles |
| `held` | `source`, `inRange: {min?, max?}` | longest unbroken time (ms) the source stayed in range (survives ≤ 200 ms dropouts) | "an angle held over a window": hold the pocket ≥ 800 ms |
| `steps` | `foot`: `any` / `plant` / `trail` | number of foot landings (foot goes from moving to still for 120 ms) | x-step: `pass: {min: 3, max: 3}` |
| `sway` | `point`: `hip-mid` / `shoulder-mid` / `head`, `axis`: `x` / `y` / `both` | 5th–95th percentile spread (bh) | "hold your finish for 2 seconds" balance |
| `gap` | `from`, `to` (events) | ms from one to the other (negative = second came first) | hips fire after the plant: `pass: {min: -80, max: 350}` |
| `rate` | `line`: `hip` / `shoulder`, `direction`: `widen` / `narrow` | fastest width change (bh/s) | how sharply the hips open |

Timing primitives (`gap`, `steps`, `sway`, `rate`, and windows at events) refuse below ~14 frames
per second and say "too few frames" instead of guessing.

### Events (for `gap` and windows)

| Event | Meaning | Needs |
|---|---|---|
| `rep-start` / `rep-end` | rep boundaries | — |
| `plant` | plant-foot landing closest to the hip turn (the last landing if no turn is seen) | ankles + feet |
| `hip-turn-start` / `shoulder-turn-start` | start of the main change in hip / shoulder width (widening from rear/front, narrowing from the side) | hips / shoulders |
| `reach-back` | throwing hand furthest back | side view, target side |
| `last-foot-strike` | last landing of either foot | ankles + feet |
| `step:<id>` | when sequence step `<id>` started | sequence drills |

## 5a. Thresholds from the ideal-positions table (`idealRangeId`)

Video analysis judges values against `IDEAL_RANGES` (`src/core/measurements/idealRanges.ts`). A
live check can use the same numbers, so the live coach and the video review never disagree:

```ts
{
  id: "plant-foot-closed",
  measure: { kind: "value", source: "plant-foot-direction", aggregate: "median" },
  idealRangeId: "plant-foot-angle",   // a key of IDEAL_RANGES
  pass: { min: 80, max: 115 },        // still required: the FALLBACK (see below)
  warnMargin: 10,
  views: ["rear"],
  …
}
```

- **Colours:** green = inside the range's `target` band, amber = inside its `watch` band, red =
  outside the watch band. Bands can be lopsided (e.g. target 80–115, watch 70–130); the check's own
  `warnMargin` is not used.
- **Fallback:** `pass` / `warnMargin` are only used when the player's throwing style (Settings)
  isn't in the range's `styles` (e.g. a backhand-only range in a forehand session). Copy the
  range's numbers there so a reader sees them.
- **View notes are respected.** Live views map to the range's views as side → `side`,
  rear → `rear`, front → `front-oblique`.
  - A view the range doesn't list is rejected by `npm test` ("can't be judged from the … view").
  - On a view the range marks `rough`, a value outside the watch band shows **amber, never red**,
    so the coach never calls a fault it can only roughly see. If you need real fault cues from that
    view, keep hand-picked numbers instead (and say why in `measures`).
- **Units must match** (`deg` ↔ deg, `ms` ↔ ms, `ratio` ↔ ratio, `bodyHeights` ↔ bh); `npm test`
  checks this, and that there are `belowMin` / `aboveMax` cues for each side the target band has.
- **Same number, same moment?** A range describes one moment or window of a real throw (e.g. "at
  plant"). Only link a check whose window is that moment; a median over a whole slow rep is not
  the same measurement, even with the same source.
- Code: `src/core/live/ideal.ts` (`resolveLiveCheck`, `classifyBands`); validation in
  `validate.ts`.

### Existing checks in `live.ts` that could switch over

Not converted here (`live.ts` is being edited elsewhere). Candidates, with what would change:

| Check (drill) | Range | Change if switched |
|---|---|---|
| `elbow-ahead` (pocket-elbow-up-reps, side) | `shoulder-arm-angle` (target ≥ 90, watch ≥ 80) | Same numbers. But the range marks the side view `rough`, so a collapse would show amber and **never be cued as a fault**. Keep hand-picked numbers unless the owner accepts that. |
| `elbow-up-away` (pocket-elbow-up-reps, side) | `arm-torso-angle` (target ≥ 80, watch ≥ 70) | Pass goes from 75–120 to ≥ 80 (no upper limit). Side is `rough` here too: amber only. |
| `plant-foot-closed` (step-and-plant-live, rear) | `plant-foot-angle` (target 80–115, watch 70–130) | Rear is `best`: a good fit. Pass narrows from 80–135 to 80–115; 115–130 becomes amber, over 130 red (needs an `aboveMax` cue, which it has). |
| `plant-knee-soft` (step-and-plant-live, side) | `plant-knee-at-plant` (target 145–175, watch 130–180) | Side is `best`. Only fair if the check is windowed at the plant (`window: { from: "plant", to: "plant", endOffsetMs: 100 }`); today it is a median over the whole slow rep. |
| `hips-after-plant` (step-and-plant-live, rear) | `plant-to-hips-fire` (target −20…60 ms, watch −40…100 ms) | Rear is `best`, but the live band (−80…350 ms) is much wider on purpose: at ~30 frames/s each live event is only good to ±33 ms. Switching would turn most live reps amber/red. Wait for labelled clips. |

The squat checks (`knees-out`, `squat-depth`, `chest-up`) have no matching range.

## 6. Coached sequence (`repType: "sequence"`)

```ts
sequence: {
  defaultTempo: "slow",               // slow | medium | game (the player can change it)
  restMs: 1500,                       // pause after the feedback before the next rep
  ready: { … },                       // optional start position; default: stand still in view
  readyCue: "Stand still, side-on.",  // said if they wait a while
  steps: [
    { id: "reach-back", cue: "Reach back", reCue: "Reach back a bit further",
      detect: { source: "hand-forward", max: -0.3, hysteresis: 0.06, holdMs: 200 }, timeoutMs: 4000 },
    { id: "pull-through", cue: "Pull through, elbow first",
      detect: { source: "hand-forward", min: -0.2, hysteresis: 0.05 }, timeoutMs: 4000 },
    { id: "pocket", cue: "Hold the pocket",
      detect: { source: "hand-forward", min: -0.2, max: 0.22, hysteresis: 0.06, holdMs: 800 },
      timeoutMs: 4000, checks: ["elbow-ahead", "elbow-up-away"] },
  ],
}
```

Optional per step: `passThrough: true` for a position you only pass through (full reach-back is
"a split second"). The next call then follows straight away, with no tempo pause after that step,
so the slow tempo doesn't teach holding it. (Its `holdMs` still applies; keep it short or leave it out.)

- The coach calls step 1, **waits** until its detector is reached, then calls step 2, and so on.
- **Detector** (`PoseCondition`): turns on inside [`min`, `max`], only turns off outside the range
  widened by `hysteresis`, and counts once it has been on for `holdMs`. Any source or transform.
- **Timeout**: `timeoutMs` after the call has been heard, the coach gives `reCue` (twice at most),
  then says "Reset. Go again." and the rep isn't counted.
- **Checks** listed on a step are judged over that step. Others are judged over the whole rep.
- **Calls must be short** (≤ 5 words, ≤ 32 characters; schema-checked). Speech has a delay of
  roughly 50–700 ms depending on the device; the page measures it ("voice delay" under the video)
  and every call is started that much earlier.
- **Tempo**: `slow` pauses ~0.9 s after each step before the next call is heard; `medium` starts
  the next call early, predicted from how fast the body approaches the step, so it lands as the
  step completes (hold times × 0.6); `game` calls only the first step, tracks the rest silently
  (hold times ignored) and gives the feedback after.
- Every detector must fit the framing of every view, like checks.
- **Free reps** (a switch the player sets on the intro screen or during the session, remembered
  per drill): the coach calls nothing. The steps become silent detectors: a rep starts when step 1
  is seen, each later step must follow within its `timeoutMs`, and the rep counts when the last step
  has been held (`holdMs`) **or** the body moves on out of it (a full-speed rep passes straight
  through). Other hold times are ignored. A stalled attempt is dropped silently. After each rep the
  coach gives at most ONE cue: the most important fault (check priority order; the same fault on
  the next rep gets a quiet rep), or now and then praise. Tempo is hidden. Nothing extra to write: every sequence script
  supports it, so make sure the step detectors also make sense when the player isn't waiting for calls.

Example for "fire the hips to pull through", full-body side view: Reach back
(`hand-forward ≤ −0.3`) → Plant (`stride-width ≥ 0.3`) → Fire the hips (`hip-width` with
`transform: "rate"`, `max: -0.3` — from the side the hips narrow as they open) → Pull through,
elbow up (`hand-forward ≥ −0.2`) → Hold the pocket (as above), with a `gap` check from
`step:plant` to `hip-turn-start`.

### Checks at each tempo
The Guided Session runs every sequence drill slow → medium → game speed, so think about each check at each tempo:
- **Automatic:** at **slow** tempo a `gap` check keeps only its **lower** limit, unless both ends are moments of the same step (`step:x` … `step:x:end`). The coach's pause between calls can only make the gap longer, but the order (hips not before the plant) still counts. A `gap` check with only an upper limit isn't judged at slow tempo.
- **The last step's hold** (e.g. holding the finish) is kept at every tempo; faster tempos only shorten the holds in between.
- `tempos: ["medium", "game"]` judges a check only at those tempos.
- `tempoPass: { game: { pass, warnMargin } }` gives a check different limits at a tempo. In the footwork scripts, `idealAtGameSpeed(key)` applies a range's full target band at game speed only, alongside `idealLowerLimit(key)` for the slower tempos.
- Free reps always judge checks exactly as written.

## 7. Recipes by drill type

- **Standstill throws / slow reps**: `slow-rep` or `full-speed-rep`, side view, signal
  `hand-forward` (arm below −0.3, active −0.2…0.22), value checks on the arm angles.
- **X-step / run-up**: `full-speed-rep`, side view, `full-body` (or `lower-body` if no arm checks),
  signal `hip-position` + `abs-rate`; checks `steps` (count), the plant with
  `{ kind: "value", source: "plant-knee-angle" }` windowed at `plant`, and a `gap` plant → hips
  from the rear view.
- **Holds and positions**: `hold`, `rep.holdMs`; `held` checks for how long the position was kept.
- **Band / strength / mobility**: `workout-rep`, a joint-angle signal; `value` range checks.
- **Follow-through / balance**: `hold` with `holdMs: 2000` on a finish-position signal, plus a
  `sway` check (`pass: { max: 0.03 }`).
- **Sequences**: section 6.

## 8. Checklist before committing a script

- [ ] Tightest framing that shows everything the checks and the rep signal need.
- [ ] Every check's view can actually see it (`measures` says why).
- [ ] Placement gives distance and height for that framing.
- [ ] Cues are short, kind and specific; sequence calls ≤ 5 words.
- [ ] `limits` says what the camera can't judge.
- [ ] Checks that match an IDEAL_RANGES entry use `idealRangeId` (section 5a), unless the view is `rough` for it and you need fault cues.
- [ ] Sequence: pass-through positions (full reach-back) have `passThrough: true`; the steps still work as silent detectors (free reps).
- [ ] `npm test` passes (schema + `validateLiveScript`).

## 9. New drills awaiting owner review

Issue #60: the 2-week plan only uses easy drills that need nothing but a disc and the phone and
have a Live Coach script (`planEligible`, `src/core/plan/generate.ts`). Several fixes had only 0–1
such drills of their own, so plans borrowed related ones. These drills fill those gaps. They live in
`src/content/drills/easy-fixes.ts`, are all `beginner`, dry (hold on to the disc), slow and a few
minutes long, and are linked from the coaching rules **after** the existing drills. Each one's
`evidenceNote` says "awaiting the owner's review" and cites the finding of
`docs/RESEARCH-THROWING-BIOMECHANICS.md` it applies. Every threshold not taken from `IDEAL_RANGES` is
a placeholder.

| Drill id | Fix(es) | Styles | Research basis |
|---|---|---|---|
| `folded-arm-hip-turns` | torso-before-pelvis | BH, FH | pelvis before trunk [B1, B3, C1] |
| `hip-lead-step-turns` | torso-before-pelvis, hips-fire-early | BH | §8 idea 3; [B1, B3], hips closed until the plant [E2] |
| `half-turn-pause-swings` | arm-before-torso | BH | trunk → elbow → hand [B1, C1]; early trunk, higher arm loads [B12] |
| `chest-hug-turns` | arm-before-torso, arm-before-torso-forehand | BH, FH | body-first order [B1, C1]; forehand elbow injuries [A5] |
| `reach-and-hips-together` | hips-fire-late | BH | arm cocked as the pelvis turns at foot contact [B4, B10]; reach-back peak at the plant [E1] |
| `step-reach-turn` | hips-fire-late | BH | pelvis turning at foot contact [B10, B2], arm cocked [B4]; [E1] |
| `land-then-turn` | hips-fire-early | BH, FH | hips closed until the lead foot plants [E2]; pelvis peaks just after contact [B2, B10] |
| `shoulder-turn-reaches` | short-reach-back | BH | shoulders turned back in the 1BH [C1]; no study of reach depth (§4) |
| `long-arm-reach-swings` | short-reach-back | BH | long-arm, shoulders-back 1BH position [C1]; no study of reach depth (§4) |
| `bounce-back-swings` | reach-back-drag | BH | short gaps between phases [B3], arm cocked then straight on [B4] |
| `step-reach-go` | reach-back-drag | BH | reach-back peak at the plant [E1], arm cocked at contact [B4], short gaps [B3] |
| `pocket-box-holds` | elbow-hugging | BH | §8 idea 4; upper arm ~90° from the trunk, elbow ~90° [B4, B8, E1] |
| `box-shape-pulls` | elbow-hugging | BH | ~90° held from contact to release [B4, B8]; elbow away from the chest [E2] |
| `long-step-freeze` | short-final-stride | BH | §8 idea 1; pitching stride 0.5–0.75 bh [B8, B11] (weak transfer) |
| `cross-step-plant-walks` | short-final-stride | BH | pitching stride [B8, B11] (weak); stagger the feet [E1] |
| `front-leg-block-steps` | slow-brace | BH, FH | §8 idea 2; front knee straightens in fast pitchers [B5, B6]; front-leg brake and disc speed [A1] |
| `forehand-step-and-stick` | slow-brace | FH | pelvis peaks ~12% after contact [B2]; front-leg brake [A1] |
| `forehand-hips-first-shadows` | torso-before-pelvis | FH | pelvis → trunk → arm in pitching [B1, B2] |
| `forehand-disc-waits` | arm-before-torso-forehand, hips-fire-late | FH | pitching order [B1], pelvis turning at contact [B10]; [A5] |
| `forehand-stride-turn` | hips-fire-early, hips-fire-late | FH | pelvis turning at contact [B10, B2], arm cocked [B4]; [E2] |

Also changed: **Elbow-Ahead Pull-Throughs** no longer needs a pool noodle. The marker behind the
elbow path is optional ("a towel, a pool noodle, or nothing"); the coach's elbow cue does the same
job without one.

When a drill is approved, move its row out of this table (and drop "awaiting the owner's review"
from its `evidenceNote`; `easy-fixes.test.ts` checks for that phrase, so update the test too).
