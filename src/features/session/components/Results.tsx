/**
 * The Guided Session's results screen: before/after scores, the angle and whip cards, the throws and
 * what to work on. Split out of SessionPage.tsx; it only reads the snapshot and calls the controller.
 */
import { Link } from "react-router";
import { getDrill } from "../../../content/drills";
import { IDEAL_PHASE_LABELS, type IdealVerdict } from "../../../core/measurements/idealRanges";
import type { MeasurementUnit } from "../../../core/measurements/types";
import { Button, Card } from "../../../ui/components";
import live from "../../live-coach/live.module.css";
import { MakePlanButton } from "../../plan/MakePlanButton";
import { sessionRecord } from "../lib/persistence";
import { TEST_VIEWS, type GuidedSessionController, type SessionSnapshot, type TestThrow } from "../lib/controller";
import { downloadReport } from "../lib/report";
import { playerWords, SESSION_VIEW_NAME, VIEW_FROM } from "../lib/wording";
import { PlayerPicker } from "./PlayerPicker";
import s from "../session.module.css";
import { KeyPositionsCard } from "./KeyPositionsCard";
import { WhipCard } from "./WhipCard";

const VERDICT_MARK: Record<IdealVerdict, { mark: string; cls: string; word: string }> = {
  target: { mark: "●", cls: "target", word: "On target" },
  watch: { mark: "◐", cls: "watch", word: "Close" },
  fault: { mark: "○", cls: "fault", word: "Off target" },
};

function fmt(v: number, unit: MeasurementUnit): string {
  switch (unit) {
    case "deg":
      return `${Math.round(v)}°`;
    case "ms":
      return `${Math.round(v)} ms`;
    case "ratio":
      return `${Math.round(v * 100)}%`;
    case "bodyHeights":
      return `${v.toFixed(2)} bh`;
    default:
      return v.toFixed(2);
  }
}

