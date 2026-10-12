import { useId, type ReactNode } from "react";
import { Button } from "../../../ui/components";
import s from "./va.module.css";

/**
 * One-line summary of finished setup steps (e.g. "throw.mp4 · Backhand · Right hand · 240 fps")
 * with an Edit button that expands the full forms below it.
 */
export function SummaryBar({
  label,
  items,
  expanded,
  onToggle,
  editLabel = "Edit",
  children,
}: {
  /** Accessible name, e.g. "Setup summary". */
  label: string;
  items: ReactNode[];
  expanded: boolean;
  onToggle: () => void;
  editLabel?: string;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className={s.summaryBar} aria-label={label}>
      <div className={s.summaryLine}>
        <ul className={s.summaryItems}>
          {items.map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </ul>
        {children != null && (
          <Button size="small" aria-expanded={expanded} aria-controls={`${id}-more`} onClick={onToggle}>
            {expanded ? "Done" : editLabel}
          </Button>
        )}
      </div>
      {expanded && children != null && (
        <div id={`${id}-more`} className={s.summaryMore}>
          {children}
        </div>
      )}
    </section>
  );
}
