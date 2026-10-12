# How every number is calculated

Status: **first version (v1), untuned**, last updated 2026-10-11.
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

### `head-drift-v1`
- **Id:** `head-drift`. Unit: bodyHeights. Kind: measured-2d.
- **What:** how far the head (nose) moves **toward the target** (positive) between plant and release.
- **Formula:** (nose x at release − nose x at plant) × aspect × direction ÷ body-height proxy.
- **Views:** side only. Needs target direction.
- **Limitations:** the nose point can jump when the head turns away from the camera.

### `reach-back-v1`
- **Id:** `reach-back-wrist-distance`. Unit: bodyHeights. Kind: measured-2d.
- **What:** the furthest the throwing wrist gets **behind the hips** (away from the target).
- **Formula:** the largest value of (hip-mid x − wrist x) × aspect × direction ÷ body-height proxy,
  using 3-frame medians. It searches from 1 s before plant to release (or to 0.3 s after plant if
  release isn't marked). A plant event is needed. **Negative** = the wrist never got behind the
  hips.
- **Views:** side only.
- **Limitations:** for a backhand the wrist is often hidden behind the body from one side, and those
  frames are skipped. This is only the horizontal distance in the image.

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
