# How every number is calculated

Status: **first version (v1), untuned**, last updated 2026-11-05 (angles at the key positions §3 and proposed targets §6, issue #61).
Code: `src/core/signal`, `src/core/events`, `src/core/measurements`, `src/core/stats`.
Targets (what "on target" means, phase by phase): §6 and `src/core/measurements/idealRanges.ts`.
Multi-frame (window) measurements: §5.

Every measurement the app shows has a `methodId`. This page has one section per `methodId`. It
says what the number means, how it's calculated, which body points (landmarks) it uses, which camera
views it works for, how its quality label is decided, and what can go wrong.

> **Important — what the tests prove.** The automated tests run these calculations on *synthetic*
> (computer-generated) throws with known answers. They show that the **software** does what this page
> says: it uses the right body side for left/right-handed and backhand/forehand throws, gets the units
> right, and doesn't invent data. They **do not** show that the numbers match real biomechanics. Every
> threshold below is a first guess. They will be tuned and checked against events marked by hand on
> real videos (Phase 4 in ARCHITECTURE.md). Until then, treat automatic results as suggestions.

---

## 1. Shared building blocks

### Coordinates and the aspect ratio
The pose model gives each body point as `x, y` between 0 and 1, measured as a fraction of the video
**width** (x) and **height** (y). A step of 0.1 in x is wider on screen than 0.1 in y unless the
video is square. So before measuring any angle or distance we multiply x by the **aspect ratio**
(width ÷ height). After that, all distances are in "frame heights".

- `detectEventsWithOptions(..., { aspect })` and `computeMeasurementsWithOptions(..., { aspect })`
  take the real aspect ratio. Callers should always pass `videoWidth / videoHeight`.
- The plain `detectEvents` / `computeMeasurements` (whose signatures are fixed) have no aspect input.
  They assume a square frame (aspect = 1) and say so: plant-foot confidence is capped at
  *moderate*, and every angle or distance measurement is capped at *low* quality with the reason
  "Video aspect ratio was not supplied…". Nothing silently assumes 16:9.

### Gaps (missing data)
A body point counts as **missing** in a frame if no person was found, the point isn't there, or its
`visibility` is below 0.5 (`MIN_RELIABLE_VISIBILITY`). Missing points are never replaced with
guesses, with one narrow exception: a gap of **1–2 frames** that has good data on *both* sides is
bridged with a straight line (and marked `interpolated`). Longer gaps, and gaps at the start or end
of the clip, stay empty.

### Smoothing
Pose points jitter from frame to frame. Before speeds are calculated, each coordinate is smoothed
with a **centred moving average** whose width is about **40 ms** of video, whatever the frame rate.
The half-width is `round(0.02 s × fps)` frames: 1 at 30 or 60 fps, 2 at 120 fps (5-frame window),
5 at 240 fps. The window never crosses a gap, and it shrinks evenly near the edges of the data so it
doesn't shift events in time. Measurements taken *at an event* don't use this smoothing. They use
the median of the event frame and its two neighbours (see §3).

### Speed
Speed is the distance between frame *i−1* and frame *i+1* divided by the time between them (a
"central difference"), using the smoothed positions. It is in frame heights per second, then divided
by the body-height proxy to give **body-heights per second (BH/s)**, so it doesn't depend on how far
away the camera was. Next to a gap, speed is left empty.

### Body-height proxy ("bodyHeights" unit)
The distance from the **nose** to the **midpoint of the two ankles**, as the **median** over all
frames where all three points are reliable (at least 3 frames are needed). This is roughly 85–90% of
standing height. It shrinks when the thrower crouches or leans, and the median only partly corrects
for that. A value of "0.5 bodyHeights" means half of this span, not half of the person's real height
in metres.

### Event status and confidence
Each event is `auto`, `manual`, `estimated` or `not-detected`. Events that aren't detected never get
a frame or time. `uncertaintyMs` is never smaller than half a frame interval.
Confidence follows the frame-rate policy: **≥ 120 fps can be high, 60 fps at most moderate, 30 fps
low.** Visibility and camera view can lower it further.

### Real-world time: "filmed at" vs the file's frame rate (`src/core/timing`)
A slow-motion phone clip is often **captured** at 120/240 fps but **saved to play back** at 30 fps. Every
frame in the file is a real camera frame, but the file's clock runs captureFps ÷ playbackFps times
slower than real life (8× for 240 → 30). The app keeps two numbers:
- **playback fps** (`VideoAnalysisRecord.fps`): used to seek the video and to sample pose frames.
  Stored `PoseFrame.timeMs` is file time.
- **capture fps** (`captureFps`, "Filmed at"; absent = same as playback): one frame = 1 / captureFps of
  real time.

Before detection and measurement, pose frames are put on the real-world clock (`toRealTimeFrames`:
timeMs ÷ slow-motion factor) and **every "fps" above and below means the capture fps**: smoothing
width, speeds (BH/s), event times, `uncertaintyMs`, the fps confidence/quality policy, interval values
and their uncertainty, and spans like the reach-back hold. Hand marks get real-world times and
± half a *capture* frame. Frame numbers are unchanged. Changing "Filmed at" re-times everything
without re-running the pose model. Database version 2 sets `captureFps = fps` on older analyses, so
their numbers don't change. Limitation: one constant speed per clip is assumed; clips whose speed
ramps (normal → slow → normal) are only right in the slow part.

---

## 2. Event detectors

| Event | Status it can have | Detector (`detectorVersion`) |
|---|---|---|
| Plant-foot contact | **auto** | `plant-foot-v1` |
| Full reach-back | estimated at most (side view best; not from the rear) | `reach-back-max-v1` |
| Upper-arm acceleration | estimated at most | `arm-accel-wrist-v1` |
| Elbow extension | estimated at most | `elbow-ext-rate-v1` |
| Power pocket | estimated at most (side view best) | `power-pocket-chest-v1` |
| Hips fire (pelvis rotation start) / peak pelvis rotation, torso rotation start | estimated, rear & front-oblique views | `rotation-width-v1` |
| Hips fire / peak pelvis rotation from the **side** (backhand only) | estimated, always *low* confidence | `rotation-width-side-v1` |
| Release | **never automatic**, always mark it by hand | `none-v1` |
| Approach start, brace established, follow-through | not detected in v1, mark by hand | `none-v1` |

### `plant-foot-v1` — plant-foot contact (automatic)
- **Landmarks:** ankle and heel of the **plant foot**, plus the wrist of the **throwing arm**. The
  sides come from the style × handedness table (`getThrowSides`): backhand plants the throwing-side
  foot, forehand the opposite foot. Labels are never mirrored.
- **Method:**
  1. Foot speed = average of the smoothed ankle and heel speeds (BH/s).
  2. A **stop** = foot speed stays below **0.3 BH/s** for at least **50 ms**, with no gaps.
  3. A stop only counts if, in the **600 ms** before it (with no gaps), the foot moved faster than
     **1.0 BH/s**. In other words, we must see the foot travel and then stop.
  4. Take the **last** such stop that starts before the throwing wrist's fastest moment.
  5. Check it really is the final plant: between the stop and the wrist peak, the foot must be
     tracked in at least **70%** of frames and never seen moving again (above 1.0 BH/s). If not,
     the result is *not detected*. We don't fall back to an earlier step.
  6. The contact frame is where foot speed drops through **50%** of its peak just before the stop
     (the middle of the slow-down).
- **Uncertainty:** at least one frame interval. If the slow-down was gradual, it is half the time
  from when speed was still at 80% of its peak to when the stop began.
- **Confidence:** the lowest of: frame rate (policy above); plant-foot visibility (≥ 0.8 high,
  ≥ 0.6 moderate, else low); view (side high, rear/front-oblique moderate, other low); low if the
  throwing wrist wasn't tracked; moderate if the aspect ratio wasn't supplied.
- **Limitations:** a foot that slides or pivots after landing may never look "still". Motion blur can
  hide the foot. The thresholds were chosen without real data. Smoothing blurs the exact frame by
  about ±1–2 frames at 120 fps.

### `reach-back-max-v1` — full reach-back (estimate)
Throw model (from the owner): the reach-back **starts** before the plant, the plant foot lands and
starts the throw, and **full** reach-back usually comes just **after** plant, in a very small
window, before the body pulls through (power pocket). So the search is centred on the plant:

- **Window:** from **plant − 0.25 s** to the **earliest** of: upper-arm acceleration (a manual mark
  wins over the estimate), **plant + 0.35 s**, and release (if marked). Arm acceleration and release
  only shorten the window when they come after the plant. The window is clipped to the clip.
- **Frame:** the frame where the throwing wrist is furthest behind the hip midpoint (the same
  quantity as `reach-back-wrist-distance` below, 3-frame medians; first frame on ties).
- **Confidence:** at most *moderate* (side view) or *low* (front-oblique); also limited by fps,
  visibility of wrist and hips, and how many window frames were usable (below 70% → low).
  Not estimated from the rear view, without a plant, without an image-left/right target or
  without a body size.
- **Window edges:** if the furthest-back frame is the first or last frame of the window, the true
  maximum may be outside it: confidence drops to *low* and the note says which way (earlier or
  later).
- Uncertainty is ±max(2 frames, 25 ms). The user can set it by hand at any time; a hand mark is
  never overwritten by re-detection, and "Reset to automatic" goes back to this estimate.

### `arm-accel-wrist-v1` — upper-arm acceleration (estimate)
Needs a plant-foot contact (a manual mark is used if there is one, otherwise the automatic one).
Between plant and the throwing wrist's peak speed, this scans back from the peak. It finds the frame
where wrist speed rises past **30%** of its peak. The peak must be at least **3 BH/s**. This is a
**wrist** measure standing in for the upper arm, so it's labelled an estimate and confidence is at
most *moderate*. Uncertainty is ±max(2 frames, 20 ms). It's not detected if the wrist was already
fast at plant or was lost in between.

### `elbow-ext-rate-v1` — elbow extension (estimate)
Needs a plant anchor. It uses the throwing-arm elbow angle (shoulder–elbow–wrist, as seen in 2D,
from smoothed points). The event is the frame where that angle **opens fastest**, searched between
plant and 50 ms after the wrist peak. The fastest rate must be at least **200°/s**. Confidence is at
most *moderate*, and *low* for rear and other views. The projected angle depends on camera angle, and
the arm is often blurred here.

### `rotation-width-v1` — pelvis/torso rotation (estimate; rear and front-oblique only)
When the hips turn, the hip line (left hip to right hip) looks wider or narrower in the image. This
is foreshortening. We track the hip-line and shoulder-line widths (÷ body-height proxy) and how fast
they change (absolute value).
- **Peak pelvis rotation** = the fastest change in hip width.
- **Pelvis / torso rotation start** = scanning back from the fastest change, the frame where the
  rate rises past **20%** of that peak.
- Search window: 300 ms before plant to the wrist peak (or 600 ms before the wrist peak if there's no
  plant). Minimum rate is 0.3 BH/s.
- **Limitations:** a 2D width can't tell clockwise from anticlockwise. It depends strongly on where
  the camera is. From the side view this method isn't used: the torso is not estimated, and the
  pelvis uses the separate low-confidence `rotation-width-side-v1` below.

### `rotation-width-side-v1` — hips fire from the side (rough estimate; backhand only)
"Hips fire" is the `pelvis-rotation-start` event. Owner's model: plant → hips fire ≈ full reach-back
(about the same moment, just after plant) → power pocket → release → follow-through.
- **Idea:** a side-on backhand thrower's hip line starts roughly **along the target line**, which runs
  across the picture, so it looks **wide**; as the hips open toward the target it turns toward the
  camera and looks **narrower**. So the start of the fastest **narrowing** of the hip line is used.
- **Method:** hip-line width (left hip ↔ right hip, smoothed, aspect-corrected) ÷ body-height proxy.
  Search window plant − 300 ms → throwing-wrist peak (needs a plant anchor). The hip line must look
  at least **0.08 body heights** wide (median from the window start to plant) — otherwise the hips were
  already edge-on and nothing is estimated. Peak = fastest narrowing (≥ 0.3 BH/s); start = scanning
  back, where the narrowing rate rises past 20% of that peak.
- **Confidence:** always *low*. Torso rotation is not estimated from the side. Forehands are not
  estimated from the side (their hips start more open, so the width change is ambiguous).
- **Why only "low":** a left/right hip label swap doesn't change a width, but from the side the far
  hip is mostly hidden and partly guessed by the pose model, loose clothing hides the hips, and a
  camera that isn't square to the throwing line changes the widths. A rear or front-oblique view is
  better; marking it by hand is best. Untested on real clips — the accuracy report will show.

### `power-pocket-chest-v1` — power pocket (estimate)
Owner's model: after full reach-back the body pulls through, fighting to keep the elbow and shoulder
ahead of the body; the power pocket is the moment the throwing hand (disc) is closest to the chest
with the elbow leading, just before the elbow extends.
- **Window:** from full reach-back (a hand mark wins; without one, from the plant, at *low*
  confidence) to the earliest of elbow extension (hand mark wins), a hand-marked release, the
  throwing wrist's speed peak and start + 0.35 s.
- **Per frame** (smoothed points, aspect-corrected): distance from the throwing **wrist** to the
  **chest** (midpoint of the shoulders; the throwing shoulder if only it is seen) ÷ body-height proxy,
  and — when the target is image-left/right — whether the throwing **elbow is ahead of the wrist**
  toward the target.
- **Frame:** the smallest wrist–chest distance among elbow-leading frames (first on ties). If the
  elbow was never seen leading, the smallest distance overall, at *low* confidence with a note.
- **Confidence:** at most *moderate* (side view), *low* from other views; also limited by fps,
  visibility of wrist/elbow/shoulders, < 70% usable frames, and a result on the window edge (*low*,
  the true pocket may be outside). Uncertainty ±max(2 frames, 25 ms).
- **Limitations:** a 2D picture — a hand passing in front of or behind the body looks "close" from
  the side. Window and choice rule are first guesses; check it frame by frame.

### Release (`none-v1`) — never automatic
The moment the disc leaves the hand can't be seen from body points, and the **fastest hand movement
is not release**. Release is always *not detected* and the note asks the user to mark it.
`suggestReleaseWindow()` returns a frame range (40 ms before to 80 ms after the wrist speed peak)
labelled `kind: "hint"`. It is only a place to start looking, not an event.

### Approach start, brace established, follow-through (`none-v1`)
Not detected in v1, because we don't yet have a defensible way to see them in 2D. Mark them manually
if needed.

---

## 3. Measurements

### How quality is decided (all posture measurements)
Quality starts at **high** and is lowered by any of these. Each one adds a plain-language reason.
- **Event used:** manual means no penalty. Automatic means capped at the event's confidence.
  Estimated means capped at *low*.
- **Landmark visibility** (lowest visibility of the points used, averaged over the frames used):
  ≥ 0.8 no penalty, 0.6–0.8 *moderate*, below 0.6 *low*. Points below 0.5 aren't used at all.
- **View:** each measurement's best view is the first view listed for it in the catalog. Any other
  allowed view is capped at *moderate*.
- **Frame rate:** for values taken in the fast phase (at release, max elbow extension), below 60 fps
  is *low* and below 120 fps is *moderate*. For values at plant, only very low rates (< 24 fps) are
  penalised.
- **Aspect ratio not supplied:** *low* (see §1).
- **Body-height proxy** from fewer than 10 frames: *moderate*.
- **Insufficient** (value hidden) when a needed event isn't marked, the points aren't reliable around
  the event, the body can't be measured, the target direction is needed but isn't image-left or
  image-right, or the frame rate is unknown.

**Value at an event** = median of the value in the event frame and the frames on either side. At
least 2 of those 3 frames must be reliable.

**Which measurements are returned.** If a measurement isn't meaningful for the camera view (it isn't
in the catalog `views`), it is **left out**. If the view is fine but evidence is missing, it is
**included** with `value: null` and quality `insufficient`, plus the reasons, so the app can tell the
user what to do (e.g. "Release is not marked"). `pose-detection-rate` is always included.

