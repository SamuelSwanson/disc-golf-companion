import { Card } from "../../../ui/components";
import s from "./va.module.css";

/** How to film a throw so the analysis is worth something. Collapsible; open by default. */
export function RecordingGuide({ defaultOpen = true }: { defaultOpen?: boolean }) {
  return (
    <Card>
      <details className={s.guide} open={defaultOpen}>
        <summary>Recording guide — how to film a throw</summary>
        <div className={s.guideGrid}>
          <div>
            <h3>Side view</h3>
            <p className={s.small}>Camera at right angles to the throwing line, so the thrower moves across the picture.</p>
            <p className={s.small}>Best for: stride, plant-foot timing, reach-back, torso lean, knee bend and elbow extension.</p>
          </div>
          <div>
            <h3>Rear view</h3>
            <p className={s.small}>Camera behind the thrower, looking down the line toward the target.</p>
            <p className={s.small}>Best for: hip and shoulder rotation estimates and plant-foot alignment. Rotation from 2D video is an estimate.</p>
          </div>
          <div>
            <h3>Camera set-up</h3>
            <ul className={s.small}>
              <li>About 5–8 m away, lens at hip height.</li>
              <li>On a tripod or something still — no hand-held panning.</li>
              <li>Whole body in frame, <strong>including feet</strong>, from the run-up through the follow-through.</li>
              <li>Good, even light; avoid filming into the sun.</li>
              <li>Only one person in the frame.</li>
            </ul>
          </div>
          <div>
            <h3>Frame rate matters</h3>
            <p className={s.small}>
              <strong>Use slow motion (120 or 240 fps) whenever you can.</strong> At normal 30 fps each event can only be placed to within
              about ±33 ms — about the same size as the timing gaps you'd want to compare. Posture checks still work at 30 fps.
            </p>
            <p className={s.small}>
              Slow-mo clips often play back at 30 fps. After loading one, confirm the file's rate and then set <strong>Filmed at</strong> to the
              slow-mo rate your phone used (e.g. 240), so all times are real-world times.
            </p>
          </div>
        </div>
      </details>
    </Card>
  );
}
