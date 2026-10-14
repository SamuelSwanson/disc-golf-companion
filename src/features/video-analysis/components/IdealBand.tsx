import type { ThrowStyle } from "../../../core/pose/types";
import { idealReading, VERDICT_SHORT, VERDICT_WORDS, type IdealReading } from "../../../core/measurements/idealWords";
import type { IdealVerdict } from "../../../core/measurements/idealRanges";
import s from "./va.module.css";

const TONE_VAR: Record<IdealVerdict, string> = {
  target: "var(--band-target)",
  watch: "var(--band-watch)",
  fault: "var(--band-fault)",
};

/** Green / amber / red band chip. Always colour AND words (never colour alone). */
export function IdealBandBadge({ verdict }: { verdict: IdealVerdict }) {
  return (
    <span className={s.bandBadge} style={{ color: TONE_VAR[verdict] }} title={VERDICT_WORDS[verdict]} data-band={verdict}>
      <span className={s.bandDot} aria-hidden />
      {VERDICT_SHORT[verdict]}
    </span>
  );
}

/** "App target 90° or more" plus "provisional" when the target numbers are hand-picked. */
export function IdealTargetText({ reading }: { reading: IdealReading }) {
  return (
    <span className={s.hint}>
      App {reading.targetText}
      {reading.provisional && <span className={s.provisionalTag}> · provisional</span>}
    </span>
  );
}

/**
 * Value annotation used wherever a measurement is shown: the band chip (when the value is usable)
 * and the app's target from the ideal-positions table. Nothing when no range judges this id.
 */
export function IdealBand({ id, value, style, usable = true }: { id: string; value: number | null; style?: ThrowStyle; usable?: boolean }) {
  const reading = idealReading(id, usable ? value : null, style);
  if (!reading) return null;
  return (
    <span className={s.idealBand}>
      {reading.verdict && <IdealBandBadge verdict={reading.verdict} />}
      <IdealTargetText reading={reading} />
    </span>
  );
}

/** Longer explanation for an expanded row: all three bands and where the numbers come from. */
export function IdealDetails({ id, style }: { id: string; style?: ThrowStyle }) {
  const reading = idealReading(id, null, style);
  if (!reading) return null;
  return (
    <p className={s.small} style={{ margin: 0 }}>
      <strong>What the app aims for:</strong> {reading.range.meaning} ({reading.bandsText}.) <em>{capitalise(reading.sourceText)}.</em>
    </p>
  );
}

function capitalise(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}
