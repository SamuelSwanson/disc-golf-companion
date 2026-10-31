# Disc Golf Companion — Architecture (Phase 0)

Status: **proposed**, last updated 2026-10-11.
Priority set by the owner: **free to set up and run; video upload → biomechanics analysis → drills first.**

---

## 1. Summary of decisions

| Area | Decision | Why |
|---|---|---|
| Stack | React + TypeScript + Vite, plain CSS (custom properties + CSS Modules) | Mainstream, well documented, no server required, no CSS framework to learn. |
| Backend | **None** for the first releases | Video analysis, storage, drills and charts all run in the browser. |
| Pose model | MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`), **full** model self-hosted; heavy model as an option later | 33 landmarks including heels and toes (needed for plant foot), per-landmark visibility, runs in-browser, Apache-2.0. |
| Local data | IndexedDB via Dexie; video files in the browser's private file storage (OPFS) when the user opts to keep them | Dexie has built-in versioned schema upgrades (our migration strategy). |
| Validation | Zod schemas for imports, backups and content files | Rejects bad data with readable errors instead of silently corrupting it. |
| Tests | Vitest | Same config as Vite; fast; works for pure math modules. |
| Hosting | Cloudflare (Pages or Workers static assets), free plan, `*.pages.dev` subdomain until a domain is wanted | Free unlimited static bandwidth; other free hosts restrict ads (see §8). |
| Cost to start | **$0.** A custom domain (~$10–15/yr) is optional and only needed before applying for AdSense. | |

---

## 2. Answers to the Phase 0 questions

### Q1. Simplest practical stack
A static single-page app: React + TypeScript + Vite. All heavy work (pose estimation) runs in a Web Worker so the UI stays responsive. Nothing to install besides Node.js.

### Q2. Can the first useful version run without a backend?
**Yes.** Everything in the first five phases is client-side. A backend only becomes necessary for:
- Authorized TechDisc sync (OAuth secrets can't live in a browser), *if* an API ever exists.
- An optional AI coach (an API key can't be shipped to browsers).
- Optional cloud backup or cross-device sync.
- A contact form (avoidable with a `mailto:` link or a free form service).

When needed, the least expensive option is Cloudflare Workers on the same account (free tier: 100,000 requests/day).

### Q3. Best starting pose model
**MediaPipe Pose Landmarker.** Reasons:
- 33 landmarks including **heel and foot_index** (toe). Models with 17 COCO keypoints (MoveNet, most YOLO-pose) have **no foot landmarks**, so they can't see the plant foot. That rules them out.
- Per-landmark `visibility` and `presence` scores, which feed our confidence system.
- `VIDEO` running mode with temporal tracking, and GPU (WebGL) acceleration in the browser.
- Also outputs "world landmarks" (estimated 3D, metres). These are **model-inferred, not measured**, so we treat them as experimental and don't use them for headline numbers.

Measured model sizes (checked 2026-10-11): lite 5.5 MiB, full 9.0 MiB, **heavy 29.2 MiB**. Heavy is larger than the Cloudflare Pages per-file limit (25 MiB). The plan:
- Self-host **full** by default. It's private and doesn't depend on a third-party CDN.
- Offer **heavy** as an opt-in "high accuracy" mode that downloads from Google's model CDN, with a notice that Google receives that download request. The video itself never leaves the device.

Speed matters less here than for live camera tracking. We analyse a 2–4 s clip offline, frame by frame, so 5 frames/s of processing is fine. Accuracy matters more.

**Known weaknesses we must test on real throws:** motion blur on the throwing arm near release, the far-side arm hidden behind the torso, loose clothing, and left/right confusion when the body is side-on. A later candidate for benchmarking is RTMPose (via ONNX Runtime Web): possibly more accurate, but more setup.

### Q4. What can realistically be measured from 2D video

| Category | Examples | Label shown to user |
|---|---|---|
| **Direct (image-plane)** | Frame timestamps; landmark pixel positions; elbow/knee angle *as projected in the image*; torso lean relative to vertical (side view); foot position and when it stops moving | "Measured (2D)" + quality |
| **Estimated** | Hip/shoulder rotation *proxies* (from rear/front views, how wide the hip and shoulder lines appear); timing of peak rotation speed from those proxies; stride length relative to body height | "Estimate" + quality + method link |
| **Event timing** | Plant-foot contact, full reach-back (just after plant), arm-extension events, release (manual first; every event can be corrected by hand) | Auto / Manual / Estimated / Not detected |
| **Not measurable** | Forces, joint loading, muscle activation, exact 3D rotation angles, disc nose angle, grip pressure | Never shown as measurements |

**Frame rate decides timing precision.** At 30 fps each event is uncertain by about ±33 ms, so an interval between two events is uncertain by about ±47 ms. That's often as large as the intervals we care about (e.g. plant → pelvis rotation). Policy:
- **≥ 120 fps** (phone slow-motion): timing analysis is enabled normally.
- **60 fps**: timing shown with a "moderate precision" warning.
- **30 fps**: timing shown as "low precision"; posture and position observations still work.

**Camera views** (stored on every analysis; measurements from different views are never merged):
- **Side view** (camera perpendicular to the throwing line, about 5–8 m away, at hip height): stride, plant timing, reach-back, torso lean, elbow extension.
- **Rear view** (behind the thrower, looking down the target line): hip/shoulder rotation proxies, plant-foot alignment.
- **Front-oblique**: optional, for forehand and for seeing the throwing arm.

**Handedness.** We don't mirror labels. Measurements are computed in a **throw-relative frame**: "forward" = toward the target, "lead side"/"trail side" from a lookup table of throwing style × handedness. For example:

| Style | Hand | Plant (lead) foot | Throwing arm |
|---|---|---|---|
| Backhand | Right | Right | Right |
| Backhand | Left | Left | Left |
| Forehand | Right | Left | Right |
| Forehand | Left | Right | Left |

The table and the anatomical-left/right convention of MediaPipe's output will be **verified with labelled test clips** of both hands before any detector relies on them.

### Q5. Representing uncertainty
Every number the app shows carries metadata:

```ts
interface Measurement {
  id: string;            // e.g. "elbow-angle-throwing-arm"
  value: number;
  unit: "deg" | "ms" | "ratio" | "px" | "bodyHeights";
  kind: "measured-2d" | "estimate" | "manual" | "imported";
  quality: "high" | "moderate" | "low" | "insufficient";
  qualityReasons: string[];   // "throwing wrist visibility < 0.5 in 4 of 9 frames"
  methodId: string;           // links to docs/MEASUREMENTS.md
  view: CameraView;
  frameRange: [number, number];
}

