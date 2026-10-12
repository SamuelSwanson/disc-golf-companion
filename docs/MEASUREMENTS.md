# How every number is calculated

Status: **first version (v1), untuned**, last updated 2026-10-12.
Code: `src/core/signal`, `src/core/events`, `src/core/measurements`, `src/core/stats`.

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

---

## 2. Event detectors

| Event | Status it can have | Detector (`detectorVersion`) |
|---|---|---|
| Plant-foot contact | **auto** | `plant-foot-v1` |
| Full reach-back | estimated at most (side view best; not from the rear) | `reach-back-max-v1` |
| Upper-arm acceleration | estimated at most | `arm-accel-wrist-v1` |
| Elbow extension | estimated at most | `elbow-ext-rate-v1` |
| Pelvis rotation start / peak, torso rotation start | estimated, rear & front-oblique views only | `rotation-width-v1` |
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
  the camera is, and it is meaningless from the side (the hips overlap). From the side view these
  events are *not detected*, with that reason given.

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
  wins). On the **raw** per-frame wrist-behind-hips values, extend left and right from that frame while
  the value is ≥ 95% of the full reach-back value. A **gap of 1 frame** (a dip below 95%, or a frame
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
  - *Power pocket* value: at the **upper-arm acceleration** event (a hand mark wins over the
    estimate), or at **elbow extension** if that isn't available (a reason says so; it's usually a
    little later than the pocket).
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

### `interval-v1`
- **Ids:** all `interval-*` ids. Unit: ms.
  plant→release, plant→brace, plant→pelvis start, pelvis start→torso start, torso start→arm
  acceleration, arm acceleration→release, elbow extension→release.
- **Formula:** end time − start time. **Uncertainty** = √(u₁² + u₂²), where each event's uncertainty
  is at least half a frame. It's written in the reasons, e.g. "±24 ms" for two manual marks at
  30 fps.
- **Kind:** measured-2d, or estimate if either event is estimated.
- **Quality:** capped by frame rate (≥ 120 fps high, 60 moderate, 30 low). Also capped by each
  event: an automatic event at its confidence, an estimated event at *low*. It's *low* when the
  uncertainty is as big as the interval itself. **Negative intervals** (events out of order) are
  kept, flagged *low*, and given a reason. They are never hidden. *Insufficient* (value null) when
  either event is missing or not detected.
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
