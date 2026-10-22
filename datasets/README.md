# Labelled-throw datasets

This folder is the **training set**: throws where a person marked the true frame of the key moments
(plant, hips fire, full reach-back, power pocket, release, follow-through). They are used to:

1. **ship with the website** — every `.json` file directly in this folder is built into the site, so
   every visitor's Labels & Accuracy page is measured against it (and, later, a better detector can
   learn from it);
2. **measure how accurate the automatic moments are** — `npm run benchmark` reads every `.json` file
   here and prints the error of each detector against the frames a person confirmed; and
3. later, **train a small matcher or model** that maps skeleton motion over time to moment frames. It
   will plug into `src/core/learning` (the `EventGuesser` interface) and must beat the current
   detectors on this set before it is switched on.

## How to add throws (the quick way)

1. Open the app's **Training** page and choose (or drop) a batch of throw videos.
2. For each clip: check the clip details (they're remembered from the previous clip), then mark the six
   moments — the app's guesses are already placed; step with ← / → and press **Enter** on the right
   frame, or **X** if you can't see a moment. **Shift + Enter** saves it and opens the next clip.
3. When you're done, press **Save straight into “datasets”** (Chrome or Edge on a computer: pick this
   folder once) or **Download training file** and put the file here.
4. Publish the site as usual. The new throws now ship with the website.

Clips labelled in Training mode are **not** saved as analyses and don't appear in the app's history.

## Without a labelling session: moments you fixed in Video Analysis

On **Labels & accuracy**, tick **Count moments I fixed in Video Analysis as labels** (off by default;
the choice is remembered). Every moment you moved or marked by hand in a normal analysis then counts as
a label in the report, and **Export** includes those analyses too. Put that file here and run
`npm run benchmark` to see how far the detectors were off on your own throws. Only the hand-fixed
moments count, so if you mostly fix the wrong ones, the numbers look worse than the app really is.
Saving into this folder *adds to* `labelled-throws.json`; it never removes throws already in it.

## The `private/` folder — pro clips without permission

The GitHub repository is **public**. Throws from a pro's video whose creator hasn't given permission
yet (source “Pro clip — no permission yet”) are therefore saved only into `datasets/private/`, which
is listed in `.gitignore`: it never gets committed, never ships with the website and is only used
by `npm run benchmark -- --private` on this computer. When permission arrives, change the throw's
source on the Training page (Fix labels) and save again — it then goes into the public file.

## Skeleton data only

A dataset file contains **no video, no pictures and no thumbnails**. Per throw it has:

- the **pose landmarks per frame** — the 33 body points from MediaPipe Pose Landmarker, as stored by
  the app (`x`, `y` = position as a fraction of the image width/height, `y` down; `z` = the model's
  relative depth guess, *not* a measurement; `visibility`, `presence` = 0–1), or `null` for a frame
  where no person was found;
- the **frame rates**: `playbackFps` (how fast the file plays; pose frames were sampled at this
  rate) and `captureFps` ("filmed at"; real-world time of one frame = 1 / `captureFps`);
- the **video size and length** (`width`, `height`, `durationMs`) and a **fingerprint** (file size +
  duration + a hash of the first MB) so the app can recognise the same video file again — not the
  video itself;
- the **throw setup**: `style` (backhand / forehand), `handedness`, camera `view`, `targetDirection`;
- the labeller's notes: `title`, `thrower` (e.g. "Me", "Friend A", "Pro: <name>") and `source`
  (where the clip came from and what permission there is), plus optional `sourceKind` (`own`,
  `friend`, `pro-permission`, `pro-no-permission`);
- the **confirmed labels**: for each key moment the person explicitly confirmed, the frame number and
  when it was confirmed. Moments that were not confirmed are simply absent — app guesses are never
  stored as labels. Optional `notVisible` lists moments the labeller looked for and marked “can't see
  it” (e.g. the hips hidden) — that's “no reliable answer”, not “not checked”;
- a trimmed throw keeps the clip's **own frame numbers** (a section can start at e.g. frame 812).

Titles, thrower names and source notes are written by people — check them before sharing a file.
Only add clips of other people (including pro reference clips) when you have their permission, and
write that permission in the `source` note.

## Format (version 1)

```jsonc
{
  "format": "disc-golf-companion-dataset",
  "formatVersion": 1,
  "exportedAt": "2026-10-12T12:00:00.000Z",
  "contents": "Skeleton (pose landmark) data and confirmed key-moment labels only. No video, no images, no thumbnails.",
  "landmarkModel": "mediapipe-pose-landmarker (33 points)",
  "throws": [
    {
      "id": "…",                       // stable id; importing skips ids already present (no duplicates)
      "title": "…", "thrower": "Me", "source": "Own clip",
      "createdAt": "…", "updatedAt": "…",
      "style": "backhand", "handedness": "right", "view": "side", "targetDirection": "image-right",
      "playbackFps": 30, "captureFps": 240,
      "video": { "width": 1920, "height": 1080, "durationMs": 12000, "fingerprint": "…" },
      "poseModel": "full",
      "frames": [ { "frameIndex": 0, "timeMs": 16.7, "landmarks": [ { "x": 0.5, "y": 0.4, "z": -0.1, "visibility": 0.98, "presence": 0.99 }, … 33 points ] }, … ],
      "labels": {
        "plant-foot-contact":    { "frame": 812, "confirmedAt": "…" },
        "pelvis-rotation-start": { "frame": 815, "confirmedAt": "…" },   // "hips fire"
        "max-reach-back":        { "frame": 817, "confirmedAt": "…" },
        "power-pocket":          { "frame": 840, "confirmedAt": "…" },
        "release":               { "frame": 851, "confirmedAt": "…" },
        "follow-through":        { "frame": 880, "confirmedAt": "…" }
      },
      "sourceKind": "own",                       // optional
      "notVisible": []                           // optional
    }
  ]
}
```

Notes:

- `frames[].timeMs` is **file (playback) time**. Real-world time = `timeMs × playbackFps ÷ captureFps`.
- Label `frame` numbers use the same numbering as `frames[].frameIndex`.
- The file is validated with Zod (`src/data/dataset/schema.ts`) on import and by the benchmark. A
  file with any invalid throw is rejected with the throw number and the problem; unknown fields are
  dropped. A newer `formatVersion` is accepted with a warning.
- Only bump `formatVersion` if the shape changes in a way older readers can't ignore. (`sourceKind`
  and `notVisible` were added as optional fields without a bump: older readers simply drop them.)

## Running the benchmark

```
npm run benchmark                     # every datasets/*.json, detectors from the skeleton only
npm run benchmark -- --anchored       # detectors are given the confirmed plant first
npm run benchmark -- --throws         # also list each throw's errors, worst first
npm run benchmark -- --dir some/folder
npm run benchmark -- --private        # also include datasets/private (this computer only)
```

Error = detected frame − confirmed frame (**+ = the app is late**). The table shows, per moment and
camera view: labelled throws, how many the detector found, median and worst error in frames and in
real-world ms, the median signed error ("bias"), and the share within ±1 and ±2 frames (a missed
detection counts as outside). Release and follow-through have no detector yet, so they always show as
missed — they're labelled for future training.

The same numbers are shown in the app on the **Labels & Accuracy** page.