interface DetectedEvent {
  type: ThrowEventType;       // "plant-foot-contact", "release", ...
  status: "auto" | "manual" | "estimated" | "not-detected";
  frame: number | null;
  timeMs: number | null;
  uncertaintyMs: number;      // at least ±1 frame
  confidence: "high" | "moderate" | "low";
  detectorVersion: string;
}
```

Coaching interpretations have their **own** confidence (`supported` / `possible interpretation` / `insufficient evidence`), separate from measurement quality. The UI shows both. If quality is "insufficient", the value is hidden behind an explanation, not shown as a number.

### Q6. Importing TechDisc data without an assumed API
Findings (2026-10-11):
- **No public API or developer program found.** The official help centre and features/pricing page don't mention one.
- **No data export is documented.** The help centre's article list (metrics, throw sets, throw table, simulator, apps) has nothing on CSV/JSON export or sharing.
- Documented metrics: speed (mph/kmh, stated accuracy +2/−1 mph), spin (rpm), nose angle, launch angle, hyzer angle, wobble (degrees), and advance ratio.
- Pricing: Core (free) includes unlimited throw storage; Play $4.99/mo; Premium $9.99/mo (adds automatic video capture). The page says business users should contact them.

Plan, in order: (1) manual entry using those metric fields; (2) a **generic CSV import with column mapping**, so data copied out of any spreadsheet works; (3) a dedicated TechDisc format only if a real export file appears; (4) ask TechDisc directly about export or partnership. We will never ask for TechDisc passwords or scrape their web app. *Per the owner's priorities this is now Phase 6.*

Update (2026-10-30):
- **Still no public API** (re-checked).
- **The TechDisc app can export throws as a CSV file.** We found this through a third-party open-source project (github.com/cin/disc-golf-trends), whose test file shows the columns: `id, time, timeSeconds, speedMph, speedKmh, advanceRatio, spinRpm, launchAngle, noseAngle, hyzerAngle, wobbleAngle, distanceFeet, distanceMeters, throwType, primaryThrowType, tags, notes`. **We have not seen a real export ourselves**, so the import is built against that sample and needs a real file to confirm.
- **Built: the Throws page (`/throws`)** with CSV import. A file whose columns look like the sample is read automatically ("recognised as a TechDisc export"); letter case, spaces, column order and extra or missing columns don't matter. Any other CSV gets a "which column is which?" step (with mph/km/h and feet/metres choices). Before anything is saved you see "N new, M already imported, K rows skipped (and why)". Importing the same file twice adds nothing: throws are matched by TechDisc's `id`, or by time + speed when a file has no id. The file is read on the device and never uploaded. Manual entry (step 1) is not built yet.
- **Stored record** (`ThrowRecord`, database version 6, included in backups and in "delete all data"): `source` (`techdisc`, `csv`, and later `manual`, `camera`, `watch`), the source's own id, time, style (backhand/forehand when the label maps, plus the raw label), and the metrics, each optional. **Stored units:** speed in metres per second, distance in metres, angles in degrees, spin in rpm. The page shows mph + feet or km/h + metres, following the units setting. The same record will later hold numbers from phone slow-motion video or a watch, which are less accurate than a sensor disc; `source` tells them apart.
- **To check with a real file:** that the column names match; that `timeSeconds` is Unix seconds (in the sample it equals `id`); which way positive nose and hyzer angles point; whether `primaryThrowType` is the style (Backhand/Forehand) and `throwType` the shot shape (Hyzer/Flat…); and what other style labels appear (only backhand and forehand map; others such as roller are kept as text).
- **Later: linking throws to Guided Sessions.** A Guided Session stores only its start and end time today. To show TechDisc numbers next to a session's test throws, the session must also save each test throw's time; then each test throw is matched to the TechDisc throw nearest in time (within a few seconds), after the user confirms the clock difference between phone and TechDisc. Never linked without the user confirming (see Q7).

### Q7. Associating videos with throws
- `Video` (the file and its fingerprint), `VideoAnalysis` (landmarks, events, measurements) and `Throw` (metrics) are separate records, joined by a link record `{ throwId, videoId, method: "manual" | "suggested-by-time" | "suggested-by-order", confirmed: boolean }`.
- Manual linking first. Suggestions come later: by **order within a session** (often more reliable than clocks) and by timestamp with a user-adjustable clock offset. A suggestion is never applied without confirmation.
- **Video storage:** by default we keep only the analysis plus a small thumbnail. That's tiny and survives browser storage limits. The user can opt to keep the original video in browser file storage (OPFS). If they don't, re-selecting the same file re-attaches it, recognised by size + duration + a hash of the first megabyte.

### Q8. Calculations to build (and test) before any AI coaching
1. Unit conversions (mph / km/h / m/s, deg / rad, frames ↔ ms).
2. 2D geometry: segment angles, joint angles, line orientation, normalising by body height.
3. Landmark smoothing (documented filter and parameters) and gap handling: low-visibility frames become gaps, never invented positions.
4. Velocities by finite differences on smoothed signals.
5. Event detectors, each producing a status, confidence and uncertainty.
6. Interval timing with uncertainty carried through.
7. Throw statistics: median, interquartile range, mean, SD, coefficient of variation, and small-sample flags (n < 5 → "too few throws").
8. Baseline vs follow-up comparison: median difference, spread overlap, sample-size warning.
9. A rule engine: transparent rules from observation → drill, each citing the measurements it used.

### Q9. Storing resources and drills
As **versioned content files in the repo** (`src/content/`), typed and validated by Zod in tests. They are not in the user's database.
- `creators/*.ts` — one file per coach/organisation (verified official URLs, date verified).
- `resources/*.ts` — links with original summaries, topics, related measurement IDs.
- `drills/*.ts` — original drills with every field in the brief, plus `origin: "app-original" | "external-reference"`.
- `rules/*.ts` — coaching rules that refer to drills and measurements **by ID only**.

Adding a coach or drill means adding a file. The engine stays unchanged. User-specific data (sessions, baselines, notes) lives in IndexedDB.

### Q10. Hosting

| Host (free tier) | Ads / affiliate allowed? | Notes |
|---|---|---|
| **Cloudflare Pages / Workers static assets** | Commercial sites with ads reported as allowed (to confirm in Cloudflare's self-serve terms before launch) | Unlimited static bandwidth; 500 builds/mo; 20,000 files; **25 MiB per file**; free `*.pages.dev` subdomain; Workers available later for any backend. **Recommended.** |
| Vercel Hobby | **No.** Its fair-use rules list AdSense ads and affiliate-focused sites as commercial use, which needs Pro. | Excluded. |
| Netlify Free | Allowed, but 300 credits/mo (≈10 credits per GB, 15 per production deploy); **sites pause** when credits run out | Too tight once model files and traffic add up. |
| GitHub Pages | Terms restrict commercial use | Excluded for production. Fine for source code. |

### Q11. Privacy, copyright and advertising requirements
- **Privacy:** videos are processed on-device and never uploaded. A plain-language "Where your data lives" page, export/import/delete-all controls, `navigator.storage.persist()`, and backup reminders. **Safari can erase site storage after 7 days without a visit unless the app is installed to the home screen**, so the backup reminders matter.
- **Advertising (later):** AdSense needs site approval, substantial original content, a privacy policy and `ads.txt`. In the EEA, UK and Switzerland, Google requires a Google-certified consent tool (Google's own "Privacy & messaging" is one). US state privacy laws may require an opt-out. No ads on the video analysis screen. Ads disabled in development.
- **Affiliate:** clear disclosure next to each recommendation (US FTC endorsement guides), `rel="sponsored noopener"`, and links only from a central registry with real URLs. Each programme (e.g. Amazon Associates) has its own wording rules; check them when joining.
- **Copyright:** link to original material, write our own summaries, and never rehost videos or transcripts. YouTube embeds use click-to-load on the privacy-enhanced domain, so no YouTube cookies are set until the user clicks.
- **Trademarks:** refer to TechDisc by name only to describe compatibility, with a "not affiliated" notice.
- **Safety:** a "not medical advice; stop if you feel pain" notice on drills.

### Q12. Deferred to avoid wasting time
Courses/UDisc/OpenStreetMap, 3D anything (Three.js), the flight simulator, AI coaching, TechDisc sync, accounts, cloud sync, automatic release detection (manual marking first), automatic forehand event detection (manual marking works), world-landmark 3D metrics, and ads (until the content is ready).

---

## 3. Module architecture

Rule: **`src/core/` is plain TypeScript with no React and no browser UI**. It can be unit-tested in isolation and swapped out piece by piece. UI features call core modules; core never imports UI.

```
disc-golf-companion/
├─ docs/
│  ├─ ARCHITECTURE.md        ← this file
│  ├─ MEASUREMENTS.md        how every number is calculated (methodId → method)
│  ├─ RESEARCH.md            sources, verified vs. unverified facts
│  └─ RECORDING-GUIDE.md     how to film a throw
├─ public/
│  └─ models/                self-hosted MediaPipe model + WASM
├─ src/
│  ├─ app/                   shell, routing, layout, error boundary
│  ├─ ui/                    design system: tokens.css, Button, Card, Badge, ConfidenceBadge…
│  ├─ features/              screens (React only, thin)
│  │  ├─ dashboard/
│  │  ├─ video-analysis/     upload, player, timeline, overlay, results
│  │  ├─ drills/             library, detail, recommendations
│  │  ├─ resources/
│  │  ├─ training/           (later) sessions, baseline/follow-up
│  │  ├─ throws/             throw metrics page, TechDisc / CSV import (manual entry later)
│  │  ├─ bag/                (later)
│  │  └─ settings/           data export/import/delete, preferences
│  ├─ core/                  pure logic, fully unit-tested
│  │  ├─ units/
│  │  ├─ geometry/           angles, lines, normalisation
│  │  ├─ signal/             smoothing, gaps, derivatives
│  │  ├─ pose/               landmark types, throw-relative frame, handedness table
│  │  ├─ events/             event detectors (one file per event)
│  │  ├─ measurements/       measurement calculators + quality rules
│  │  ├─ stats/              median, IQR, comparisons, small-sample flags
│  │  └─ coaching/           rule engine (observations → recommendations)
│  ├─ video/                 browser video helpers: metadata, frame seeking, fingerprint
│  ├─ workers/
│  │  └─ pose.worker.ts      runs MediaPipe off the main thread
│  ├─ data/
│  │  ├─ db.ts               Dexie schema + versioned migrations
│  │  ├─ repositories/       one per entity
│  │  └─ backup/             export/import format (versioned, Zod-validated)
│  ├─ content/               creators, resources, drills, rules (data, not code)
│  └─ monetization/          (later) ad slots config, affiliate registry
└─ tests live next to code as *.test.ts
```

### Video analysis pipeline
```
File → video/metadata (duration, resolution, fps estimate; user confirms fps)
     → pose.worker: seek frame-by-frame → MediaPipe → PoseFrame[] (with visibility)
     → core/signal: gaps + smoothing
     → core/pose: convert to throw-relative frame (style × hand × view)
     → core/events: detectors → DetectedEvent[] (user can override any)
     → core/measurements: values + quality
     → core/coaching: observations → drill recommendations (each cites evidence)
     → data: save VideoAnalysis locally
```
Frame accuracy: the HTML `<video>` element doesn't guarantee frame-exact seeking. The first version seeks by timestamp and records the actual presented frame time. Frame-exact decoding (WebCodecs + an MP4 demuxer) is a Phase 2 spike if seeking proves unreliable. **iPhone HEVC `.mov` files may not decode in Chrome on Windows**; the app detects this and explains how to re-export as H.264 or use the "Most Compatible" camera setting.

---

## 4. Dependencies

**First set (foundation):**

| Package | Purpose | Why not without it |
|---|---|---|
| `react`, `react-dom` | UI | — |
| `react-router` | Page navigation | Hand-rolled routing gets messy fast |
| `dexie` | IndexedDB wrapper | Raw IndexedDB is verbose and error-prone; Dexie has versioned migrations |
| `zod` | Validate imports, backups, content | Prevents corrupted data entering storage |
| dev: `vite`, `typescript`, `@vitejs/plugin-react` | Build tooling | — |
| dev: `vitest`, `fake-indexeddb` | Tests (incl. database tests) | — |
| dev: `eslint`, `typescript-eslint` | Catch mistakes; block `core/` importing UI | — |

**Added later, when the feature arrives:** `@mediapipe/tasks-vision` (video analysis), a chart library (choose when charts are built), `vite-plugin-pwa` (offline shell), `papaparse` (CSV import), `three` (simulator 3D, much later).

**Local requirement:** Node.js. The installed version is **22.3.0**. Current Vite needs **22.12+**, so update Node to the current LTS first (see the README).

---

## 5. Revised implementation plan (owner priority: video → biomechanics → drills)

| Phase | Scope | Done when |
|---|---|---|
| **1. Foundation** (small) | Scaffold, app shell + navigation, design tokens, Dexie + migrations, settings, backup export/import/delete, tests, git | `npm run dev`, `npm test`, `npm run build` all pass; data survives reload; backup round-trips |
| **1b. Pose spike** | Throwaway page: load a real throw video, run MediaPipe, draw the skeleton, log visibility per landmark. **Owner supplies 3–6 real clips** (side + rear, ideally 120/240 fps) | We know how well the model tracks real throws before building on it |
| **2. Video analysis MVP** | Upload, player, frame step, slow-mo, metadata + fps confirmation, recording guide, pose in worker, overlay, **manual event marking**, basic 2D angles with quality, save locally, side-by-side compare | One full manual-events analysis saved and reopened |
| **3. Drills + resources + first observations** | Original drill library, verified resource directory, rule engine with evidence-linked recommendations based on manual events + measurements | Each recommendation shows the measurement(s) that triggered it |
| **4. Automatic event detection** | Plant-foot contact first, then arm events; confidence + uncertainty; **measured error vs. owner's manual marks** | Error table published in docs; detectors below threshold stay "experimental" |
| **5. Training loop** | Priorities, baseline, drill session, follow-up, before/after comparison | Full workflow completes end to end |
| **6. Throw metrics / TechDisc** | Manual entry, generic CSV import with mapping, dedupe, charts, video↔throw links | Started 2026-10-30: CSV import (TechDisc + column mapping), dedupe, summary and list are built; manual entry, charts and links are not |
| **7. Content + monetization** | Guides, policy pages, SEO, affiliate registry, ad slots (real ads only after approval) | — |
| **8. Flight simulator** | Independent 2D model (published disc-flight research, e.g. Hummel 2003, and later CFD work), calibration, labelled uncertainty | — |
| **9. Advanced** | Courses, 3D, AI coach, sync | Only after the data sources are confirmed |

---

## 6. Major risks and limitations

1. **Frame rate and motion blur** limit timing precision and arm tracking near release. Mitigations: filming guidance, an fps-aware precision policy, manual override.
2. **Pose tracking during the throw is unproven.** The 1b spike exists to test it on real clips first.
3. **2D projection**: rotation proxies can't tell clockwise from counter-clockwise, and depend on camera angle. They're labelled estimates and never merged across views.
4. **Video formats**: HEVC/MOV support varies; slow-motion files can carry misleading frame-rate metadata, so the user confirms fps.
5. **No ground truth.** Detectors are validated only against human-marked events, and passing unit tests is not scientific validation.
6. **Browser storage eviction** (especially Safari). Mitigated with persistence requests, backups and PWA install.
7. **Left-handed/forehand mapping bugs.** Covered by synthetic tests for all four style × hand combinations, plus real clips.
8. **Mobile performance** of pose estimation is unmeasured. Desktop comes first, with a mobile fallback of manual events only.
9. **TechDisc** has no API. Its app can export a CSV, but the import is built against a third-party sample, not a real export, so the columns still need confirming.
10. **AdSense approval** needs substantial original content; it won't be approved for an app shell alone.
11. **Instructional resources**: some creators in the brief aren't verified yet (see §7).
12. **Scope creep.** This plan is long; each phase ships something usable.

---

## 7. Instructional resources — verification status

| Creator | Status | Notes |
|---|---|---|
| Overthrow Disc Golf | Partly verified | Ultiworld lists overthrowdiscgolf.com and YouTube @overthrowdiscgolf; also an academy site (overthrowdiscgolf.academy) and Patreon. Confirm against the channel's own links. |
| BlitzDG | Partly verified | Clint Easterly, distance/biomechanics focus, affiliated with Infinite Discs (per the Infinite Discs blog). Official channel URL still to confirm. |
| Nick Krush | Verified | Owner-confirmed. YouTube @NickKrush.DGandFit, nickkrush.com and Instagram link to each other. |
| Seabass22 | Unverified | Known as a drill-heavy YouTube instructor; official channel not yet confirmed. |
| DG Spin Doctor | Partly verified | Owner-confirmed name; YouTube @dgspindoctor (links to patreon.com/DGSpinDoctor). |

Resource links are added only after checking the creator's own channel/site (Phase 3).

---

## 8. Decisions needing owner approval

1. Stack and dependencies in §4.
2. Cloudflare free hosting; buying a domain postponed until the AdSense application.
3. Self-host the **full** pose model, with heavy as an opt-in via Google's CDN.
4. By default, keep the analysis but not the video file (the video is kept only by opt-in).
5. Revised phase order in §5, including the **pose spike (1b)**.
6. The fps precision policy in Q4.
7. Confirm the three unverified creators.
8. Do you own a TechDisc? If so, please export a real CSV from its app (and note the menu path) so we can confirm the import.

---

## Sources (checked 2026-10-11)
- TechDisc features & pricing — https://shop.techdisc.com/pages/features-pricing
- TechDisc metrics — https://techdisc.freshdesk.com/support/solutions/articles/153000074253-techdisc-metrics
- TechDisc help centre index — https://techdisc.freshdesk.com/support/solutions
- MediaPipe Pose Landmarker — https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker/index , web guide …/web_js
- Model sizes: HTTP HEAD on storage.googleapis.com/mediapipe-models/pose_landmarker/*
- Cloudflare Pages limits — https://developers.cloudflare.com/pages/platform/limits/
- Vercel Hobby fair use — https://vercel.com/docs/limits/fair-use-guidelines
- Netlify credit pricing (secondary summary) — https://netli.fyi/blog/netlify-free-plan-limits-2026
- Google consent requirements (EEA/UK/CH) — https://support.google.com/adsense/answer/13554116
- requestVideoFrameCallback limits — https://web.dev/articles/requestvideoframecallback-rvfc
- Hummel disc-flight research — https://research.engineering.ucdavis.edu/biosport/?p=87
- Ultiworld guide to instructional channels — https://discgolf.ultiworld.com/2022/01/04/tuesday-tips-a-guide-to-instructional-disc-golf-content-on-youtube/
- BlitzDG profile — https://blog.infinitediscs.com/clint-easterly-blitzdg-bringing-you-the-disc-golf-distance/
