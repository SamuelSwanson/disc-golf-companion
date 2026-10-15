# Future features: camera disc tracking, flight simulator, real-course 3D

Status: **idea / feasibility notes**, written 2026-10-15. Nothing here is built yet.
The owner's goal: measure the disc's flight from the phone camera instead of relying on TechDisc, feed those numbers into our own flight simulator, and eventually fly that simulator over real holes scanned with a drone.

Order of work: finish refining detection and drills first (docs/NEXT-SESSION.md). These come after.

---

## 1. Tracking the disc with the camera

### Is it possible?
**Partly yes. It works offline from a slow-motion clip, not from the live camera.**

| What | Possible from video? | Best view | Notes |
|---|---|---|---|
| Disc speed | **Yes** | Side | Disc diameter is a known 21.1 cm, so it gives the scale at the disc's distance. Accuracy maybe ±5–10% when the disc flies across the picture (perpendicular to the camera); worse if it flies toward or away from the phone. |
| Launch angle (up/down) | **Yes** | Side | The angle of the flight path in the first few frames. The phone must be level: use the phone's tilt sensor or a horizon line. |
| Nose angle | **Probably** | Side | From the side the disc looks like a thin line. Nose angle = the tilt of that line minus the launch angle. A few degrees of error is likely. |
| Hyzer / anhyzer angle | **Probably** | Rear (or front) | The tilt of the disc's ellipse as seen from behind. |
| Spin (rpm) | **With tape markings** | Elevated rear, or above | Put a high-contrast tape stripe on top of the disc and count rotations per frame. Discs spin about 13–22 turns per second, so 240 fps gives roughly 11–18 frames per turn, which can be counted. The top of the disc must be visible, which the side view can't see. |
| Wobble | **Hard** | Rear | Possible in theory from wobble in the ellipse shape; low confidence. |

### Why not live?
- A disc moves about 18–31 m/s (40–70 mph). At 30 fps it travels **60–100 cm between frames** and is just a blur.
- At **240 fps** it moves 8–13 cm per frame, which is trackable.
- Phone browsers almost never give a web page more than 30–60 fps from the camera. The phone's own slow-mo camera app can do 240 fps.
- **So the flow is:** film the throw in slow-mo with the camera app → upload the clip → the app tracks the disc. We already have the "Filmed at" fps setting this needs.

### How we'd build it
- **Finding the disc in each frame:** classic computer vision. Remove the still background, find a small moving bright blob of the disc's colour, and fit an ellipse to it. A bright, solid-colour disc and a plain background help a lot. A small trained detector could come later.
- **Scale and speed:** pixels per cm from the disc's own width (and, as a cross-check, the thrower's height from the pose skeleton). Then distance over time across the first ~10–30 frames after release, using the release moment the pose analysis already finds.
- **Disc prep sheet:** tape pattern, disc colour advice, and camera height and distance for each view.
- **Calibration:** compare against a TechDisc on the same throws if one is available, or against known speeds from a radar gun.

### Honest comparison with TechDisc
TechDisc is a sensor inside the disc, sampling thousands of times a second, so it will stay better at **spin and wobble**. A camera can get close on **speed, launch angle, and nose and hyzer angle** with good slow-mo footage. The camera's advantages: it's free, and it works with any disc.

---

## 2. Our own flight simulator

### Is it possible?
**Yes. This is well-trodden physics.** A flying disc's flight is worked out from lift, drag and a twisting force (pitching moment) that change with the disc's angle to the air. It runs in steps of a few milliseconds.
- **Starting point:** published frisbee aerodynamics research, e.g. Hummel's UC Davis thesis on frisbee flight simulation, and Potts & Crowther's wind-tunnel work on disc aerodynamics. Check the exact references before use.
- **Disc golf molds behave differently from a frisbee.** Few published coefficients exist for specific golf discs. Practical plan: map each disc's flight numbers (speed / glide / turn / fade) to coefficient adjustments, then tune against real throws (where the disc landed, and TechDisc data when available).
- **Inputs from section 1:** speed, launch angle, nose angle, hyzer, spin (or an estimate when not measured), and the release height from the pose skeleton.
- **Display:** a 3D flight path in the browser with Three.js (free), first over a flat field.