export function Results({ snap, controller, onAgain }: { snap: SessionSnapshot; controller: GuidedSessionController; onAgain: () => void }) {
  const r = snap.results!;
  const b = r.before.score, a = r.after?.score ?? null;
  const views = TEST_VIEWS.filter((v) => r.before.views[v] || r.after?.views[v]);
  return (
    <>
      <Card>
        {r.after ? (
          <div className={s.beforeAfter}>
            <div>
              <p className={s.scoreLabel}>Before</p>
              <p className={s.score}>{b.score ?? "–"}</p>
            </div>
            <div aria-hidden className={s.arrow}>
              →
            </div>
            <div>
              <p className={s.scoreLabel}>After</p>
              <p className={s.score}>{a?.score ?? "–"}</p>
            </div>
          </div>
        ) : (
          <>
            <p className={s.scoreLabel}>Your score</p>
            <p className={s.score}>{b.score ?? "–"}</p>
          </>
        )}
        {r.change && (
          <p style={{ marginTop: "var(--space-3)" }}>
            <strong>
              {r.change.delta > 0 ? "+" : ""}
              {r.change.delta} points.
            </strong>{" "}
            {r.change.clear ? "That's more than your throws usually vary." : "That's within your normal throw-to-throw wobble, so it may be noise."}
          </p>
        )}
        {views.length > 0 && (
          <table className={s.viewTable} aria-label="Score from each side">
            <thead>
              <tr>
                <th>
                  <span className={s.srOnly}>View</span>
                </th>
                <th>{r.after ? "Before" : "Score"}</th>
                {r.after && <th>After</th>}
              </tr>
            </thead>
            <tbody>
              {views.map((v) => (
                <tr key={v}>
                  <th scope="row">{SESSION_VIEW_NAME[v]}</th>
                  <ViewCell score={r.before.views[v]?.score ?? null} throws={snap.before.filter((t) => t.view === v)} />
                  {r.after && <ViewCell score={r.after.views[v]?.score ?? null} throws={snap.after.filter((t) => t.view === v)} change={r.viewChanges[v]} />}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted" style={{ marginBottom: 0 }}>
          Out of 100, from all your throws. Side and Back are your middle throw from each side. The scoring is still being tuned, so compare it with
          your own throws, not with other players.
        </p>
      </Card>

      <KeyPositionsCard throws={snap.before} aspect={snap.videoAspect} drillIds={snap.plan?.drills.map((d) => d.id)} />

      <WhipCard throws={snap.before} />

      {/* The one main action here; going again is the quiet alternative. */}
      <div className={s.resultActions}>
        <MakePlanButton getSession={() => sessionRecord(snap, new Date().toISOString(), controller.sessionId)} className={`${live.bigButton} ${s.fullWidth}`} />
        <Button onClick={onAgain} className={s.fullWidth}>
          Do the test again
        </Button>
        <p className="muted" style={{ margin: 0 }}>
          {snap.saved === "saved" ? "Saved to Progress on this device." : snap.saved === "failed" ? "Couldn’t save this session on this device." : ""}
        </p>
      </div>

      {r.items.length > 0 && (
        <Card>
          <h2>What changed</h2>
          <div className={s.tableWrap}>
            <table className={live.summaryTable}>
              <thead>
                <tr>
                  <th>What</th>
                  <th>Before</th>
                  <th>After</th>
                </tr>
              </thead>
              <tbody>
                {r.items.map((x) => (
                  <tr key={x.key}>
                    <td>
                      {x.label}
                      {(x.view === "side" || x.view === "rear") && (
                        <>
                          <br />
                          <small className="muted">{VIEW_FROM[x.view]}</small>
                        </>
                      )}
                    </td>
                    <td>{pointsWord(x.before)}</td>
                    <td className={x.delta > 0.2 ? s.target : x.delta < -0.2 ? s.fault : undefined}>{pointsWord(x.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card>
        <h2>What to work on</h2>
        {r.before.focus.length === 0 ? (
          <p style={{ marginBottom: 0 }}>Nothing stood out across your test throws.</p>
        ) : (
          <ol className={live.list}>
            {r.before.focus.map((f) => (
              <li key={f.ruleId}>
                <strong>{f.title}</strong>{" "}
                <span className="muted">
                  (seen in {f.seenIn} of {f.throws} test throws{f.view === "side" || f.view === "rear" ? ` ${VIEW_FROM[f.view]}` : ""})
                </span>
                <br />
                {f.explanation}
              </li>
            ))}
          </ol>
        )}
        {snap.plan && snap.plan.drills.length > 0 && (
          <>
            <h3>Drills</h3>
            <ul className={live.list}>
              {snap.plan.drills.map((d) => (
                <li key={d.id}>
                  <Link to={`/drills/${d.id}`}>{d.name}</Link> — {d.status === "done" ? `done, ${d.reps} reps` : d.status === "skipped" ? "skipped" : "not reached"}
                  {getDrill(d.id)?.live && (
                    <>
                      {" · "}
                      <Link to={`/live/${d.id}`}>Practise it again with Live Coach</Link>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card>
        <details>
          <summary>
            Scored as a <strong>{playerWords(snap.style, snap.handedness)}</strong>
            {snap.playerSource === "auto" ? " (worked out from your throws)" : ""}. Wrong? Fix it and every throw is re-scored.
          </summary>
          <PlayerPicker snap={snap} onPick={(st, h) => controller.setPlayer(st, h)} />
        </details>
      </Card>

      <ThrowTable title="Test throws, one by one" throws={snap.before} />
      {snap.after.length > 0 && <ThrowTable title="Retest throws, one by one" throws={snap.after} />}

      <details className={s.more}>
        <summary>Testing tools</summary>
        <div className={s.moreBody}>
          <p className="muted" style={{ margin: 0 }}>
            The session report is a file for tuning the coach: what it heard and said, when it saw throws, and each throw&apos;s skeleton and score. No
            camera pictures. Nothing is sent anywhere unless you send the file yourself.
          </p>
          <Button onClick={() => downloadReport(controller.report())}>Download session report</Button>
        </div>
      </details>
    </>
  );
}

/** One view's score in the Side / Back breakdown, with its throws' scores (and the change, after). */
function ViewCell({ score, throws, change }: { score: number | null; throws: TestThrow[]; change?: { delta: number; clear: boolean } | undefined }) {
  return (
    <td>
      <strong className={s.viewScore}>{score ?? "–"}</strong>
      {change && (
        <span className={change.clear ? (change.delta > 0 ? s.target : s.fault) : "muted"}>
          {" "}
          ({change.delta > 0 ? "+" : ""}
          {change.delta})
        </span>
      )}
      {throws.length > 0 && (
        <>
          <br />
          <small className="muted">{throws.map((t) => t.measured.score.score ?? "–").join(" · ")}</small>
        </>
      )}
    </td>
  );
}

function pointsWord(p: number): string {
  if (p >= 0.85) return "● On target";
  if (p >= 0.4) return "◐ Close";
  return "○ Off target";
}

function ThrowTable({ title, throws }: { title: string; throws: TestThrow[] }) {
  const scored = throws.filter((t) => t.measured.score.score !== null);
  const rows = new Map<string, { label: string; phase: string }>();
  for (const t of scored) for (const i of t.measured.score.items) if (!rows.has(i.key)) rows.set(i.key, { label: i.label, phase: IDEAL_PHASE_LABELS[i.phase] });
  if (rows.size === 0) return null;
  return (
    <Card>
      <details>
        <summary>
          <strong>{title}</strong>
        </summary>
        <div className={s.tableWrap}>
          <table className={live.summaryTable}>
            <thead>
              <tr>
                <th>What</th>
                {scored.map((t) => (
                  <th key={t.attempt}>
                    {SESSION_VIEW_NAME[t.view]} {scored.filter((x) => x.view === t.view).indexOf(t) + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...rows.entries()].map(([key, row]) => (
                <tr key={key}>
                  <td>
                    {row.label}
                    <br />
                    <small className="muted">{row.phase}</small>
                  </td>
                  {scored.map((t) => {
                    const it = t.measured.score.items.find((x) => x.key === key);
                    if (!it) return <td key={t.attempt} className="muted">–</td>;
                    const v = VERDICT_MARK[it.verdict];
                    return (
                      <td key={t.attempt} className={s[v.cls]} title={v.word}>
                        {v.mark} {fmt(it.value, it.unit)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          ● on target · ◐ close · ○ off target. Every number is a 2D estimate from one camera.
        </p>
      </details>
    </Card>
  );
}