**Throw-relative signs.** For side-view measurements that have a direction, positive means
**toward the target**. The setup's `targetDirection` (image-left / image-right) turns image left/right
into toward/away from the target, so left- and right-facing clips give the same sign.

### `elbow-angle-2d-v1`
- **Ids:** `elbow-angle-at-release`, `max-elbow-extension`. Unit: degrees. Kind: measured-2d.
- **What:** the angle at the throwing elbow between the upper arm and forearm, as seen in the
  image. 180° = straight arm.
- **Formula:** interior angle shoulder–elbow–wrist (`jointAngleDeg`, aspect-corrected).
  *At release:* median over release ±1 frame. *Max extension:* the largest 3-frame-median angle from
  plant to release (both events needed). Quality is lowered if the arm was hidden in some of those
  frames, because the true maximum may be missed.
- **Landmarks:** throwing-side shoulder, elbow, wrist.
- **Views:** side (best), rear, front-oblique.
- **Limitations:** this is a 2D projection. If the forearm points toward or away from the camera, the
  angle can look much straighter or more bent than it really is. The wrist is often blurred at
  release.

### `torso-lean-2d-v1`
- **Ids:** `torso-lean-at-plant`, `torso-lean-at-release`. Unit: degrees. Kind: measured-2d.
- **What:** how far the line from mid-hips to mid-shoulders tilts from vertical. **Positive =
  leaning toward the target, negative = leaning back.**