---

## 3. Real holes in 3D from a drone flyby

### Is it possible?
**Yes, but the processing is heavy and can't run in the browser.**

Two routes, cheapest first:

**Route A: no drone needed (recommended first).**
- Use **free public elevation data** for the ground shape. In the US, the USGS 3DEP lidar program covers much of the country at about 1 m detail, and its lidar often shows tree heights too.
- Add **satellite or aerial imagery** for the ground texture. Check each source's licence.
- The user places the tee, basket and OB lines on a map. Trees come from the lidar canopy heights, or the user draws them.
- **Pros:** free, no drone, and the processing is light enough to run once per hole.

**Route B: drone video → 3D model (photogrammetry).**
- Fly a slow orbit or grid over the hole, then turn the video frames into a 3D model with free tools, e.g. **OpenDroneMap / WebODM** or **COLMAP**. Newer "Gaussian splatting" methods give near-photo-real views and there are browser viewers for them.
- This processing needs a desktop computer with a decent graphics card, or a paid cloud service. It is **not** done in the browser.
- **For the simulator** we'd still need a simplified collision version (ground + tree trunks/canopy blobs), because photo-real trees in these models are fuzzy shapes that a disc can't "hit" properly.
- **Files are big** (50–500 MB per hole). Free hosting has per-file limits (GitHub Pages 100 MB per file; Cloudflare Pages 25 MB), so we'd need object storage, e.g. Cloudflare R2's free tier (10 GB at the time of writing — check before relying on it).

**Rules to respect:** drone flying laws (in the US: FAA rules, the recreational TRUST test, or Part 107), and many parks and courses ban drones. Get the course's permission before flying.

---

## Suggested phases (each one usable on its own)

| Phase | What | Needs |
|---|---|---|
| A | Disc tracking from side-view slow-mo uploads: speed, launch angle, nose angle | 240 fps clip, bright disc, plain background |
| B | Rear view: hyzer angle. Tape-marker spin from an elevated view | Tape on the disc, a second clip or angle |
| C | Flight simulator over a flat field, fed by A/B or by manual numbers / TechDisc data | Disc flight-number table, tuning against real landing spots |
| D | Real holes from free elevation data + imagery, with the user placing tee and basket | US lidar coverage (other countries vary) |
| E | Drone-scanned holes (photogrammetry) imported as a 3D model | Desktop processing, file hosting, flying permission |

## Open questions for the owner
- Which disc colour and tape pattern are you willing to use for tracking tests?
- Do you have access to a drone, and to a course that allows flying?
- Should the simulator show only your throws, or also "what if" changes (e.g. +5 mph, 2° less nose up)?

---

## Update 2026-10-15: phone app, accounts and storage (discussed with the owner)

**A phone app removes the frame-rate limit.**
- Phone apps can record at **240 fps in-app** (iPhone through AVFoundation; many Android phones through Camera2 high-speed sessions). Browsers can't.
- Flow: record in the app → analyse a few seconds later → speed and angles go to the simulator. Near-live, with no switching to the camera app.
- **How:** wrap the existing React app with **Capacitor** (reuses almost all of our code) and add a native high-fps camera plugin. React Native with VisionCamera is the alternative if more camera control is needed. MediaPipe also has native SDKs.
- **Costs** (break the "free" priority, so the owner decides when): Apple developer account $99/year; Google Play $25 one-time. Android test builds can be installed on the owner's own phone for free.
- **Plan:** stay a web app now; add the Capacitor phone app when disc tracking (Phase A) starts.

**Terrain: free sources (recommended first).**
- **USGS 3DEP lidar:** public domain, most of the US, ~1 m elevation, often including tree heights. Download through The National Map or OpenTopography.
- **USDA NAIP aerial imagery:** public domain, ~0.6–1 m, for the ground texture.
- Drone photogrammetry becomes an optional upgrade later.

