# How to film your throw

A good clip matters more than anything else. The app can only measure what the camera clearly sees, and a few small changes to how you film make a big difference.

**Short version:** phone on a tripod, **side-on, about 6 metres away, at hip height**, landscape, whole body in frame, **slow-motion** if your phone has it, good daylight, one throw per clip.

---

## 1. Choose a view

The app treats each view separately and never mixes measurements from different views. Film one throw from **one** view; if you want both, film separate throws (or use two phones).

### Side view (start here)
The camera looks at you from the side, at a right angle to the line you throw along.

```
                 target  ←───────────── you throw this way ─────────────
                                         [you] (run-up and throw)

                                         [phone]  camera, 5–8 m away, at hip height
```

Best for: stride length, when your plant foot lands, reach-back, torso lean, elbow extension, timing.

### Rear view
The camera is behind you, looking down the line toward the target.

```
                 target
                    ↑
                    [you]  (throwing away from the camera)
                    ↑
                    [phone]  camera, 4–6 m behind, at hip height
```

Best for: hip and shoulder rotation (as estimates), whether the plant foot lines up with the target line.

### Front-oblique (optional)
In front of you and off to one side, at a safe angle **well away from the flight path**. Useful for forehands and for seeing the throwing arm. See [Safety](#7-safety) first.

---

## 2. Distance, height and framing

- **Distance:** side view about **5–8 m** (16–26 ft); rear view about **4–6 m**. Closer makes you bigger in the picture, but you must stay fully in frame for the whole throw.
- **Height:** camera lens at about **hip height** (roughly 1 m / 3 ft). Much higher or lower distorts angles.
- **Keep the phone completely still.** Use a tripod, a bag, a fence post — anything. Don't follow the throw or zoom during it.
- **Landscape (sideways) orientation.**
- **Whole body in frame all the time**: head to feet, from the start of your run-up until the follow-through finishes. Leave a little space around you. If your feet or throwing hand leave the picture, those parts can't be measured.
- **Don't zoom in.** Phone digital zoom reduces quality. Walk closer instead (but keep the whole body in frame).
- **One person in the picture.** Other people walking through can confuse the tracker.
- **One throw per clip**, trimmed to a few seconds if possible (start of run-up to end of follow-through). Short clips are faster to analyse.

---

## 3. Frame rate (fps) — the most important setting

A video is a series of still pictures; fps is how many per second. A throw happens very fast, so more pictures per second means more precise timing.

| Frame rate | What you get |
|---|---|
| **240 fps** (slow-mo) | Excellent timing detail. |
| **120 fps** (slow-mo) | Good. **Recommended.** Full timing analysis. |
| 60 fps | OK. Timing is shown with a "moderate precision" warning. |
| 30 fps (normal video) | Positions and posture still work, but timing between events is "low precision" (each event is uncertain by about ±33 ms). |

### Slow motion: two different frame rates

A slow-motion clip has **two** frame rates, and the app asks for both:

1. **The file's frame rate** — how fast the video plays back. The app guesses it and you confirm it (usually just press Confirm). Frame numbers use it.
2. **Filmed at** — how many pictures per second the **camera** really took. **If you filmed in slow-mo, pick the slow-mo rate your phone used** (for example 240). For a normal video, leave it on "Same as the file".

Why: phones often record slow-mo at 120 or 240 fps but save it to **play back at 30 fps**, so it looks slow. Every picture is still a real moment, but the file's clock runs 4× (120 → 30) or 8× (240 → 30) slower than real life. If the app only knew the file's 30 fps, every time it shows — when your plant lands, how long your reach-back lasts, the gap between events, and the ± uncertainty — would be 4–8× too long, and the precision rating would be wrong too. With "Filmed at" set, everything is shown in **real-world time** and rated by the real frame rate (240 fps = high precision).

| You filmed | File plays at | Confirm file rate | Filmed at |
|---|---|---|---|
| Normal video, 30 fps | 30 | 30 | Same as the file |
| Normal video, 60 fps | 60 | 60 | Same as the file |
| Slow-mo 120 fps, saved as slow-motion video | 30 | 30 | **120** |
| Slow-mo 240 fps, saved as slow-motion video | 30 | 30 | **240** |
| Slow-mo 240 fps, original file that plays at 240 (rare) | 240 | 240 | Same as the file |

Not sure which you have? Look at the app's guess for the file rate: if it says about 30 fps but the clip plays in slow motion, set "Filmed at" to your phone's slow-mo setting. You can change "Filmed at" later on a saved analysis (open it → **Details**); the skeleton doesn't need to be re-analysed.

**Watch out for speed ramps.** Some phones (e.g. iPhone Photos) play the start and end of a slow-mo clip at normal speed and only the middle in slow motion. The app assumes one speed for the whole clip, so trim the clip to the slow-motion part (the throw itself), or send the original file.

**Slow-mo needs light.** At 120–240 fps each picture gets less light, so indoor or evening slow-mo can look dark and grainy. Prefer daylight.

---

## 4. Phone settings

### iPhone
- **Format: Settings → Camera → Formats → Most Compatible.** This records **H.264** instead of HEVC. HEVC videos often won't play in Chrome or Edge on Windows. (You can switch back afterwards.)
- **Slow-motion:** in the Camera app, swipe to **SLO-MO**. To choose 120 or 240 fps: **Settings → Camera → Record Slo-mo**. Some models offer **1080p at 240 fps**; that's a great choice.
- **Normal video at 60 fps:** **Settings → Camera → Record Video → 1080p at 60 fps** (4K is unnecessary and makes huge files).
- **Getting the original file onto a computer:** slow-mo clips edited in Photos may export at normal speed. Prefer sending the **original** file (AirDrop with "All Photos Data" in Options, iCloud Photos download of the original, or a USB cable). If you copy by cable to Windows, **Settings → Photos → Transfer to Mac or PC → Automatic** converts to a compatible format.
- Turn on **grid lines** (Settings → Camera → Grid) to help keep the phone level.
- Lock focus and exposure by **pressing and holding** on yourself on the screen before you start (shows "AE/AF LOCK").

### Android
Menus differ between brands (Samsung, Google Pixel, others), so look for these equivalents:
- **Slow motion** mode (often under **More** in the camera app). Choose 120 or 240 fps if offered. Samsung's "Super Slow-mo" (960 fps) records only a fraction of a second and may be interpolated — use normal **Slow motion** instead.
- **Video frame rate:** in video settings, choose **60 fps** if slow-mo isn't available.
- **Codec / "High efficiency video" / HEVC:** turn it **off** (Samsung: Camera settings → Advanced video options → High efficiency videos). H.264 plays everywhere.
- **Resolution:** 1080p is plenty.
- Turn off any "auto-stabilisation" or "super steady" modes if the clip looks cropped or wobbly; they can warp motion. With a tripod you don't need them.

---

## 5. Lighting

- **Daylight, with the sun behind or beside the camera** — not behind you (that makes you a dark silhouette).
- Avoid strong patchy shade (under trees) — light-and-dark stripes confuse the tracker.
- Indoors: as much even light as possible, especially for slow-mo.

## 6. Clothing and background

- **Contrast with the background.** Dark clothes against light grass or sky, or bright clothes against dark trees. Avoid wearing green on a green field.
- **Fitted clothing** beats baggy hoodies or long jackets — the tracker needs to see where your elbows, hips and knees are.
- **Visible feet and shoes.** Long grass hiding your feet makes plant-foot detection unreliable. Short grass, a tee pad or a mat is best.
- A plain background (a wall, a hedge, open field) works better than a busy one with people or cars moving.

---

## 7. Safety

- **Never place the camera — or a person filming — in or near the flight path.** A disc that turns over, hyzers early or slips can go far off line. Put the camera well behind the thrower or out to the side, and a safe distance from where any disc could go.
- For front-oblique views, stay far off to the side and behind a barrier if possible. Consider throwing into a net instead.
- Check the field is clear of people, dogs and traffic before every throw.
- Warm up first, and **stop if you feel pain.** The app's suggestions are not medical advice.

---

## 8. Quick checklist

- [ ] Correct view (side or rear) and distance (5–8 m side, 4–6 m rear)
- [ ] Phone still, at hip height, landscape
- [ ] Whole body in frame for the whole throw
- [ ] Slow-mo (120/240 fps) or at least 60 fps — and in the app, set **Filmed at** to the slow-mo rate
- [ ] iPhone: "Most Compatible" format · Android: high-efficiency/HEVC off
- [ ] Good light, contrasting clothes, feet visible
- [ ] Camera and people out of the flight path

## 9. Your privacy

When you open a video in the app, it's analysed **on your device** and never uploaded. The app saves the analysis results and a small preview picture in your browser — **not the video itself** — so keep your original clips if you want to re-watch them later.