- **Formula:** `leanFromVerticalDeg(hipMid, shoulderMid)`, sign flipped for image-left targets.
  Median over event ±1 frame. If only one hip (or shoulder) is reliable, that one is used.
- **Views:** side only. Needs `targetDirection` image-left or image-right.
- **Limitations:** a camera that isn't level, or isn't square to the throwing line, adds error. Torso
  twist can make the shoulder midpoint move.

### `knee-angle-2d-v1`
- **Ids:** `plant-knee-angle-at-plant`, `plant-knee-angle-at-release`, `plant-knee-flex-change`.
  Unit: degrees. Kind: measured-2d.
- **What:** the angle at the plant-leg knee (180° = straight). The change = angle at release − angle at
  plant, so **negative means the knee bent more**. The change takes the lower quality of its two
  parts.
- **Landmarks:** plant-side hip, knee, ankle.
- **Views:** side only.
- **Limitations:** 2D projection. Loose trousers can hide the knee. Hip landmarks are less precise
  than joints you can see clearly.

### `stride-length-v1`
- **Id:** `stride-length`. Unit: bodyHeights. Kind: **estimate**.
- **What:** how far apart the feet are along the ground at plant-foot contact.
- **Formula:** |left ankle x − right ankle x| × aspect ÷ body-height proxy, median over plant
  ±1 frame.
- **Views:** side only.
- **Limitations:** only correct if the camera is square to the throwing line. The body-height proxy
  is approximate, which is why this is labelled an estimate.

### `plant-foot-drift-v1`
- **Id:** `plant-foot-drift`. Unit: bodyHeights. Kind: measured-2d.
- **What:** how far the plant ankle moves in the image between plant and release (sliding or
  spinning out).
- **Formula:** distance between the plant-ankle position at plant and at release (each a ±1-frame
  median) ÷ body-height proxy. Both events are needed.
- **Views:** side (best), rear.
- **Limitations:** movement toward or away from the camera isn't seen. A normal pivot on the ball of
  the foot can move the ankle point.
- **Span:** it covers plant → release, so it is marked `span: true` in the catalog and drawn as a
  shaded span on the timeline and tempo bar.

### `plant-foot-angle-v1` — plant-foot direction to the target line (estimate)
- **Ids:** `plant-foot-angle-at-plant` (deg) and `plant-foot-rotation-after-plant` (deg). Kind:
  **estimate**.
