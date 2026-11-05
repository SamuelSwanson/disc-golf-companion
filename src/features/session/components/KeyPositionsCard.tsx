/**
 * "Your angles" (issues #54, #61): the test throws at five key positions. Position chips, one stick
 * figure of the pose at that moment with angle arcs (and highlighted hip / shoulder lines for turns),
 * and up to four rows (foot / leg / hips / shoulders / arm) with the value, the aim and On target /
 * Close / Fix. Close and Fix link to a drill. Rows whose aim is only a proposal (not yet approved by
 * the owner; not in the score) say "proposed aim". The logic is in src/core/session/keyPositions.ts.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { getDrill } from "../../../content/drills";
import type { IdealVerdict } from "../../../core/measurements/idealRanges";
import {
  BODY_PART_LABELS,
  formatAngle,
  keyPositions,
  mainFix,
  type FigureArc,
  type KeyPosition,
  type KeyPositionResult,
  type StickFigure,
} from "../../../core/session/keyPositions";
import { Card } from "../../../ui/components";
import type { TestThrow } from "../lib/controller";
import { SESSION_VIEW_NAME } from "../lib/wording";
import k from "./KeyPositionsCard.module.css";

const VERDICT_PILL: Record<IdealVerdict, string> = { target: "On target", watch: "Close", fault: "Fix" };

export function KeyPositionsCard({ throws, aspect, drillIds = [] }: { throws: readonly TestThrow[]; aspect: number; drillIds?: readonly string[] }) {
  // The caller's drill list is a fresh array each render; compare it by content.
  const drillKey = drillIds.join(",");
  const positions = useMemo(
    () =>
      keyPositions(
        throws.map((t) => ({ view: t.view, setup: t.measured.setup, frames: t.posed.frames, events: t.measured.events, measurements: t.measured.measurements, score: t.measured.score })),
        aspect,
        drillKey ? drillKey.split(",") : [],
      ),
    [throws, aspect, drillKey],
  );
  const fix = mainFix(positions);
  const first = fix?.position ?? positions.find((p) => p.rows.length > 0) ?? positions.find((p) => p.figure);
  const [picked, setPicked] = useState<KeyPosition | null>(null);
  if (!first) return null;
  const shown = positions.find((p) => p.position === (picked ?? first.position))!;

  return (
    <Card>
      <h2>Your angles</h2>
      <p className={k.mainFix}>
        {fix ? (
          <>
            Main fix: <strong>{BODY_PART_LABELS[fix.row.part].toLowerCase()} at {fix.position.label.toLowerCase()}</strong> ({fix.row.name.toLowerCase()}),{" "}
            {formatAngle(fix.row.key, fix.row.value)}, {fix.row.aim}.
          </>
        ) : positions.some((p) => p.rows.some((r) => r.verdict !== "target")) ? (
          "Every angle with an approved aim is on target. Some angles are off their proposed aims (early, not yet in your score)."
        ) : (
          "Every angle the app could judge is on target."
        )}
      </p>
      <div className={k.chips} role="group" aria-label="Key positions">
        {positions.map((p) => (
          <button
            key={p.position}
            type="button"
            className={k.chip}
            aria-pressed={p.position === shown.position}
            aria-label={p.worst ? `${p.label}: ${VERDICT_PILL[p.worst]}` : p.label}
            onClick={() => setPicked(p.position)}
          >
            <span className={`${k.dot} ${k[`dot_${p.worst ?? "none"}`] ?? ""}`} aria-hidden />
            {p.label}
          </button>
        ))}
      </div>
      <Position p={shown} throws={throws} />
      <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
        The middle of your test throws, measured from one camera, so treat the numbers as rough. The aims are still being tuned.
      </p>
    </Card>
  );
}

function Position({ p, throws }: { p: KeyPositionResult; throws: readonly TestThrow[] }) {
  const fig = p.figure;
  const t = fig ? throws[fig.throwIndex] : undefined;
  const n = t ? throws.filter((x) => x.view === t.view).indexOf(t) + 1 : 0;
  return (
    <div className={k.body}>
      <figure className={k.figure}>
        {fig && t ? (
          <>
            <Figure f={fig.figure} label={`Your pose at ${p.label.toLowerCase()}`} />
            <figcaption className="muted">
              {p.label} · {SESSION_VIEW_NAME[t.view]} view, throw {n}
            </figcaption>
          </>
        ) : (
          <figcaption className="muted">No clear picture of this moment in your test throws.</figcaption>
        )}
      </figure>
      {p.rows.length === 0 ? (
        <p className="muted">The app has no angle target for this moment yet.</p>
      ) : (
        <ul className={k.rows}>
          {p.rows.map((r) => {
            const drill = r.drillId ? getDrill(r.drillId) : undefined;
            return (
              <li key={r.part} className={k.row}>
                <span className={k.part}>{BODY_PART_LABELS[r.part]}</span>
                <span>
                  <span className={k.value}>{formatAngle(r.key, r.value)}</span>
                  <span className={k.name}>{r.name}</span>
                </span>
                <span className={k.aim}>
                  {r.aim}
                  {r.proposed && <span className={k.proposed}> · proposed aim</span>}
                </span>
                <span className={`${k.pill} ${k[r.verdict]}`}>{VERDICT_PILL[r.verdict]}</span>
                {drill && (
                  <span className={k.drill}>
                    Drill: <Link to={`/drills/${drill.id}`}>{drill.name}</Link>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** SVG path of an angle wedge at the arc's vertex. */
function arcPath(a: FigureArc, r: number): string {
  const unit = (p: { x: number; y: number }) => {
    const dx = p.x - a.vertex.x, dy = p.y - a.vertex.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  };
  const u1 = unit(a.from), u2 = unit(a.to);
  const sweep = u1.x * u2.y - u1.y * u2.x > 0 ? 1 : 0;
  const p1 = { x: a.vertex.x + u1.x * r, y: a.vertex.y + u1.y * r };
  const p2 = { x: a.vertex.x + u2.x * r, y: a.vertex.y + u2.y * r };
  const f = (v: number) => v.toFixed(2);
  return `M ${f(a.vertex.x)} ${f(a.vertex.y)} L ${f(p1.x)} ${f(p1.y)} A ${f(r)} ${f(r)} 0 0 ${sweep} ${f(p2.x)} ${f(p2.y)} Z`;
}

function Figure({ f, label }: { f: StickFigure; label: string }) {
  return (
    <svg className={k.svg} viewBox={`0 0 ${f.width.toFixed(1)} ${f.height}`} role="img" aria-label={label}>
      {f.arcs.map((a) =>
        a.shape === "arc" ? (
          <path key={a.part} d={arcPath(a, 9)} className={`${k.arc} ${k[a.verdict]}`} />
        ) : (
          <g key={a.part} className={k[a.verdict]}>
            {a.segments.map(([p, q], i) => (
              <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className={k.turnLine} />
            ))}
          </g>
        ),
      )}
      {f.bones.map(([i, j]) => {
        const p = f.points[i]!, q = f.points[j]!;
        return <line key={`${i}-${j}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className={Math.min(p.vis, q.vis) < 0.5 ? `${k.bone} ${k.faint}` : k.bone} />;
      })}
      {f.head && <circle cx={f.head.x} cy={f.head.y} r={f.head.r} className={k.head} />}
      {f.arcs.map((a) => (
        <circle key={a.part} cx={a.vertex.x} cy={a.vertex.y} r={1.8} className={`${k.joint} ${k[a.verdict]}`} />
      ))}
    </svg>
  );
}