**Accounts and storage (the owner's design).**
- Log in. Per person, keep only the **first throw ever + the last 2 throws** for form coaching: skeleton data and results, no video. Tiny storage, and it gives a "where you started vs. now" view.
- **Courses** are processed once and shared by all users.
- **Free tiers to start:** Supabase or Firebase (auth + database); Cloudflare R2 (course files). Check the current limits before choosing.
- **Required once body data is stored:** a privacy policy, "delete my account / my data", and clear consent.
- **Timing:** add accounts when the simulator and shared courses need them.

---

## Update 2026-10-15 (later): pro drone footage, linking the simulator, app-only features

**Pro tour drone flyovers → 3D holes**
- **Technically possible, with limits.** Broadcast flyovers are short, compressed, cut and zoomed, and carry graphics. Photogrammetry and Gaussian splatting need many overlapping, steady views. Expect a nice-looking model from roughly the drone's path, but patchy ground and trees, and weak collision geometry.
- **Ownership is the main blocker.** The footage belongs to the DGPT and media crews (e.g. JomezPro), and courses are often private property. A 3D model built from their footage and shipped in the app is derived from their work, so it needs permission or a licence.
- **Plan:**
  - Hole geometry from USGS lidar (legal, accurate).
  - Pro footage only with permission. A partnership ("fly the actual DGPT hole") is the pitch.
  - Without permission, footage is only the owner's private visual reference for placing tees, baskets and OB.

**Simulator + biomechanics: separate tools, linked by the throw**
- One throw record links the body analysis (form) and the disc flight (simulator). This is the app's unique angle: TechDisc sees the disc but not the body; form apps see the body but not the disc. Example: "the elbow collapsed in the pocket → speed down 4 mph → landed here".
- **On phones:** a 2D skeleton replay beside the 3D flight path first; a 3D avatar later.
- **Performance:** the terrain is the heavy part, not the flight maths. Load it in tiles and at lower detail on phones.

**Features that need, or work much better in, a phone app**
- **Smartwatch on the throwing wrist** (Apple Watch / Wear OS): arm speed and rotation from its motion sensor, plus **haptic timing cues** in drills (a buzz = "fire the hips now").
- **240 fps capture;** native MediaPipe on the phone's GPU/NPU (faster, better battery).
- **GPS course mode:** auto-detect the course and hole, measure throw distance by walking to the disc, scorecard.
- **Offline at the course;** reliable audio with the screen locked; keep the screen awake; lock the orientation.
- **Reminders** for practice plans.
- **Bluetooth sensors** (TechDisc has no public API; others may).
- **Downsides:** store fees (Apple $99/yr, Google $25 one-time), review delays, a 15–30% store cut of in-app purchases. Use Capacitor so one codebase serves both the website (laptop analysis and labelling) and the phone app.

---

## Smartwatch rhythm trainer (owner's idea, 2026-10-15)

A watch worn on the throwing wrist that teaches the throw's rhythm by feel.

**Flow**
1. **Pocket start:** the watch reads wrist orientation from its gravity sensor. Holding the power-pocket position still for about 1 s gives a short "ready" tap.
2. **Rhythm cues:** a haptic pattern for the 6 steps (reach back → plant → hips fire → pocket → release → follow-through), at slow / medium tempo like a metronome. Speed it up over sessions.
3. **Motion sensing:** detect the start of the throw (the reach-back rotation) and the pull from the gyroscope and accelerometer. After the throw, report:
   - peak wrist/arm rotation speed (a rough arm-speed estimate)
   - tempo (rushed, or reach-back held too long)
   - consistency across throws
   - haptic verdict: a double tap = good tempo, a long buzz = rushed

**Coaching constraint:** plant → release at full speed is about 0.25 s, so 6 distinct buzzes can't be felt. Slow/medium tempo gets all 6 cues; game speed gets 1–2 cues ("go", "fire the hips") plus feedback after. This matches the Live Coach tempo model, so the drills can be shared.

**Technical notes (verify before building)**
- Watch motion sensors typically give ~50–100 Hz device motion. Some newer Apple Watches offer high-rate batched sensor data, which needs checking for each model and watchOS version.
- Haptic latency is tens of ms, so cues must be scheduled ahead, as with the voice-delay handling in Live Coach.
- Native code: Swift/watchOS (needs an iPhone companion app) and Kotlin/Wear OS. Capacitor doesn't cover watches. Build it after the phone app.
- **Later:** sync watch data with the camera analysis of the same throw (body + wrist sensor + disc flight).
