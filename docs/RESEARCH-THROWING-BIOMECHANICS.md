# Throwing biomechanics: what the research says about our targets

Written October 2026 as a research note. **Applied 2026-10-25** (owner: "use your recommendations"):
proposals 1–6 and 8 in section 5 are now in `idealRanges.ts`, with `plant-to-hips-fire` moved in
full (fault edge −80 ms). Not done yet: proposal 9 (a new power-pocket elbow measurement) and the
smaller wording items. **Added 2026-11-05:** section 10, angles at every key position (issue #61),
proposed and not yet approved. This note checks the provisional
numbers in `src/core/measurements/idealRanges.ts` (plain version: `docs/MEASUREMENTS.md` §6)
against published work on disc golf, baseball pitching and batting, the tennis backhand and boxing.

**How to read it**

- Every number has a source tag like **[B3]**. The full list is in section 9.
- "Transfer" says how well a finding carries over to disc golf:
  - **direct**: measured on disc golfers.
  - **analogous**: a similar rotational throw or swing. The direction of the effect probably
    carries over; the exact number may not.
  - **weak**: a different movement. Treat it as a hint only.
- Where I could only read an abstract or a summary, I say so. I did not invent any study, number
  or quote. Where I looked and found nothing, I say that too.

---

## 1. The short version

1. **There are almost no disc golf kinematics studies.** Five or six small studies exist (10–41
   players, mostly men, mixed skill). None reports segment timing in milliseconds, hip–shoulder
   separation (X-factor) or joint angles at plant. Our timing targets cannot be "checked against disc
   golf data". The best we can do is borrow from pitching, batting and tennis.
2. **The owner's order of events matches the research everywhere we looked.** Pitching [B1, B3],
   batting [C3], the one-handed tennis backhand [C1] and the boxing cross [D1] all show the same
   ground-up order: lead foot down, then pelvis, then trunk, then arm, then hand. The order is not
   perfect, though: only some pitches show the textbook order [B7].
3. **The gaps are short.** In pitchers, peak pelvis speed comes about **24 ms** before peak trunk
   speed [B3]. Another study puts it about **24% of the plant-to-release time** after [B2]. Our
   target of "shoulders 10–120 ms after hips" is too loose at the top end.
4. **The front leg should firm up and straighten, not just "not fold".** Faster pitchers straighten
   the lead knee by about **17–20°** between foot contact and release. Slower pitchers straighten it
   by only about **5–7°** [B5, B6]. In the one disc golf force-plate study, a stronger lead-leg brake
   went with a faster disc [A1].
5. **"Upper arm about 90° from the torso" is well supported.** In pitchers, shoulder abduction (the
   upper arm's angle away from the side of the body) is about **90°** at foot contact and at release.
   Measured averages are 93° ± 11° and 94° ± 8° [B4, B8]. This is the same idea as the owner's
   power-pocket rule.
6. **Pitchers land with a more bent front knee than our target allows.** They land at about
   **43–49°** of knee bend, which is 131–137° on our "180° = straight" scale [B4, B6, B8]. Our target
   starts at 145°.
7. **The backhand and forehand need different plant-foot targets.** The forehand is close to
   pitching, where the lead foot points roughly at the target, slightly closed (17° ± 9° [B4]). The
   backhand is closer to a closed-stance one-handed tennis backhand. In that stroke the front leg
   drives the trunk turn [C2] and the shoulders stay slightly behind the hips at contact [C1].

---

## 2. What disc golf research exists

| # | Study | Who | What it found | Limits |
|---|---|---|---|---|
| A1 | Tervonen 2025, bachelor thesis, Univ. of Jyväskylä | 10 men, hobby to international level; best of ≥5 max backhands | Launch speed **30.7 ± 2.7 m/s**. Peak lead-leg braking force correlated with launch speed (r = −0.748; the sign follows the paper's force direction, and the plain reading is "harder brake, faster disc"). Peak horizontal resultant force: r = 0.732. Peak lead-knee **extension velocity**: r = 0.781, but only when the follow-through was included. The timing of the peaks "varied significantly". | Bachelor level, n = 10, a goniometer rather than motion capture |
| A2 | Greenway 2007, MSc thesis, Oklahoma State | 15 advanced men, video | Names 8 backhand phases in this order: **Approach, Preload, Transition, Load, Cross Over, Pull, Plant, Release** | Abstract only. I could not read how each phase is defined (note that "Plant" is listed after "Pull"). No numbers seen. |
| A3 | Lindsey et al. 2024, *AIP Advances* | 24 players grouped by PDGA rating, 600 throws with a sensor disc | Advanced players (rated ≥ 900): about **25% faster launch** and **50% more spin** than novices. A thumb about **3 cm** from the rim worked best. | Grip and disc data only, not body motion. Numbers come from press summaries of the paper. |
| A4 | Giles 2024, doctoral dissertation, Liberty Univ. | 41 tournament players | Elbow torque (Motus sensor) on forehands and backhands. **No significant correlations.** Some torques were above limits reported in other sports. | Abstract only, no numbers given |
| A5 | Nelson et al. 2015, *Orthop J Sports Med* | 883 survey answers | 81.8% reported an injury. Elbow 46.0%, shoulder 43.1%. **Players who mainly throw forehand reported more elbow injuries** (p = .014). | Self-report survey |
| A6 | Simone, Webster, Dickerson, McPhee 2026, ISEA conference (Waterloo); also Attias, ISEA 2024 | not stated | Backhand biomechanics (titles only) | **I could not read any results.** Worth checking later (DOI 10.7273/000008157). |
| A7 | Sasakawa & Sakurai 2008, *Sports Biomechanics* (Ultimate) | 10 skilled, 7 unskilled | Sidearm (forehand) throw for distance: skilled 51.4 m vs unskilled 29.5 m; spin 12.9 vs 9.4 rev/s; **launch speed about the same** (21.7 vs 20.7 m/s). Skilled throwers **pronate** the forearm just before release; unskilled throwers supinate. | Ultimate disc, not a golf disc |
| A8 | Sasakawa, Umegaki & Sakurai 2018, *J Sports Sci* (Ultimate) | 10 skilled, 11 unskilled | Forehand: distance correlated with spin (r = 0.72 skilled, 0.79 unskilled) | Abstract only |
| A9 | Sasakawa & Sakurai 2013, ISBS conference (Ultimate) | 7 skilled | Sidearm throw: the **elbow's peak speed came before the shoulder's**, linked to early shoulder adduction | Abstract only, no ms values |

**Not found:** any disc golf study of hip–shoulder separation (X-factor), pelvis or trunk rotation
timing, the angle of the plant foot, or joint angles in the power pocket. Seppo Paju, Anthem
Disc Golf, "Sidearm Disc Golf" and "Slow Mo Disc Golf" did not turn up in my searches with
technique content I could read, so nothing is attributed to them here.

---

## 3. What the borrowed sports measured

### 3.1 Baseball pitching (transfer: analogous for the forehand, weaker for the backhand)

| Finding | Number | Source |
|---|---|---|
| Order of peak speeds | lead-knee extension → pelvis → upper trunk → elbow extension → shoulder internal rotation | [B1] |
| Peak pelvis → peak trunk gap | **24.3 ± 24.3 ms** (32 high-school pitchers) | [B3] |
| Peak pelvis / peak trunk timing | **12 ± 11%** and **36 ± 11%** of the time from foot contact to release (29 pitchers) | [B2] |
| Foot contact → ball release | about **0.15–0.25 s** | [B9], a coaching site, not peer-reviewed |
| Hip–shoulder separation at foot contact | **50 ± 12°** [B2]; **48.4 ± 10.9°** [B3]; **31 ± 7°** [B10]; 25–39° depending on stride [B11] | as listed |
| Pelvis and trunk begin turning | **before** foot contact; peak speeds come **after** it | [B10] |
| Pelvis already open at foot contact | open group 53° ± 7° vs closed group 72° ± 7°. The open group threw a little faster (39.1 vs 38.4 m/s) and straightened the knee more (20° vs 7°). | [B6] |
| Lead knee bend | at foot contact 43° ± 10°, at release 35° ± 13° [B8]; about 45° at contact and about 30° at release [B4] | as listed |
| Lead-knee straightening, foot contact → release | fast pitchers **17 ± 13°**, slow pitchers **5 ± 14°**. It predicted ball speed (R² = 0.35; 322 pros). | [B5] |
| Shoulder abduction (upper arm vs trunk) | about 90° at foot contact and at release [B4]; 93° ± 11° at foot contact and 94° ± 8° at release; range across studies 70–95° [B8] | as listed |
| Elbow bend | about 90° at foot contact; about 25° at release (about 155° on our scale) | [B4, B8] |
| Lowest elbow load | 100° abduction with 10° sideways trunk tilt (Matsuo 2006, as cited) | [B4] |
| Stride | about 85% of height [B4]; 66–100% across studies [B8]; 0.52–0.76 body heights [B11] | as listed |
| Lead-foot angle | toes slightly closed [B4]; 17° ± 9° [B8] | as listed |
| Trunk start before foot contact ("early trunk") | lower peak pelvis speed and **higher arm loads**, with the same ball speed (pro pitchers) | [B12], abstract seen in search only |
| Textbook order is not universal | **none** of 71 curveballs showed the perfect pelvis → trunk → arm → forearm → hand order | [B7] |

### 3.2 Batting (transfer: analogous for the backhand's lower body)

| Finding | Number | Source |
|---|---|---|
| Lead-foot force and bat speed (20 college players, tee) | peak vertical force 159 ± 29% of body weight (r = 0.62); resultant 170 ± 30% of body weight (r = 0.66) | [C3] |
| Lead-foot force in hitting | 123% of body weight | [C4], abstract |
| Hip–shoulder separation in hitting | 25 ± 11° at foot contact, peak 41 ± 9° | search snippet of [C3]; full text not read |

I found no batting study with a full millisecond timeline from foot contact through pelvis, torso
and hands.

### 3.3 Tennis backhand (transfer: analogous for the disc golf backhand)

| Finding | Number | Source |
|---|---|---|
| One-handed backhand: when each segment peaks (share of the forward swing) | hip **8%** → shoulder **50%** → elbow **70%** → wrist **82%** | [C1], 10 coaches |
| Hip–shoulder line at contact | one-handed: shoulders still **9.3° ± 7.3° behind** the hips; two-handed: shoulders **6.5° past** the hips | [C1] |
| Trunk's share of racket speed | one-handed 0.94 m/s vs two-handed 2.09 m/s: the one-handed stroke relies more on the arm | [C1] |
| Which leg drives the trunk turn | one-handed: a big hip moment in the **front leg**; two-handed: the back leg | [C2], 14 college players |

### 3.4 Boxing (transfer: weak)

| Finding | Number | Source |
|---|---|---|
| Cross (rear straight punch): shoulder peaks before elbow | shoulder about **8.5%** of the punch earlier; **hooks did not** show a shoulder-before-elbow order | [D1], abstract and search snippet |
| Jab delivery time | about 405 ms (the fastest punch measured) | [D1] |
| Elite vs junior hook | elite: more pelvis (3.0% vs −0.6%) and less shoulder (50% vs 71%) contribution | [D2], 15 elite and 8 junior boxers |
| Front knee at impact | about **143°** for both cross and hook | [D2] |

I found no boxing study that timed foot contact → pelvis → trunk in milliseconds.

### 3.5 Disc golf coaching (verified pages only)

- **Innova, R. O'Neill 2026, backhand [E1].** Aim for the **peak of the reach-back to coincide with
  the plant**. Throwing while the front foot is still landing costs power. Stagger the feet, because
  a straight back-foot / plant-foot / target line means "your hips can't fully rotate". The power
  pocket is shoulder-to-bicep and bicep-to-forearm both about **90°**.
- **UDisc's summary of Overthrow Disc Golf (Josh White, Mikey O'Brien) [E2].** Turning the lead toe
  toward the target stops the hips from fully rotating. Keep the hips closed until the lead foot
  starts planting. Brace on the lead foot. Keep the elbow "well away from the chest" in the power
  pocket, with the disc in front of the chest. *(These come from UDisc's page about the videos, not
  from the videos themselves.)*
- **Innova, R. O'Neill 2026, forehand [E3].** "Push off your back leg, rotate your hips", "lead
  with your elbow", and the palm faces the sky after release.

---

## 4. Current values vs research, phase by phase

The "Ours" column is the TARGET band (watch band in brackets).

### Plant

| Range | Ours | Research suggests | Source | Transfer |
|---|---|---|---|---|
| `stride-length` | ≥ 0.4 BH (0.3) | Pitchers stride 0.52–0.76 BH, but they throw off a mound with a long stride. No disc golf data. | [B11, B8] | weak; **keep** |
| `plant-foot-angle` (BH) | 80–115° (70–130) | Closed-stance one-handed backhand with a front-leg drive [C2]. Coaching: an open toe blocks the hips [E1, E2]. Fits the owner's model. | [C2, E1, E2] | analogous + coaching; **keep** |
| plant-foot-angle (FH) | *none* | Pitchers' lead toes point near the target, slightly closed (17° ± 9°) | [B4, B8] | analogous; **new** |
| `plant-knee-at-plant` | 145–175° (130–180) | Pitchers land at 131–137° (43–49° of bend); boxers are about 143° at impact | [B4, B6, B8, D2] | analogous; **widen down** |
| `plant-knee-give` | ≥ −10° (−15) | Faster pitchers **straighten** 17–20° by release; slower pitchers about 5–7°. A disc golf study links knee extension speed to launch speed. | [B5, B6, A1] | analogous + direct (weak); **reward straightening** |
| `plant-to-brace` | ≤ 100 ms (150) | Pelvis peak at about 12% of foot contact → release (about 18–30 ms if that takes 150–250 ms) implies a base that firms up within tens of ms | [B2, B9] (calculated) | analogous; **keep**, perhaps tighten later |
| `torso-lean-at-plant` | −20 to +5° | Pitchers keep the trunk "horizontal or slightly uphill" at contact (no number given) | [B4] | weak; **keep** |

### Hips fire

| Range | Ours | Research suggests | Source | Transfer |
|---|---|---|---|---|
| `plant-to-hips-fire` | −20 to +60 ms (−40 to +100) | In pitchers the pelvis is **already turning before foot contact** and peaks very soon after (12% of foot contact → release). Coaching: hips closed "until the lead foot starts planting". | [B10, B2, E2] | analogous; **shift earlier** |
| `reach-back-to-hips-fire` | −50 to +30 ms | Coaching: reach-back peak ≈ plant [E1], and hips turn at plant, so the two land together. No study measured it. | [E1] | coaching only; **keep** |
| `hips-fire-to-pocket` | ≥ 50 ms (20) | One-handed backhand: hip peaks at 8%, shoulder at 50% of the forward swing [C1]. Pitchers reach arm cocking (elbow 90°, shoulder 90°) at foot contact [B4]. | [C1, B4] | analogous; **keep** |
| `hips-before-shoulders` | 10–120 ms (0–200) | Peak pelvis → peak trunk is about **24 ms** (SD 24) [B3], or about 24% of foot contact → release ≈ 36–60 ms [B2, B9] | [B3, B2] | analogous; **narrow the top** |
| `torso-before-arm` | ≥ 10 ms | Order is right [B1, C1]. The 1BH tennis gap from shoulder to elbow peak is about 20% of the forward swing. No ms value was found. | [B1, C1] | analogous; **keep** |

### Full reach-back

| Range | Ours | Research suggests | Source | Transfer |
|---|---|---|---|---|
| `plant-to-reach-back` | 0–60 ms (−40 to 120) | "Reach-back peak coincides with the plant". In pitching the arm is already in the cocked position at foot contact. | [E1, B4] | coaching + analogous; **allow slightly before** |
| `reach-back-distance` | ≥ 0.25 BH | Nothing found | none | **keep** (provisional) |
| `reach-back-hold` | ≤ 80 ms | Nothing measured; the "split second" idea fits the short gaps above | none | **keep** |

### Power pocket

| Range | Ours | Research suggests | Source | Transfer |
|---|---|---|---|---|
| `arm-torso-angle` | ≥ 80° (70) | Pitching shoulder abduction is about 90° (93° ± 11°, 94° ± 8°). The range across studies is 70–95°. The lowest elbow load came at about 100°. | [B4, B8] | **analogous, strong**; keep, **add a soft upper limit** |
| `arm-torso-pull-min` | ≥ 70° (60) | The lower end of the pitching range is 66–78° | [B8] | analogous; **keep** |
| `shoulder-arm-angle` | ≥ 90° (80) | Pitchers' horizontal abduction (elbow behind the chest line) is about 20° at foot contact [B4]. The cocked arm can briefly sit *behind* the chest line early, then comes forward. Coaching: elbow "well away from the chest", disc in front of the chest [E2]. | [B4, E2] | analogous; **keep for the late pull only** (already the case) |
| elbow bend in the pocket | *none* | About 90° at foot contact in pitching; "bicep-to-forearm about 90°" in disc golf coaching | [B4, B8, E1] | analogous + coaching; **new (reference)** |

### Release and after

| Range | Ours | Research suggests | Source | Transfer |
|---|---|---|---|---|
| `elbow-at-release` (BH) | ≥ 155° (140) | Pitchers release at about 25° of bend = **155°** (24° ± 5°) | [B4, B8] | analogous; **keep**, now sourced |
| `elbow-at-release-forehand` | ≥ 125° (110) | No forehand elbow angle found. Ultimate forehand: forearm pronation and spin matter more than speed [A7, A8]. | [A7, A8] | **keep** (provisional) |
| `torso-lean-at-release` | ≤ 25° (35) | Pitchers about 35° forward, but that is an overhand throw | [B4] | weak; **keep** |
| `head-drift`, `head-sway`, `follow-through-sway` | as is | Nothing found | none | keep |
| `interval-plant-to-release` | no target | Pitching takes about 0.15–0.25 s [B9] | [B9] | **reference only**, no target |

---

## 5. Proposed changes to `idealRanges.ts`

Ranked by how much the evidence supports them. Every change keeps the "no number from a disc
golf study" honesty note, but `source.note` should now cite this file. The source tag
`"biomechanics"` fits better than `"provisional"` where a number is now backed by a named study.

**Rule-regression warning.** Several rules are pinned to today's fault edges by a regression test
(MEASUREMENTS.md §6, "Which rule uses which edge"). Changes 1, 3 and 4 below move only the target
band and keep the fault edge where it is, so no rule changes behaviour.

1. **`hips-before-shoulders`: target 10–120 → 15–80 ms; watch 0–200 → 0–150 ms.**
   *Why:* peak pelvis → peak trunk is about 24 ± 24 ms in pitchers [B3]. Converting [B2]'s 24% of
   foot contact → release over 150–250 ms gives 36–60 ms. 80 ms leaves room for start-to-start
   timing (what we measure) being longer than peak-to-peak. Anything above about 150 ms looks like a
   "stalled" trunk. The fault edge stays at < 0 (shoulders first). *Transfer: analogous.*
   *Frame rate:* below 120 fps (8.3 ms per frame) this band is only one or two frames wide, so at
   30–60 fps judge only the sign (hips first or not).

2. **`plant-knee-give`: target ≥ −10° → ≥ 0° (holds or straightens); watch and fault unchanged
   (≥ −15°).** *Why:* the strongest single lower-body finding: faster pitchers straighten 17 ± 13°
   vs 5 ± 14° [B5], open-pelvis pitchers 20° vs 7° [B6], and in disc golf, knee extension speed went
   with launch speed [A1]. Later, consider a separate "lead-knee straightening" reference value
   (release − plant ≥ +10° = good brace). *Transfer: analogous, plus a weak direct link.*

3. **`plant-knee-at-plant`: target 145–175° → 130–175°; watch 130–180° → 120–180°.** *Why:*
   pitchers land at about 43–49° of bend (131–137°) [B4, B6, B8], and boxers sit about 143° [D2].
   Our current target calls a normal athletic landing "watch". No rule uses this range yet.
   *Transfer: analogous.* A 2D side view under-reads bend if the knee points toward the camera.

4. **`plant-to-hips-fire`: target −20 to +60 → −40 to +40 ms; watch −40 to +100 → −80 to +80 ms.**
   *Why:* in pitchers the pelvis is already turning before foot contact, with the peak at about 12%
   of foot contact → release [B10, B2]. The hips should be in motion by the time the foot is down,
   not 60 ms later. Coaching supports "closed until the lead foot *starts* planting" [E2]. The
   owner's model ("at or just after plant") still sits inside the new target. **Owner decision
   needed:** this moves the "spinning out" fault from < −40 to < −80 ms, and the `hips-fire-early`
   rule threshold with it. If the owner prefers, keep the watch min at −40 and change only the
   target. *Transfer: analogous.*

5. **`plant-to-reach-back`: target 0–60 → −30 to +60 ms (watch unchanged).**
   *Why:* coaching says reach-back peak and plant should coincide [E1]. The pitching arm is fully
   cocked at foot contact [B4]. A reach-back that peaks a frame or so before the foot lands is normal,
   not a fault. *Transfer: coaching plus analogous.*

6. **`arm-torso-angle`: add a soft upper target edge, target 80–115° (watch ≥ 70°, no upper
   fault).** *Why:* pitching abduction clusters at 90–100°, and the lowest elbow load came at about
   100° [B4, B8]. Very large 2D values (> 115°) more likely mean an elbow lifted above the shoulder,
   or a camera artefact. Make it reference-only at first. *Transfer: analogous.*

7. **`elbow-at-release`: no number change; source → "biomechanics", note "pitchers release at about
   25° bend ≈ 155° [B4, B8]".** The current 155° happens to match the pitching data.

8. **New forehand ranges** (section 6): the forehand plant-foot direction, and the arm-torso angle
   and plant-knee give for the forehand.

9. **New reference value (no rule): elbow bend in the power pocket, about 90° (target 70–110°,
   watch 55–130°).** *Why:* about 90° at foot contact in pitching [B4, B8], and the disc golf
   coaching definition of the pocket [E1]. This needs a new catalog measurement
   (`elbow-angle-2d-v1` at the power-pocket event). *Transfer: analogous plus coaching.*

10. **`interval-plant-to-release`:** keep "no target". Add the pitching 0.15–0.25 s [B9] to the
    explanation text as context only.

No change is proposed to stride length, reach-back depth or hold, head and balance values, or
torso lean. Nothing found contradicts them, and nothing found supports a specific number.

---

## 6. Backhand vs forehand: what should differ

| Topic | Backhand | Forehand | Source |
|---|---|---|---|
| Best analogy | one-handed tennis backhand, batting lower body | sidearm throw / pitching | [C1, C2, A7, B1] |
| Plant-foot direction | perpendicular to slightly closed (owner; keep 80–115°) | toe pointing **toward the target, slightly closed** (pitching 17° ± 9°). Proposed target about 0–35° off the target line toward closed, watch up to about 50°. **Check the angle convention in `plant-foot-angle-v1` before coding this.** | [B4, B8] |
| What drives the trunk turn | a big **front-leg** hip moment | back-leg push, then a front-leg block, as in pitching | [C2, B5] |
| Shoulders vs hips at release | shoulders can stay slightly **behind** the hip line (1BH: 9° behind) | shoulders rotate fully through, as in pitching | [C1, B1] |
| Arm vs torso in the pull | about 90° (owner; ≥ 80° in 2D) | about 90° still applies (pitching abduction 90–100°). Arm slot changes should come from **trunk tilt**, not from dropping the elbow to the ribs (inference from [B4]'s abduction and tilt finding). Add `arm-torso-angle` for forehand with target ≥ 70°, watch ≥ 60°: forehand coaches teach a tucked elbow, so allow lower values. | [B4, B8, E3] |
| Elbow path | elbow leads the chest toward the target | elbow leads the wrist (coaching); the elbow peaks before the shoulder in a sidearm throw | [E3, A9] |
| Release elbow | about 155°+ (straight) | more bent (keep ≥ 125°, provisional) | [B4, B8] |
| What separates good from poor | launch speed | **spin and forearm pronation**, not launch speed (skilled 12.9 vs 9.4 rev/s at the same speed). Pose tracking cannot see forearm rotation, so no target. | [A7, A8] |
| Injury watch | | forehand throwers report more elbow injuries; a **low release-elbow angle with an arm-led throw** is worth a gentle safety note | [A5] |

The forehand should also get the timing ranges it already shares (`plant-to-hips-fire`,
`hips-before-shoulders`), plus `plant-knee-give` with the new "straighten" target. The pitching
evidence is in fact more direct for the forehand than for the backhand.

---

## 7. 2D phone video vs 3D research numbers

The research numbers are 3D peaks of **angular velocity** (how fast each segment turns), sampled at
480–500 Hz [B5, C3]. A phone gives a flat picture at 30–240 fps. How to bridge the gap:

- **Use order and gaps, not peak speeds.** Compare event *order* and *gaps* (hips start → shoulders
  start) rather than peak speeds. The order of starts usually follows the order of peaks, but the
  gaps can differ. This is why the proposed bands above are wider than the research SDs.
- **Use line widths for rotation.** From the rear or front view, the apparent width of the hip line
  and the shoulder line shrinks or grows as each turns (`rotation-width-v1`). The steepest change in
  width approximates the peak turning speed. Read the **peak of the width change rate**, not only
  its start, to get closer to the 3D "peak" definition.
- **Approximate separation.** Hip–shoulder separation at plant (50° in pitchers [B2]) can be
  approximated by the *difference* between hip and shoulder width ratios at the plant frame, from
  directly behind. This works only from directly behind, and only as a same-player comparison.
  Keep `shoulder-width-ratio-at-plant` without a target.
- **Frame rate decides what is usable.** The key gaps are about 24 ms [B3]. At 30 fps (33 ms per
  frame) they are below one frame, so judge order only. At 120 fps (8 ms) the proposed bands are
  usable. At 240 fps they are good.
- **Projection.** Abduction and knee angles read smaller or larger depending on where the limb
  points relative to the camera. The 10° "2D allowance" already in `arm-torso-angle` is reasonable
  given the pitching SDs of 8–11° [B8].

---

## 8. Drill ideas for the Live Coach

These are borrowed from pitching, batting and boxing, and each can be checked by the camera. None
of them comes from a study that tested the drill; they are applications of the findings above.

1. **Stride-and-freeze (pitching "foot strike" check), side, full body.** Step into the plant and
   freeze on landing; the coach checks a knee bend of about 130–175° and the torso upright or
   slightly back.
2. **Lead-leg block (pitching lead-knee extension), side, lower body.** Slow-rep step into the
   plant, then straighten the front knee hard as you turn; the coach checks that the knee angle
   *increases* from plant to finish.
3. **Hip-lead separation step (pitching and batting "hips first"), rear, full body.** Step and plant
   with the shoulders held closed, then let the hips open while the chest stays back for a beat;
   the coach checks that the hip line widens before the shoulder line.
4. **Box / pocket hold (pitching foot-contact arm position, Overthrow box drill), rear, upper body.**
   Hold the elbow about 90° from the torso and bent about 90°; the coach checks the arm-torso angle
   and elbow angle for 2 s.
5. **Towel snap (pitching towel drill; Stokely's forehand towel-snap image, listed in [E3]),
   front-oblique, upper body.** A forehand-motion towel crack with the elbow leading; the coach checks that the
   elbow passes the chest line before the wrist.
6. **One-handed "backhand swing" with a light stick (tennis 1BH), rear, full body.** Slow swings
   where the shoulders stay slightly behind the hips at "contact"; the coach checks that the hip
   line opens first and the shoulders don't spin past it early.
7. **Shadow cross / hook (boxing), rear, full body.** Throw slow rear crosses with a pivot on the
   back foot; the coach checks that the hips start turning before the shoulders, and that the front
   knee stays about 140° rather than collapsing.
8. **Plant-on-the-beat (coaching: reach-back peak = plant [E1]), side, full body.** A sequence rep
   where the coach calls "plant" and checks that the hand is at its furthest back within about 30 ms
   of the foot landing (120 fps or more).
9. **Stick-the-finish (pitching follow-through balance), side, full body.** Throw or shadow-throw
   and hold the finish on the front leg for 2 s; the coach checks head sway, as in the existing
   `follow-through-sway`.

---

## 10. Angles at every key position (2026-11-05, issue #61) — PROPOSED

The owner asked for foot, hip and arm angles at the key moments. Everything below is in
`idealRanges.ts` with `proposed: true`: **shown on the Your angles card, not counted in the score,
not used by any rule**, until the owner approves (delete the flag). Turn convention (the app's
`body-turn-v1`): **0° = side-on** (the hip or shoulder line along the target line), **90° = square**
to the target, **negative = coiled past side-on**. Separation = hip turn − shoulder turn (+ = hips
more open).

**Converting the tennis numbers.** Reid & Elliott (2002), as tabled in [C5], measure the shoulder
and hip lines against the **baseline** (0° = parallel to it, 90° = perpendicular, i.e. side-on).
So 117–121° = 27–31° past side-on (our −27 to −31°), 88–90° = side-on (our 0 to +2°).
**Converting the pitching numbers.** [B6] measures the pelvis from facing home plate (0° = square,
90° = side-on), so 53–72° = our 18–37° open.

### 10.1 What was found

| Question | Disc golf | Analogues (flagged) |
|---|---|---|
| Throwing-arm elbow at reach-back | Coaching only: a long, straight-line reach-back pulled away from the body [E4, E5]; one source warns against a deliberate reach and wants a relaxed, whip-like arm [E2]. No measurement found. | Pitching (forehand analogue): elbow bent about 90° at front-foot contact [B4, B8]. No tennis backswing elbow angle found [C5]. |
| Shoulder and hip turn at reach-back | Coaching: turn the head and shoulders so the arm can pull straight back [E4]; hips closed until the plant [E2]. Owner: hips fire ≈ full reach-back. No measurement. | **Tennis 1BH** end of backswing: shoulders 117–121°, hips 88–90° to the baseline (Reid & Elliott 2002, 18 college players) [C5]; topspin 1BH shoulders 123–129°, backspin ≈ 130° [C5, C6]. 2BH: shoulders 80–87°, hips 58–69°. **Pitching** at front-foot contact: pelvis 53–72° from square (our 18–37° open) [B6]. **Golf** (commercial source): about 90° shoulder vs 50° pelvis turn, tour X-factor ≈ 42° at transition [F1]. |
| Plant-foot angle (rear view) | Coaching: an open (toe-to-target) plant blocks the hips [E1, E2]; owner: perpendicular to slightly closed. | Pitching: lead foot slightly closed of the target, 17° ± 9° [B8] (forehand analogue). Nothing new found since 2026-10-25 — the approved `plant-foot-angle` (80–115°) and `plant-foot-angle-forehand` (0–35°) stay as they are; #61 only shows them on the card. |
| Hip vs shoulder turn at plant | Nothing measured. | Batting 25° ± 11° at foot contact [C3]; pitching 31° ± 7° [B10], 48° ± 11° [B3], 50° ± 12° [B2]; 1BH tennis ≈ 27–31° at the end of the backswing (from [C5]) and still 9° ± 7° at contact [C1]; golf ≈ 40° [F1]. |
| Front leg / balance at finish | A harder front-leg brake and faster knee extension (incl. follow-through) went with a faster disc (n = 10) [A1]; coaching: finish balanced, rotating on the plant foot [E6]. | Pitching lead-knee bend: 47–49° at foot contact, 30–40° at release, 20–32° at maximal internal rotation just after release (= 140–160° on our scale) [B6]; 38–47° at foot contact across studies [B13]; fast pitchers straighten more [B5]. No finish-balance angle found in any sport. |

### 10.2 Proposed ranges

| Range (style) | Position, view | Target | Watch | Sources | Confidence |
|---|---|---|---|---|---|
| `elbow-at-reach-back` (BH) | reach-back, side (rear/front rough) | ≥ 140° | 120–140° | [E4, E5]; [E2] dissents | **low** — coaching only, bar set below straight because of [E2] |
| `elbow-at-reach-back-forehand` | reach-back, side | 70–130° | 50–150° | [B4, B8] (pitching, analogue), [E3] | **low** |
| `shoulder-turn-at-reach-back` (BH) | reach-back, rear | −45 to 0° | −60 to +15° | [C5, C6] (tennis 1BH, analogue), [E4] | **low–moderate** — the 1BH numbers are consistent across three studies, the transfer is untested |
| `shoulder-turn-at-reach-back-forehand` | reach-back, rear | −30 to +15° | −45 to +30° | [B6] − [B2, B3, B10] (pitching, analogue; trunk inferred from pelvis − separation) | **low** |
| `hip-turn-at-reach-back` (BH) | reach-back, rear | −20 to +30° | −35 to +45° | [C5] (tennis, analogue), owner's hips-fire model | **low–moderate** |
| `hip-turn-at-reach-back-forehand` | reach-back, rear | +10 to +45° | −10 to +60° | [B6] (pitching, analogue) | **low** |
| `hip-shoulder-separation-at-plant` (BH) | plant, rear | 15–45° | 5–60° | [C3] batting, [C5] tennis, [F1] golf (all analogues) | **low–moderate** |
| `hip-shoulder-separation-at-plant-forehand` | plant, rear | 25–55° | 10–65° | [B2, B3, B10] (pitching, analogue) | **moderate** for the direction, low for the 2D/depth number |
| `plant-knee-at-finish` | finish, side | ≥ 145° | 130–145° | [B5, B6] (pitching, analogue), [A1] (disc golf, weak) | **low–moderate** |
| `hips-over-plant-foot-at-finish` | finish, side | −10 to +20° | −20 to +30° | [E6] coaching; degrees hand-picked | **low** |
| `plant-foot-angle` / `-forehand` (already approved) | plant, rear | 80–115° / 0–35° | unchanged | [E1, E2] / [B4, B8] | unchanged |

**Caveats.** The research angles are 3D marker data; ours are a flat picture plus MediaPipe's depth
guess (`body-turn-v1`), so the bands are wider than the studies' SDs, and the turn values are capped
at *moderate* quality. Full reach-back isn't estimated from behind, so the rear-view turns are read at
the **most-coiled moment** near plant unless it is marked. The finish is read 0.25 s after release
(or after the arm's fastest moment) unless the follow-through is marked. A deliberate step-through
finish will read as off-balance.

**What would raise confidence:** labelled pro clips through `npm run benchmark` (the turn values at
reach-back and plant, and the finish knee), and any disc golf motion-capture study (A6, still unread).

## 9. Sources

**Disc golf / flying disc**
- [A1] Tervonen J. (2025). *Lead leg ground reaction forces and knee kinematics in the disc golf backhand throw.* Bachelor thesis, Univ. of Jyväskylä. https://jyx.jyu.fi/handle/123456789/102903
- [A2] Greenway T. W. (2007). *Biomechanical Analysis of the Backhand Disc Golf Drive for Distance.* MSc thesis, Oklahoma State Univ. https://shareok.org/handle/11244/9746 (abstract only)
- [A3] Lindsey Z. et al. (2024). The effects of thumb position on backhand disc golf throws of a mid-range disc. *AIP Advances* 14(10):105125. https://pubs.aip.org/aip/adv/article/14/10/105125/3317564 (numbers from press summaries, e.g. https://publishing.aip.org/publications/latest-content/get-a-grip-the-best-thumb-position-for-disc-launch-speed-and-spin-rate/)
- [A4] Giles L. R. (2024). *Physiological and Biomechanical Perspectives on Elbow Function During Forehand and Backhand Disc Golf Throws.* Doctoral dissertation, Liberty Univ. https://digitalcommons.liberty.edu/doctoral/6286
- [A5] Nelson J. T., Jones R. E., Runstrom M., Hardy J. (2015). Disc Golf, a Growing Sport: Description and Epidemiology of Injuries. *Orthop J Sports Med* 3(6). https://pmc.ncbi.nlm.nih.gov/articles/PMC4622370/
- [A6] Simone B., Webster K., Dickerson C., McPhee J. (2026). Biomechanical Analysis of the Backhand Drive in Disc Golf Players. ISEA conference. https://rex.libraries.wsu.edu/esploro/outputs/conferenceProceeding/Biomechanical-Analysis-of-the-Backhand-Drive/99901375394301842 ; Attias C. (2024) ISEA talk: https://uwaterloo.ca/motion-research-group/news/cedric-attias-and-adam-turner-present-sports-engineering (results not read)
- [A7] Sasakawa K., Sakurai S. (2008). Biomechanical analysis of the sidearm throwing motion for distance of a flying disc: a comparison of skilled and unskilled Ultimate players. *Sports Biomechanics* 7(3):311–321. https://doi.org/10.1080/14763140802270936 (abstract: https://lida.sport-iat.de/ta/Record/4015172)
- [A8] Sasakawa K., Umegaki K., Sakurai S. (2018). Biomechanics of increased spin velocity of flying discs during forehand throws by skilled and unskilled throwers. *J Sports Sci* 36(8):843–851. https://doi.org/10.1080/02640414.2017.1344778
- [A9] Sasakawa K., Sakurai S. (2013). The temporal sequence of joint kinematics in a sidearm throw of a flying disc for distance. ISBS 2013. https://ojs.ub.uni-konstanz.de/cpa/article/view/5613

**Pitching**
- [B1] Diffendaffer A. Z. et al. (2023). The Clinician's Guide to Baseball Pitching Biomechanics. *Sports Health* 15(2):274–281. https://pmc.ncbi.nlm.nih.gov/articles/PMC9950989/ (sequence order)
- [B2] Orishimo K. F., Kremenic I. J., Mullaney M. J., Fukunaga T., Serio N., McHugh M. P. (2023). Role of Pelvis and Trunk Biomechanics in Generating Ball Velocity in Baseball Pitching. *J Strength Cond Res* 37(3):623–628. https://doi.org/10.1519/JSC.0000000000004314 (abstract)
- [B3] Bullock G. S. et al. (2020). The Relationship of Range of Motion, Hip Shoulder Separation, and Pitching Kinematics. *Int J Sports Phys Ther* 15(6):1119–1128. https://pmc.ncbi.nlm.nih.gov/articles/PMC7727427/
- [B4] = [B1] (angle values: shoulder abduction, elbow bend, knee bend, foot, trunk tilt; cites Dillman 1993, Fleisig 1999, Matsuo 2006)
- [B5] Dowling B., Manzi J. E., Raab G., Coladonato C., Dines J. S., Fleisig G. S. (2022). The relationship among lead knee extension, fastball velocity and elbow torque in professional baseball pitchers. *Sports Biomechanics*. https://doi.org/10.1080/14763141.2022.2050801 (abstract)
- [B6] Dowling B. et al. (2022). Influence of Pelvic Rotation on Lower Extremity Kinematics, Elbow Varus Torque, and Ball Velocity in Professional Baseball Pitchers. *Orthop J Sports Med* 10(11). https://pmc.ncbi.nlm.nih.gov/articles/PMC9720809/
- [B7] Scarborough D. M., Colón P. E., Linderman S. E., Berkson E. M. (2021). Comparison of Kinematic Sequences During Curveball and Fastball Baseball Pitches. *Front Sports Act Living*. https://pmc.ncbi.nlm.nih.gov/articles/PMC8459924/
- [B8] Christoffer D. J., Melugin H. P., Cherny C. E. (2019). A Clinician's Guide to Analysis of the Pitching Motion. *Curr Rev Musculoskelet Med* 12(2):98–104. https://pmc.ncbi.nlm.nih.gov/articles/PMC6542879/ (Table 1 compiles several studies)
- [B9] Mustard (coaching site, not peer-reviewed). Timing & Stride Length. https://teammstrd.com/timing-stride-length-pitching-delivery/
- [B10] Wada N. et al. (2025). The association among ball speed and the rotation of pivot leg, pelvis, and trunk separation in collegiate baseball pitchers. *Heliyon* 11(3):e42314. https://pmc.ncbi.nlm.nih.gov/articles/PMC11835564/
- [B11] Ramsey D. K., Crotin R. L. (2025). Influence of Stride Length on Pelvic–Trunk Separation and Proximal Plyometrics in Baseball Pitching. *Life* 15(9):1440. https://pmc.ncbi.nlm.nih.gov/articles/PMC12471593/
- [B13] Chalmers P. N., Wimmer M. A., Verma N. N., Cole B. J., Romeo A. A., Cvetanovich G. L., Pearl M. L. (2017). The Relationship Between Pitching Mechanics and Injury: A Review of Current Concepts. *Sports Health* 9(3):216–221. https://pmc.ncbi.nlm.nih.gov/articles/PMC5435152/ (Table 1: lead-knee flexion at foot contact 38° ± 9° and 47° ± 15°)
- [B12] (2026) Propensity matched professional baseball pitchers with early trunk rotation… *J Shoulder Elbow Surg*. https://pubmed.ncbi.nlm.nih.gov/42276517/ (only seen in a search summary; authors not read)

**Batting and tennis**
- [C1] Stępień A., Bober T., Zawadzki J. (2011). The Kinematics of Trunk and Upper Extremities in One-Handed and Two-Handed Backhand Stroke. *J Hum Kinet* 30:37–47. https://pmc.ncbi.nlm.nih.gov/articles/PMC3588639/
- [C2] Akutagawa S., Kojima T. (2005). Trunk rotation torques through the hip joints during the one- and two-handed backhand tennis strokes. *J Sports Sci* 23(8):781–793. https://pubmed.ncbi.nlm.nih.gov/16195030/
- [C3] Orishimo K. F., Kremenic I. J., Modica E., Fukunaga T., McHugh M. P., Bharam S. (2024). Lower extremity kinematic and kinetic factors associated with bat speed at ball contact during the baseball swing. *Sports Biomechanics* 23(12):3406–3417. https://doi.org/10.1080/14763141.2023.2269418
- [C4] Welch C. M., Banks S. A., Cook F. F., Draovitch P. (1995). Hitting a baseball: a biomechanical description. *JOSPT* 22(5):193–201. https://doi.org/10.2519/jospt.1995.22.5.193 (abstract)
- [C5] Genevois C., Reid M., Rogowski I., Crespo M. (2015). Performance Factors Related to the Different Tennis Backhand Groundstrokes: A Review. *J Sports Sci Med* 14:194–202. https://www.jssm.org/jssm-14-194.xml-Fulltext ; Table 1: https://jssm.org/tablejssm-14-194.xml/table001.xml (tabulates Reid & Elliott 2002, *Sports Biomechanics* 1(1):47–68, Elliott et al. 1989 and Elliott & Christmass 1995; angle definition: shoulder/hip line vs the baseline, 90° = perpendicular)
- [C6] Elliott B., Christmass M. The backspin backhand drive in tennis to balls of varying height. ISBS proceedings. https://ojs.ub.uni-konstanz.de/cpa/article/view/1737 (trunk rotation ≈ 130°, "greater than the 90° often advocated by coaches"; read via [C5] and a search summary)

**Golf (commercial source)**
- [F1] Titleist Performance Institute. The Difference Between X-Factor and X-Factor Stretch. https://www.mytpi.com/articles/biomechanics/the-difference-between-x-factor-and-x-factor-stretch (worked example 90° shoulders / 50° pelvis; tour X-factor ≈ 42° at transition; cites Cheetham et al. 2001 — not peer-reviewed as presented)

**Boxing**
- [D1] Stanley E., Thomson E., Smith G., Lamb K. L. (2018). An analysis of the three-dimensional kinetics and kinematics of maximal effort punches among amateur boxers. *Int J Perf Anal Sport* 18(5):835–854. https://ideas.repec.org/a/taf/rpanxx/v18y2018i5p835-854.html (abstract)
- [D2] Dinu D., Louis J. (2020). Biomechanical Analysis of the Cross, Hook, and Uppercut in Junior vs. Elite Boxers. *Front Sports Act Living*. https://doi.org/10.3389/fspor.2020.598861

**Disc golf coaching**
- [E1] O'Neill R. (2026). How to Throw Backhands… Really Far. Innova. https://www.innovadiscs.com/?p=23148
- [E2] UDisc. How To Throw Backhand In Disc Golf: 5 Great Videos (Overthrow Disc Golf). https://udisc.com/blog/post/5-great-videos-how-to-throw-backhand-in-disc-golf
- [E4] Ultiworld Disc Golf (2017). Tuesday Tips: Breaking Down The Backhand. https://discgolf.ultiworld.com/2017/03/28/tuesday-tips-breaking-backhand/ (pull the reach-back away from the body; turn the head and shoulders so the arm pulls straight back)
- [E5] Discount Disc Golf. How to throw backhand. https://discountdiscgolf.com/how-to-throw-backhand-disc-golf/ (a straight-line reach-back; don't reach across the chest) — retailer blog
- [E6] Disc Golf Wiki. Backhand. https://discgolfwiki.org/wiki/Backhand (a balanced, controlled follow-through) — community wiki
- [E3] O'Neill R. (2026). Level Up Your Forehand. Innova. https://www.innovadiscs.com/tips/how-to-throw-forehands-accurately-far-and-without-injury/ ; UDisc forehand video list (Stokely "Elbow First", towel-snap image): https://udisc.com/blog/post/5-great-videos-how-to-forehandsidearm-in-disc-golf
