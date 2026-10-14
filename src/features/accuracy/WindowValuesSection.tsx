import { useMemo, useState } from "react";
import type { ReferenceThrowInput } from "../../core/benchmark";
import { windowValueTable, type WindowValueRow } from "../../core/benchmark/windowValues";
import { bandShort, formatReportValue, isProvisionalTarget } from "../../core/measurements/idealWords";
import { Button, Notice } from "../../ui/components";
import s from "./AccuracyPage.module.css";

const VIEW_WORD: Record<string, string> = { side: "Side", rear: "Rear", "front-oblique": "Front-oblique", other: "Other" };

/**
 * Optional report: the WINDOW (multi-frame) measurement values on the labelled throws (median and
 * spread per camera view) next to the app's ideal bands — the evidence for tuning the provisional
 * targets. Computed only when asked for (it re-measures every throw).
 */
export function WindowValuesSection({ throws }: { throws: ReferenceThrowInput[] }) {
  const [open, setOpen] = useState(false);
  const result = useMemo(() => {
    if (!open) return null;
    try {
      return { rows: windowValueTable(throws), error: null as string | null };
    } catch (e) {
      return { rows: [] as WindowValueRow[], error: e instanceof Error ? e.message : String(e) };
    }
  }, [open, throws]);

  return (
    <div className={s.stack}>
      <h3 style={{ margin: 0 }}>Window measurements vs the app&apos;s targets</h3>
      <p className={s.hint}>
        Where the labelled throws actually land on the multi-frame measurements (late pull, brace, head, finish, hips → shoulders), next to
        the app&apos;s target and watch bands. Most targets are <strong>provisional</strong> hand-picked starting values; this is how to tune
        them. The windows are anchored on your confirmed moments.
      </p>
      <div className={s.row}>
        <Button size="small" aria-pressed={open} onClick={() => setOpen((o) => !o)}>
          {open ? "Hide window values" : "Show window values on labelled throws"}
        </Button>
      </div>
      {result?.error && <Notice tone="error">The window-value report failed: {result.error}</Notice>}
      {result && !result.error && result.rows.length === 0 && <Notice>No window measurements could be taken on these throws.</Notice>}
      {result && result.rows.length > 0 && (
        <>
          <div className={s.tableWrap}>
            <table className={s.table} aria-label="Window measurement values against the ideal bands">
              <thead>
                <tr>
                  <th>Measurement</th>
                  <th>View</th>
                  <th className={s.num}>Usable</th>
                  <th className={s.num}>Median</th>
                  <th className={s.num}>Middle half</th>
                  <th className={s.num}>Lowest – highest</th>
                  <th>App target</th>
                  <th>Watch band</th>
                  <th className={s.num}>On target / just outside / outside</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => {
                  const v = (x: number) => formatReportValue(x, r.unit);
                  const sum = r.summary;
                  return (
                    <tr key={`${r.id}-${r.view}-${r.style}`}>
                      <td title={r.id}>
                        {r.label}
                        {r.style === "forehand" ? " (forehand)" : ""}
                      </td>
                      <td>{VIEW_WORD[r.view] ?? r.view}</td>
                      <td className={s.num}>
                        {r.usable} of {r.attempted}
                        {r.lowQuality ? ` (${r.lowQuality} low quality)` : ""}
                      </td>
                      <td className={s.num}>{sum ? v(sum.median) : "—"}</td>
                      <td className={s.num}>{sum ? `${v(sum.p25)} to ${v(sum.p75)}` : "—"}</td>
                      <td className={s.num}>{sum ? `${v(sum.min)} to ${v(sum.max)}` : "—"}</td>
                      <td>
                        {r.range ? bandShort(r.range.target, r.unit) : "no target"}
                        {r.range && isProvisionalTarget(r.range) ? " (provisional)" : ""}
                      </td>
                      <td>{r.range ? bandShort(r.range.watch, r.unit) : "—"}</td>
                      <td className={s.num}>{sum && r.range ? `${sum.counts.target} / ${sum.counts.watch} / ${sum.counts.fault}` : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={s.hint}>
            BH = body heights (1 BH ≈ your height). Middle half = the 25th to 75th percentile. A view that sees a measurement only roughly
            (see the Measurements guide) will spread widely — compare like with like.
          </p>
        </>
      )}
    </div>
  );
}