- **What:** the angle between the plant foot (heel → toe) and the target line, on the ground.
  **90° = perpendicular** to the target line; **more than 90°** = toe turned **away** from the target
  ("closed"); **less than 90°** = toe turned **toward** the target ("open"). The idea (from the
  owner's coaching model): a foot roughly perpendicular, or slightly closed, gives a firmer brace for
  the hips; a toe pointing at the target weakens it.
- **Expected foot length:** heel → toe is assumed to be **0.15 × the body-height proxy**
  (`FOOT_ANGLE_PARAMS.footLengthBodyHeights`). Real feet are about 0.15 of standing height; the
  proxy is ~0.87 of standing height and the heel/toe points sit a little inside the foot's ends, so
  the two roughly cancel. If the feet look longer than that somewhere in the clip (90th percentile of
  the longest true-size foot length per frame), that longer length is used instead and a reason says
  so. This is an **untested assumption**: a foot 5% shorter than assumed reads about 18° away from
  90° when it is really perpendicular, so values near the 70° rule threshold are rough.
- **Rear view** (target away from the camera) and **front-oblique** (target roughly toward it): the
  sideways part of the foot is seen at true size; the toward/away-from-target part is squashed by
  depth. So |sin(angle)| = sideways heel → toe length ÷ expected foot length. Whether the toe points
  toward or away from the target comes from whether the toe is further from the camera than the heel
  (higher in the picture from behind, lower from the front). If the toe and heel look level, that
  can't be told, and quality is *low* when the angle is far from 90°. The sideways direction is
  checked against the style × hand table (from behind, a right-hand backhand's plant toe points
  image-left when perpendicular); a toe pointing the other way caps quality at *low* ("points may be
  mixed up"). A rear or front-oblique clip whose target direction is set to image-left/right is
  treated as away from / toward the camera, with a reason.
- **Side view** (a weaker **proxy**): the target line runs across the picture, so the along-target
  part of the foot is seen at true size and the toward/away-from-camera part is hidden.
  cos(angle) = (heel → toe distance along the target direction) ÷ expected foot length: a
  **perpendicular foot looks short** (foreshortened), an **open foot looks long with the toe ahead of
  the heel** toward the target, and a toe behind the heel reads above 90°. The side view **cannot tell
  toe-toward-camera from toe-away-from-camera**; for this angle that doesn't matter, because both mean
  "not pointing at the target" and give the same angle to the target line.
- **Formula:** per frame from the plant heel and foot-index points (both reliable), then the
  **median over the brace window** (plant → plant + 0.1 s), which is the reported value; its
  frameRange is that window. The median over plant ±1 frame is given in the reasons, with a note if
  the two differ by more than 15° (the foot turned on the ground). At least half of the brace frames
  must be usable.
- **Rotation:** `plant-foot-rotation-after-plant` = angle at plant (±1-frame median) − angle at
  release (±1-frame median). **+ = the toe turned toward the target** (the foot spun open). Rear and
  front-oblique only; needs plant and release.
- **Quality:** always an estimate: capped at **moderate** in rear/front-oblique views and at **low**
  in a side view. Also capped by heel/toe visibility, missing aspect ratio, a foot that looks longer
  than the assumption allows (> 1.25×), and the plant event's status.
- **Views:** rear (best), front-oblique, side (proxy). Not in "other" views.
- **Limitations:** camera height and tilt change how squashed the depth direction looks (only the
  *sign* is taken from it). A front-oblique camera that isn't on the target line mixes the two parts.
  A heel lifting off the ground can look like a turn from behind. Forehand plants are naturally more
  open; the coaching rules for this are backhand-only.

### `head-drift-v1`
- **Id:** `head-drift`. Unit: bodyHeights. Kind: measured-2d.
- **What:** how far the head (nose) moves **toward the target** (positive) between plant and release.
- **Formula:** (nose x at release − nose x at plant) × aspect × direction ÷ body-height proxy.
- **Views:** side only. Needs target direction.
- **Limitations:** the nose point can jump when the head turns away from the camera.

### `reach-back-v1`
- **Id:** `reach-back-wrist-distance`. Unit: bodyHeights. Kind: measured-2d.
- **What:** how far the throwing wrist is **behind the hips** (away from the target) at full
  reach-back.
- **Formula:** (hip-mid x − wrist x) × aspect × direction ÷ body-height proxy, as a 3-frame median,
  taken at the **full reach-back event** (`max-reach-back`) when there is one — a hand-marked frame
  wins over the estimate. Without the event it runs the same search as `reach-back-max-v1`: the
  largest value from **plant − 0.25 s** to the earliest of arm acceleration, **plant + 0.35 s** and
  release. A plant event is needed. **Negative** = the wrist never got behind the hips.
- **Cleared by you:** if you **clear** the full reach-back event, the value is empty (*insufficient*,
  reason "Full reach-back was cleared.") and the app does **not** run its own search. The search is
  only a fallback when the event is automatic, estimated or missing. Set it again or reset it to
  automatic to get a value back.
- **Quality reasons** state the search window (or that the frame was hand-marked). If the best frame
  is on a window edge, quality is capped at *moderate* with a reason saying the true maximum may be
  outside the window. If fewer than all window frames were usable, quality is capped (≥ 70% →
  moderate, else low).
- **Views:** side only.
- **Limitations:** for a backhand the wrist is often hidden behind the body from one side, and those
  frames are skipped. This is only the horizontal distance in the image.

### `reach-back-hold-v1` — how long full reach-back lasts (a span)
- **Id:** `reach-back-hold-time`. Unit: ms. Kind: **measured-2d** — it is a direct count of video
  frames of an image-plane distance (the same one as `reach-back-v1`); the 95% band is a definition,
  not a model of hidden geometry, so it isn't labelled an estimate.
- **What:** the owner's model is that full reach-back is **a split second**: plant, full extension for
  a brief moment, then it springs forward. Staying at full reach-back for a while can mean the arm is
  dragging. This measures how long the throwing wrist stays **within 95% of its full reach-back
  distance** behind the hips (along the target direction).
- **Formula:** take the full reach-back frame and value from `reach-back-v1` (a hand-marked frame
  wins), then move to the **local peak** (highest 3-frame running median within ± max(2 frames,
  20 ms)) if it is higher — see §5. On the **raw** per-frame wrist-behind-hips values, extend left and
  right from that frame while the value is ≥ 95% of the peak value. A **gap of 1 frame** (a dip below 95%, or a frame
  where the wrist or hips weren't seen) is bridged when the run continues straight after it; two in a
  row end the span. Duration = (last frame − first frame + 1) ÷ fps. The span is stored as the
  frameRange [first, last], marked `span: true` in the catalog, and drawn as a shaded, labelled span
  on the timeline and the tempo bar; on the review card the throwing arm is highlighted only while the
  video is inside it.
- **Uncertainty:** each end of the span is only known to about ±1 frame, so the reasons state
  ±√2 × one frame (±12 ms at 120 fps, ±24 ms at 60 fps, ±47 ms at 30 fps). At 30 fps one frame is
  33 ms, so the 120 ms rule threshold is only about 4 frames: **frame rate limits this a lot**.
- **Quality:** limited by `reach-back-wrist-distance` (insufficient when it is, e.g. full reach-back
  cleared), then capped by frame rate like timing (≥ 120 fps high, 60 fps moderate, below that low).
  *Low* if the span runs into the start or end of the clip (it may be longer). Insufficient if the
  wrist never got behind the hips.
- **Views:** side only (like `reach-back-v1`).
- **Limitations:** near full extension the wrist moves slowly, so a 95% band is wider in time than
  the eye's "moment at the back"; compare clips with each other rather than with a fixed number. Arm
  movement toward or away from the camera isn't seen.

### `shoulder-hip-width-ratio-v1`
- **Id:** `shoulder-width-ratio-at-plant`. Unit: ratio. Kind: **estimate**.
- **What:** a rotation proxy. It compares how wide the shoulder line looks with how wide the hip
  line looks at plant. A smaller ratio suggests the shoulders are more closed (turned away) than the
  hips.
- **Formula:** |left shoulder − right shoulder| ÷ |left hip − right hip| (aspect-corrected), median
  over plant ±1 frame. It's *insufficient* if the hips look almost edge-on (width under 0.05
  body-heights), because the ratio would be unstable.
- **Views:** rear (best), front-oblique.
- **Limitations:** it depends strongly on camera placement. It can't tell rotation direction, and it
  isn't an angle in degrees.

### `shoulder-arm-angle-2d-v1` — upper arm vs chest line (shoulder collapse)
- **Ids:** `shoulder-arm-angle-power-pocket` and `min-shoulder-arm-angle-pull`. Unit: deg. Kind:
  **estimate** (a flat picture of a 3D angle).
- **What:** the angle at your **throwing shoulder** between the line to your **other (lead,
  non-throwing) shoulder** — the chest line — and your **upper arm** (throwing shoulder → elbow).
  About 90° or more means the elbow is level with or ahead of the chest line. Less means the elbow
  has fallen back behind it ("shoulder collapse"): the arm lags behind the body and has a harder time
  staying sped up.
- **Formula:** interior angle lead shoulder – throwing shoulder – elbow (aspect-corrected), median of
  3 frames.
  - *Power pocket* value: at the **power-pocket** moment, chosen in this order: a hand-marked
    power pocket; a hand-marked upper-arm acceleration (older analyses used it as the pocket); the
    power-pocket estimate; the upper-arm acceleration estimate; elbow extension (a reason says which
    was used). **Changed in this version:** it used to be upper-arm acceleration (the *start* of the
    pull). The owner defines shoulder collapse and elbow hugging *in the power pocket*, which is a
    little later — hand close to the chest, elbow leading — so the dedicated event is the better
    moment. The "smallest during the pull" window now starts there too.
  - *Smallest during the pull*: the smallest 3-frame median from the **power pocket to release**,
    or to pocket + 0.15 s if release isn't marked. Frames where the three points average under 60%
    visibility are skipped, and quality drops if many are skipped (≥ 70% usable → moderate, else
    low). The window starts at the pocket, not at plant: around full reach-back the arm is
    naturally behind the chest line, so a minimum taken from plant would always be tiny.
- **Sides:** throwing and lead shoulders come from style × handedness (`setupLandmarks`). Labels are
  never mirrored.
- **Quality:** never above *moderate* (2D estimate). Capped at *low* when:
  - the clip is a **side view** — "From a side view this angle opens toward/away from the camera,
    so the app sees only part of it — a rear-view clip gives a better reading.";
  - the lead shoulder averaged under 60% visibility (it is often hidden behind the body from the
    side);
  - the shoulders look nearly edge-on (shoulder line under 0.08 body heights), so the direction of
    the chest line is uncertain;
  - the pocket event is only an estimate, or frame rate is under 60 fps.
- **Views:** rear (best), front-oblique, side.
- **Limitations:** the chest line and the upper arm mostly move in a roughly **horizontal** plane.
  A camera at hip height sees that plane almost edge-on from the side *and* from behind, so the
  picture angle can swing a lot with small camera or body changes. A rear camera a little above
  shoulder height helps. The pocket frame is an estimate unless you mark it. Thresholds in the
  coaching rule are placeholders.

### `arm-torso-angle-2d-v1` — upper arm vs torso (elbow up and away)
- **Ids:** `arm-torso-angle-power-pocket` and `min-arm-torso-angle-pull`. Unit: deg. Kind:
  **estimate**.
- **What:** the angle at your **throwing shoulder** between your **torso** (throwing shoulder →
  throwing-side hip) and your **upper arm** (throwing shoulder → elbow). Around 90° means the elbow
  is "up and away" from the body. Much less means the elbow is hugging the ribs.
- **Formula:** interior angle throwing hip – throwing shoulder – elbow (aspect-corrected), median of
  3 frames. The pocket frame and the pull window are chosen the same way as for
  `shoulder-arm-angle-2d-v1`.
- **Quality:** never above *moderate*. **Side view:** capped at *low* with the same side-view reason,
  **unless** the chest is facing the camera fairly squarely at that frame: the apparent shoulder
  width is at least **60%** of its widest in the clip, *and* that widest width is at least
  **0.12 body heights** (so a clip filmed edge-on throughout doesn't count). Then it may be
  *moderate*, with a reason saying why. Estimated pocket events and low frame rate cap it as above.
- **Views:** rear (best), front-oblique, side.
- **Limitations:** this angle is in the body's front (frontal) plane, which a rear or front camera
  sees face-on, so it's more trustworthy from there. From the side it's only fully visible when the
  chest happens to face the camera. A shrugged shoulder can make the elbow look higher than it is.
  Thresholds in the coaching rule are placeholders.

### Angles at the key positions (issue #61, `src/core/measurements/keyAngles.ts`)
These give the "Your angles" card a foot, hips, shoulders and arm row at every key moment. Their
targets are **proposed** (§6, "Proposed — not yet approved"): shown on the card, never in a score.
Each value is the median of the moment's frame and its two neighbours, with the §3 quality rules.

**Full reach-back moment.** The `max-reach-back` event (a hand mark wins). It is never estimated
from behind, so without it the app uses the **most-coiled moment**: the frame with the smallest
shoulder turn (3-frame running median, `body-turn-v1`) in the same window around plant as
`reach-back-max-v1` (plant − 0.25 s → the earliest of arm acceleration, plant + 0.35 s, release). A
reason says so; the hip turn and elbow taken there are capped at *low* (a stand-in moment), the
shoulder turn is not (the coil *is* its value). On a window edge: *low*. A full reach-back you
**cleared** gives no value (no search), as for `reach-back-v1`.

**Finish moment.** A marked follow-through; else **0.25 s after release**; else 0.25 s after the
throwing wrist's fastest moment (release is never automatic), capped at *low* with a reason. If the
clip ends first: *insufficient* ("keep filming…").

#### `elbow-angle-2d-v1` at full reach-back
- **Id:** `elbow-angle-at-reach-back`. Unit: degrees. Kind: measured-2d. Shoulder–elbow–wrist of the
  throwing arm (180° = straight), as `elbow-angle-at-release`, at the full reach-back moment.
- **Views:** side (best), rear and front-oblique (the arm reaches toward / away from the camera there,
  so it looks more bent than it is).

#### `body-turn-at-moment-v1` — hip and shoulder turn at a moment (estimates)
- **Ids:** `shoulder-turn-at-reach-back`, `hip-turn-at-reach-back` (deg, at full reach-back) and
  `hip-shoulder-separation-at-plant` (deg, at plant). Kind: **estimate**.
- **What:** the per-frame hip-line and shoulder-line turn from `body-turn-v1` (`signal/rotation.ts`,
  issue #44): **0° = side-on** (the line along the target line, plant side toward the target),
  **90° = square** to the target, **negative = coiled past side-on** (back turned toward the target).
  The separation is hip turn − shoulder turn: **+ = the hips are more open than the shoulders**.
- **Quality:** never above *moderate* (a flat picture plus the pose model's depth guess). *Low* when
  the turn curves are rough (side view, jumpy depth) or the line's per-frame quality averages under
  0.5 around the moment; *insufficient* when depth is unusable or the view can't show the turn. The
  turn's own reasons are added.
- **Views:** rear (best), front-oblique (an off-line camera shifts every angle by the same amount),
  side (rough).

#### `knee-angle-2d-v1` at the finish
- **Id:** `plant-knee-angle-at-finish`. Unit: degrees. Kind: measured-2d. Plant hip–knee–ankle at the
  finish moment. **Views:** side only.

#### `hips-over-foot-2d-v1` — hips over the plant foot at the finish
- **Id:** `hips-over-plant-foot-at-finish`. Unit: degrees. Kind: measured-2d.
- **What:** how far the line from the **plant ankle** up to the **hip midpoint** leans from vertical at
  the finish. **0° = hips straight over the foot, + = past it toward the target, − = still behind
  it.** `leanFromVerticalDeg(ankle, hipMid)`, sign flipped for image-left targets.
- **Views:** side only; needs the target image-left or image-right. A tilted camera adds error.

### `interval-v1`
- **Ids:** all `interval-*` ids. Unit: ms.
  plant→release, plant→brace, plant→full reach-back, plant→hips fire (pelvis start), full reach-back→hips fire, hips
  fire→power pocket, pelvis start→torso start, torso start→arm acceleration, arm
  acceleration→release, elbow extension→release.
- **Formula:** end time − start time. **Uncertainty** = √(u₁² + u₂²), where each event's uncertainty
  is at least half a frame. It's written in the reasons, e.g. "±24 ms" for two manual marks at
  30 fps.
- **Kind:** measured-2d, or estimate if either event is estimated.
- **Quality:** capped by frame rate (≥ 120 fps high, 60 moderate, 30 low). Also capped by each
  event: an automatic event at its confidence, an estimated event at *low*. It's *low* when the
  uncertainty is as big as the interval itself. **Negative intervals** (events out of order) are
  kept, flagged *low*, and given a reason. They are never hidden. Exception: plant→full reach-back,
  plant→hips fire and full reach-back→hips fire are **signed** — hips may normally fire just before or after either — so
  a negative value is a finding and isn't downgraded for its sign. *Insufficient* (value null) when
  either event is missing or not detected.
- **`uncertaintyMs`:** the combined ± uncertainty is also stored on the measurement, so rules can
  check whether a value is past a threshold by more than its uncertainty.

### Hip-fire timing check (rules `hips-fire-early`, `hips-fire-late`)
Owner's model: **good** = hips fire at or just after plant, roughly together with full reach-back;
**early** = hips fire clearly before plant (spinning / opening early, the brace is lost); **late** =
hips fire well after full reach-back or around the power pocket (an arm-led throw).

Thresholds now come from the §6 table (`plant-to-hips-fire`, `reach-back-to-hips-fire`,
`hips-fire-to-pocket`); the values are unchanged.

| Rule | Fires when | Starting threshold (PROVISIONAL) |
|---|---|---|
| `hips-fire-early` | plant → hips fire is below the limit | **< −40 ms** (hips more than 40 ms before plant) |
| `hips-fire-late` | full reach-back → hips fire above the limit, **or** hips fire → power pocket below the limit | **> +60 ms**, or **< +20 ms** |

- These thresholds are hand-picked placeholders, **not validated**. They will be tuned from labelled
  throws (Labels & Accuracy page and `npm run benchmark`; plant, hips fire, full reach-back and power
  pocket are all confirmable labels).
- **Precision:** both rules only conclude when the value is past the limit by **more than its ±
  uncertainty** (`needsMarginBeyondUncertainty`); otherwise the observation is "insufficient evidence"
  and a limitation says the value is too close to call. Timing measurements are also capped by the
  fps policy, so at **30 fps** the check normally says the precision is insufficient (hand marks are
  ±17 ms each, an estimated hips-fire ±100 ms). At 60 fps it can be "possible"; at 120+ fps with hand
  marks it is the most reliable. It is a technique interpretation, so never more than "possible".
- From the side view hips fire is only a low-confidence estimate (above), which also keeps the check
  at "insufficient evidence" unless you mark hips fire yourself.
- **View:** `computeIntervals` has no view input, so it returns all intervals with view "other".
  `computeIntervalsWithOptions(events, fps, { view })` sets the view and leaves out intervals the
  catalog doesn't allow for that view.

### `pose-detection-rate-v1`
- **Id:** `pose-detection-rate`. Unit: ratio (0–1). Always included.
- **What:** the share of analysed frames in which a person was detected.
- **Quality:** ≥ 0.9 high, 0.7–0.9 moderate, below 0.7 low. *Insufficient* if no frames.
- **Limitations:** a detected person can still have badly tracked limbs. Check each measurement's
  own quality.

---

## 4. Statistics (`src/core/stats`)
- **Median and quartiles** use linear interpolation between sorted values (the common "type 7"
  rule, the same as spreadsheets). IQR = Q3 − Q1.
- **SD** is the sample standard deviation (divides by n − 1). **CV** = SD ÷ |mean|, only meaningful
  for quantities that can't be negative, like durations.
- `summarize()` flags **smallSample** when n < 5 ("too few throws").
- `compareSamples(baseline, followUp)` gives the median difference (follow-up − baseline), both
  counts, whether the two IQRs overlap, and warnings for small samples and overlapping spread. It is
  descriptive only. There is no significance test.
- Values that aren't finite are ignored. Functions return `null` rather than make up a value when
  there's too little data.

---

## 5. Window (multi-frame) measurements

Code: `src/core/measurements/windows.ts` (the maths) and `windowMeasures.ts` (the measurements).

Most measurements above read **one moment** (an event frame ±1). Some movements only make sense
over **several frames** — "does the elbow stay ahead of the chest through the pull?", "does the
plant foot stay still?", "how long is the hand at the back?". And an automatic event can easily be a
frame or two off, which moves a single-frame reading a lot when the body is moving fast. A **window
measurement** summarises a span of frames instead. Every window measurement is drawn as a shaded
span on the timeline (`span: true` in the catalog).

### How windows are anchored (so a frame or two of event error barely matters)
- **Event slack.** A window that starts at an event that may be early starts **max(2 frames, 20 ms)**
  after it (2 frames at 30–120 fps, 5 at 240 fps). If the plant mark is 2 frames early, the window
  still begins after the foot is really down.
- **Fractional anchors.** The *late pull* starts **halfway** from full reach-back to release. An
  error of k frames at either end moves its start by only about k/2 frames.
- **Groups, not single frames.** "Start" and "end" positions are the **median of a small group of
  frames** (3 frames at 120 fps, 2 below), never one raw frame.
- **Robust statistics.** Medians, shares of frames, and ranges of a **3-frame running median** (so a
  one-frame jump of a landmark doesn't count). A gap stays a gap: the running median is empty
  wherever the frame itself is missing.
- **Signal anchors.** Where a window describes a *peak* or a *delay between two curves*, the peak /
  delay is found in the signal itself; the event only bounds the search.

### Quality rules for windows
Everything in §3 still applies (hidden points are never filled in, visibility, camera view, frame
rate, aspect ratio, body size). On top of that:
- **Usable frames:** fewer than 40% of the window's frames (or fewer than 3) → *insufficient*;
  under 70% → *low*; under 90% → *moderate*; otherwise a note says how many were skipped.
- **Anchor events — gentler than for a single frame.** A hand-marked anchor costs nothing. An
  automatic one with moderate confidence caps at *moderate*. An **estimated** or **low-confidence**
  anchor caps at ***moderate*** (not *low*, as it would for a single frame) **when its ± uncertainty
  moves the window by at most a quarter of the window's length** — then a whole-window figure
  changes only a little, and the reason says so. Otherwise it caps at *low*.

### `pull-window-v1` — the late pull
- **Window:** from halfway between full reach-back (a cleared or missing one → plant, with a note)
  and release, through release. Without a marked release: through the power pocket + 0.15 s; without
  either: *insufficient* ("mark release"). At least 3 frames are needed. The power pocket isn't used
  at all when release is marked, so an estimated pocket can't move these values. *Why not the whole
  pull from full reach-back?* Right after full reach-back the arm is naturally behind the chest
  line, so the first half would always look "collapsed" and say nothing.
- **`shoulder-arm-angle-pull-median`** (deg, estimate): the median of the per-frame shoulder–upper-arm
  angle (§3, `shoulder-arm-angle-2d-v1`) over the late pull. Reasons also give the lowest 10% and the
  highest value. Frames whose three points average under 60% visibility are skipped.
- **`shoulder-arm-angle-pull-in-range`** (ratio, estimate): the share of usable late-pull frames at or
  past the `shoulder-arm-angle` target (90°) — "how much of the pull the elbow stayed ahead".
- **`arm-torso-angle-pull-median`** (deg, estimate): the same median for the upper arm vs torso angle.
- **`elbow-ahead-share-pull`** (ratio, measured-2d, **side view** only, needs image-left/right
  target): the share of usable late-pull frames where the throwing **elbow is ahead of the chest**
  (the shoulder midpoint) along the target direction. Reasons give the longest stretch behind, in
  frames and ms. Only the along-the-target position is seen.
- **Quality:** the arm-angle medians follow the §3 arm-angle rules — never above *moderate*; side
  view *low* (arm vs torso may be *moderate* when the chest faces the camera through the window);
  lead shoulder hidden or shoulders edge-on → *low*; under 60 fps → *low*. The elbow share uses the
  fast-phase frame-rate caps (under 60 fps *low*, under 120 fps *moderate*).

### `plant-foot-window-v1` and `plant-knee-window-v1` — the brace (plant → 150 ms)
- **Window:** from plant + slack to plant + 150 ms. The first and last groups of frames are compared
  (groups of 3 at 120 fps, 2 below; at 30 fps the window is 4 frames and still works).
- **`plant-foot-slide-early`** (bodyHeights, side/rear): distance between the plant ankle's median
  position in the first and last groups ÷ body-height proxy. Doesn't need release.
- **`plant-foot-turn-early`** (deg, estimate, rear/front-oblique): foot angle (§3,
  `plant-foot-angle-v1`) in the first group − in the last group; **+ = the toe turned toward the
  target**. Same caveats and caps as the foot angle (never above *moderate*).
- **`plant-knee-give-early`** (deg, side): lowest plant-knee angle (3-frame running median) in the
  window − the knee angle in the first group. **Negative = the knee bent more.** The first couple of
  frames after contact (normal cushioning) are deliberately not counted — this is about the leg
  *continuing* to fold, and it keeps the reference steady when the plant mark is a frame or two off.

### `head-window-v1` — `head-sway-throw`
Range (max − min) of the head's horizontal position (nose, 3-frame running median, ÷ body-height
proxy) from plant to release (without release: plant + 0.35 s, with a note). Side view: toward/away
from the target; rear view: sideways. Always at least as big as `head-drift`.

### `follow-through-window-v1` — `follow-through-sway`
Range of the head's horizontal position (3-frame running median) while **holding the finish**: from a
hand-marked follow-through, or release + 0.25 s, for up to 0.4 s. *Insufficient* if less than 0.2 s
of video is left after that start. A deliberate step-through reads as sway.

### `rotation-lag-window-v1` — `hip-shoulder-separation-lag`
Rear / front-oblique only. The hip-line and shoulder-line widths (÷ body-height proxy, smoothed as in
§1) give two "turning speed" curves (how fast each width changes). Over **plant − 0.3 s → plant +
0.4 s** the app finds the **delay that best lines up the shoulder curve with the hip curve**
(correlation over the whole window, delays up to ±150 ms, refined to a fraction of a frame). **+ =
the shoulders follow the hips.** It uses the whole turn, so it doesn't depend on exactly where the
hips-fire or torso-start events were put. Quality: never above *moderate* (2D width proxy); timing
frame-rate caps; *low* if the curves don't match well (correlation under 0.5) or the best match is at
the ±150 ms edge; *insufficient* if neither line clearly turned (rate under 0.3 body heights/s).
`uncertaintyMs` = one frame.

### Reach-back hold, re-anchored
`reach-back-hold-v1` (§3) now starts from the **local peak**: the highest 3-frame running median within
± event slack of the full reach-back frame. A mark a frame or two off the true peak would otherwise
lower the 95% bar and stretch the span. A reason says when the peak moved.

### What the tests show (synthetic throws only)
`windowMeasures.test.ts` shifts each anchor event by −2, −1, +1 and +2 frames at 120 fps:

| Measurement | Change from ±2 frames of event error | Single-frame comparison |
|---|---|---|
| `hip-shoulder-separation-lag` | under 0.5 ms (plant shifted) | — |
| `plant-foot-slide-early`, `plant-foot-turn-early` | none for a still or steadily moving foot | — |
| `plant-knee-give-early` | under 2.5° | `plant-knee-flex-change` moves over 3× as much (about 9°) |
| `shoulder-arm-angle-pull-median` | under 2° on a plateau-shaped pull; less than half the single-frame change on the cartoon's fast-sweeping arm; **none** when only the estimated power pocket is off | `shoulder-arm-angle-power-pocket` moves about 20° |
| `shoulder-arm-angle-pull-in-range`, `elbow-ahead-share-pull` | none on the test throws | — |
| `head-sway-throw` | under 15% (the head moves fastest right at plant and release) | — |
| `follow-through-sway` | under 5% | — |
| `reach-back-hold-time` | at most one frame | — |

A value that sweeps quickly through a window still moves a little when the window moves — windows
reduce the effect of event error; they can't remove it for a fast ramp.

### Rules prefer windows when the event is weak
A coaching rule can carry a **window variant** (`windowVariant` in `src/content/rules`). The engine
uses the variant **instead of** the single-frame check when the window measurement is usable **and**
either the single-frame value is unusable or an event it is read at is **missing, only estimated, or
automatic with low confidence**. The observation then says so, e.g. "(Read over the late part of
the pull rather than at one frame, because the power pocket was only estimated or uncertain.)".

| Rule | Single-frame check (read at) | Window variant |
|---|---|---|
| `shoulder-collapse` | pocket angle, smallest in pull (power pocket) | late-pull median, share in range |
| `elbow-hugging` | pocket angle, smallest in pull (power pocket) | late-pull median |
| `plant-foot-slide` | plant → release drift (plant, release) | `plant-foot-slide-early` |
| `plant-foot-spins-open` | plant → release turn (plant, release) | `plant-foot-turn-early` |
| `plant-knee-folding` | plant → release knee change (plant, release) | `plant-knee-give-early` |
| `head-drift-forward` | plant → release head drift (plant, release) | `head-sway-throw` |
| `torso-before-pelvis` | hips fire → torso start (both rotation events) | `hip-shoulder-separation-lag` |

New rules on window measurements: `elbow-trails-chest` (side view, `elbow-ahead-share-pull` below
50%) and `finish-off-balance` (`follow-through-sway` above 0.1 body heights).

---

## 6. What the app aims for (ideal positions)

Code: `src/core/measurements/idealRanges.ts` — the **single source** for every target. Coaching
rules take their thresholds from it (`idealTrigger`), and evidence lines show "app target …" next to
the value. A test checks every rule threshold against this table.

**Three bands per value.** **Target** = where the owner's model (or, failing that, general
reasoning) says you want to be. **Watch** = just outside the target: worth a look, not a finding on
its own. **Fault** = outside the watch band. Most rules fire only in the fault band; where the
owner's own definition *is* the target edge (shoulder collapse below ~90° in the power pocket), the
rule fires as soon as the value leaves the target.

**Where the numbers come from.** *Owner* = the owner's coaching model. *Biomechanics* = general
reasoning about the direction of an effect (e.g. hips before shoulders), **not** a measured norm.
*Provisional* = a hand-picked starting value, **to tune from labelled pro / own throws** (Labels &
Accuracy page, `npm run benchmark`). Since 2026-10-25 several targets lean on studies of **other** throws
(baseball pitching, batting, the one-handed tennis backhand): see docs/RESEARCH-THROWING-BIOMECHANICS.md.
No number here comes from a published study of disc golfers, and none is a pro statistic. Every value is a flat (2D) reading, so camera view matters — the "Views"
column says how well each view shows it (best / usable / rough).

### Plant
| Range | Measurements | Target | Watch | Fault | Source (target / edges) | Views |
|---|---|---|---|---|---|---|
| `stride-length` | `stride-length` | ≥ 0.4 BH | 0.3–0.4 | < 0.3 | provisional / provisional | side |
| `plant-foot-angle` (backhand) | `plant-foot-angle-at-plant` | 80–115° (perpendicular to slightly closed) | 70–80°, 115–130° | < 70° (open), > 130° | **owner** / provisional | rear best, front-oblique, side rough |
| `plant-foot-angle-forehand` | `plant-foot-angle-at-plant` | 0–35° (pointing roughly at the target, like a pitcher's front foot) | 35–50° | > 50° (across the line) | biomechanics (pitching) / provisional | rear best, front-oblique, side rough |
| `plant-knee-at-plant` | `plant-knee-angle-at-plant` | 130–175° (athletic bend; pitchers land at 131–137°) | 120–130°, 175–180° | < 120° | biomechanics (pitching) / provisional | side |
| `torso-lean-at-plant` | `torso-lean-at-plant` | −20° to +5° (upright or slightly back) | −30 to −20°, +5 to +15° | < −30°, > +15° | biomechanics / provisional | side |
| `plant-foot-slide` | `plant-foot-drift`, `plant-foot-slide-early` | ≤ 0.03 BH | 0.03–0.05 | > 0.05 (~9 cm) | biomechanics / provisional | side best, rear |
| `plant-foot-turn` (backhand) | `plant-foot-rotation-after-plant`, `plant-foot-turn-early` | −15° to +15° | ±15–30° | beyond ±30° | biomechanics / provisional | rear best, front-oblique |
| `plant-knee-give` | `plant-knee-flex-change`, `plant-knee-give-early` | ≥ 0° (holds or straightens) | −15 to 0° | < −15° (folding) | biomechanics (pitching; one disc golf study) / provisional | side |
| `plant-to-brace` | `interval-plant-to-brace` | ≤ 100 ms | 100–150 ms | > 150 ms | provisional / provisional | any (timing) |

### Hips fire
| Range | Measurements | Target | Watch | Fault | Source | Views |
|---|---|---|---|---|---|---|
| `plant-to-hips-fire` | `interval-plant-to-pelvis-start` | −40 to +40 ms (around the plant) | −80 to −40, +40 to +80 ms | < −80 (spinning out), > +80 ms | **owner** (backed by pitching research) / provisional | rear best, front-oblique, side rough |
| `reach-back-to-hips-fire` | `interval-reach-back-to-pelvis-start` | −50 to +30 ms (≈ same moment) | −100 to −50, +30 to +60 ms | > +60 (arm-led), < −100 ms | **owner** / provisional | all, mark events by hand |
| `hips-fire-to-pocket` | `interval-pelvis-start-to-power-pocket` | ≥ 50 ms | 20–50 ms | < 20 ms | **owner** / provisional | all |
| `hips-before-shoulders` (backhand) | `interval-pelvis-to-torso-start`, `hip-shoulder-separation-lag` | 20–100 ms (shoulders stay slightly behind, as in a one-handed tennis backhand) | 0–20, 100–180 ms | < 0 (shoulders first), > 180 ms | biomechanics (tennis backhand; ms estimated) / provisional | rear best, front-oblique |
| `hips-before-shoulders-forehand` | `interval-pelvis-to-torso-start`, `hip-shoulder-separation-lag` | 15–60 ms (pitchers ≈ 24–60 ms) | 0–15, 60–120 ms | < 0 (shoulders first), > 120 ms | biomechanics (pitching) / provisional | rear best, front-oblique |

### Full reach-back
| Range | Measurements | Target | Watch | Fault | Source | Views |
|---|---|---|---|---|---|---|
| `plant-to-reach-back` | `interval-plant-to-reach-back` | −30 to +60 ms (at the plant) | −40 to −30, 60–120 ms | < −40, > 120 ms | **owner** + coaching / provisional | side best |
| `reach-back-distance` (backhand) | `reach-back-wrist-distance` | ≥ 0.25 BH | 0.15–0.25 | < 0.15 | provisional / provisional | side |
| `reach-back-hold` (backhand) | `reach-back-hold-time` | ≤ 80 ms (a split second) | 80–120 ms | > 120 ms (dragging) | **owner** / provisional | side, 120 fps+ |

### Power pocket (the pull) — backhand unless marked
| Range | Measurements | Target | Watch | Fault | Source | Views |
|---|---|---|---|---|---|---|
| `shoulder-arm-angle` | `shoulder-arm-angle-power-pocket`, `min-shoulder-arm-angle-pull`, `shoulder-arm-angle-pull-median` | ≥ 90° | 80–90° | < 80° | **owner** (collapse below ~90°) / provisional | rear best (camera a little above shoulder height), front-oblique, side rough |
| `shoulder-arm-in-range` | `shoulder-arm-angle-pull-in-range` | ≥ 80% of the late pull | 50–80% | < 50% | **owner** / provisional | as above |
| `arm-torso-angle` | `arm-torso-angle-power-pocket`, `arm-torso-angle-pull-median` | 80–115° (owner's ~90°, with room for 2D; pitchers ≈ 90–94°) | 70–80°, > 115° | < 70° (hugging) | **owner** / provisional | rear best, front-oblique, side rough |
| `arm-torso-pull-min` | `min-arm-torso-angle-pull` | ≥ 70° | 60–70° | < 60° | **owner** / provisional | as above |
| `arm-torso-angle-forehand` | `arm-torso-angle-power-pocket`, `arm-torso-angle-pull-median` | ≥ 70° (forehand elbow may tuck more) | 60–70° | < 60° (pinned) | biomechanics (pitching) / provisional | front-oblique best, rear, side rough |
| `elbow-ahead-share` | `elbow-ahead-share-pull` | ≥ 80% of the late pull | 50–80% | < 50% | **owner** / provisional | side |
| `torso-before-arm` | `interval-torso-to-arm` | ≥ 10 ms | 0–10 ms | < 0 (arm first) | biomechanics / provisional | rear best |

### Release
| Range | Measurements | Target | Watch | Fault | Source | Views |
|---|---|---|---|---|---|---|
| `elbow-at-release` (backhand) | `elbow-angle-at-release` | ≥ 155° | 140–155° | < 140° | biomechanics / provisional | side best, rear, front-oblique |
| `elbow-at-release-forehand` | `elbow-angle-at-release` | ≥ 125° | 110–125° | < 110° | biomechanics / provisional | front-oblique best |
| `torso-lean-at-release` | `torso-lean-at-release` | ≤ 25° | 25–35° | > 35° | provisional / provisional | side |
| `head-drift` | `head-drift` | −0.05 to +0.08 BH | to ±0.12 | beyond ±0.12 BH | biomechanics / provisional | side |
| `head-sway` | `head-sway-throw` | ≤ 0.10 BH | 0.10–0.15 | > 0.15 BH | biomechanics / provisional | side best, rear (sideways) |

### Follow-through
| Range | Measurements | Target | Watch | Fault | Source | Views |
|---|---|---|---|---|---|---|
| `follow-through-sway` | `follow-through-sway` | ≤ 0.05 BH | 0.05–0.10 | > 0.10 BH | biomechanics / provisional | side best, rear |

### Clip quality
| Range | Measurements | Target | Watch | Fault | Source | Views |
|---|---|---|---|---|---|---|
| `pose-detection` | `pose-detection-rate` | ≥ 90% of frames | 80–90% | < 80% | provisional / provisional | all |

### Proposed — not yet approved (issue #61, 2026-11-05)
`proposed: true` in `idealRanges.ts`. These are **shown on the Your angles card** (marked "proposed
aim") but the session score skips them (`scoreThrow`; `proposedItems` judges them for display only),
no coaching rule uses them, and they are never the card's "main fix". Approving one = deleting its
`proposed` flag. Sources and confidence: docs/RESEARCH-THROWING-BIOMECHANICS.md §10. Turns: 0° =
side-on, − = coiled past side-on, + = open.

| Range | Measurement | Target | Watch | Fault | Source | Views |
|---|---|---|---|---|---|---|
| `elbow-at-reach-back` (backhand) | `elbow-angle-at-reach-back` | ≥ 140° | 120–140° | < 120° | provisional (coaching) | side best, rear / front-oblique rough |
| `elbow-at-reach-back-forehand` | `elbow-angle-at-reach-back` | 70–130° | 50–70°, 130–150° | < 50°, > 150° | biomechanics (pitching) | side best |
| `shoulder-turn-at-reach-back` (backhand) | `shoulder-turn-at-reach-back` | −45 to 0° | −60 to −45°, 0 to +15° | < −60°, > +15° | biomechanics (tennis 1BH) | rear best, front-oblique, side rough |
| `shoulder-turn-at-reach-back-forehand` | `shoulder-turn-at-reach-back` | −30 to +15° | −45 to −30°, +15 to +30° | < −45°, > +30° | biomechanics (pitching) | as above |
| `hip-turn-at-reach-back` (backhand) | `hip-turn-at-reach-back` | −20 to +30° | −35 to −20°, +30 to +45° | < −35°, > +45° | biomechanics (tennis 1BH) | as above |
| `hip-turn-at-reach-back-forehand` | `hip-turn-at-reach-back` | +10 to +45° | −10 to +10°, +45 to +60° | < −10°, > +60° | biomechanics (pitching) | as above |
| `hip-shoulder-separation-at-plant` (backhand) | `hip-shoulder-separation-at-plant` | 15–45° | 5–15°, 45–60° | < 5°, > 60° | biomechanics (batting, tennis, golf) | as above |
| `hip-shoulder-separation-at-plant-forehand` | `hip-shoulder-separation-at-plant` | 25–55° | 10–25°, 55–65° | < 10°, > 65° | biomechanics (pitching) | as above |
| `plant-knee-at-finish` | `plant-knee-angle-at-finish` | ≥ 145° | 130–145° | < 130° | biomechanics (pitching; one disc golf study) | side |
| `hips-over-plant-foot-at-finish` | `hips-over-plant-foot-at-finish` | −10 to +20° | −20 to −10°, +20 to +30° | < −20°, > +30° | provisional (coaching) | side |

The plant-foot angle at plant (`plant-foot-angle`, `plant-foot-angle-forehand`) is already an
approved range; issue #61 only adds it to the card as the "Foot" row.

**No target (on purpose):** `max-elbow-extension` (camera-dependent, context only),
`plant-knee-angle-at-release` (judged through the change since plant), `shoulder-width-ratio-at-plant`
(camera-dependent proxy — compare your own clips), `interval-plant-to-release`,
`interval-arm-to-release` and `interval-elbow-to-release` (no defensible target yet).

**Which rule uses which edge.** Fault edge (outside watch) for every rule except
`shoulder-collapse`'s power-pocket value and late-pull median, which fire on leaving the target
(< 90°, the owner's definition). Rules that existed before the table kept **exactly** the same
thresholds and scales (a regression test lists them).
