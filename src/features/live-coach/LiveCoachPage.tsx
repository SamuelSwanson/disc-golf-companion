import { Link } from "react-router";
import { ALL_DRILLS } from "../../content/drills";
import { Badge, Card, Notice } from "../../ui/components";
import { VIEW_LABEL, SAFETY_LINE } from "./lib/wording";
import s from "./live.module.css";

const REP_TYPE_LABEL = { hold: "Holds", "slow-rep": "Slow reps", "full-speed-rep": "Full-speed reps", "workout-rep": "Workout reps", sequence: "Coached sequence" } as const;

/** Lists the drills that have a Live Coach script. */
export default function LiveCoachPage() {
  const drills = ALL_DRILLS.filter((d) => d.live);
  return (
    <div className={s.page}>
      <header>
        <h1>Live Coach</h1>
        <p className={s.intro}>
          Prop your phone, tablet or laptop up, step back 5–8 m, and the app watches you through the camera and talks you through a drill: it
          helps you set the camera up, counts reps and gives short spoken cues. Everything runs on this device; the video is never recorded or
          uploaded.
        </p>
      </header>
      <Notice tone="warning">
        <strong>Safety:</strong> {SAFETY_LINE}
      </Notice>
      <Notice>
        Live numbers are rough <strong>2D estimates</strong> from one camera. When the camera can't see something reliably, the coach says so
        instead of guessing. Thresholds are first guesses, not validated norms.
      </Notice>
      <ul className={s.grid}>
        {drills.map((d) => (
          <li key={d.id}>
            <Card className={s.cardInner}>
              <h2>{d.name}</h2>
              <p>{d.objective}</p>
              <div className={s.views}>
                <Badge>{REP_TYPE_LABEL[d.live!.repType]}</Badge>
                {d.live!.views.map((v) => (
                  <Badge key={v.view} color="var(--text-muted)">
                    {VIEW_LABEL[v.view]}
                  </Badge>
                ))}
              </div>
              <div className={s.actions}>
                <Link to={`/live/${d.id}`}>Coach me live →</Link>
                <Link to={`/drills/${d.id}`} className="muted">
                  Drill details
                </Link>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
