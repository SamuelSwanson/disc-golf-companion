import { useId, useState } from "react";
import type { SettingsRecord, ThrowRecord } from "../../../data/types";
import { Button } from "../../../ui/components";
import { formatDegrees, formatDistance, formatRpm, formatSpeed, sortThrows, type SortDir, type SortKey } from "../lib/summary";
import s from "../throws.module.css";

const PAGE_SIZE = 50;

type Units = SettingsRecord["units"];

interface Column {
  key: SortKey | null;
  label: string;
  cell: (t: ThrowRecord, units: Units) => string;
}

const COLUMNS: Column[] = [
  { key: "thrownAt", label: "When", cell: (t) => formatWhen(t.thrownAt) },
  { key: null, label: "Style", cell: (t) => styleText(t) },
  { key: "speedMps", label: "Speed", cell: (t, u) => formatSpeed(t.metrics.speedMps, u) },
  { key: "spinRpm", label: "Spin", cell: (t) => formatRpm(t.metrics.spinRpm) },
  { key: "launchDeg", label: "Launch", cell: (t) => formatDegrees(t.metrics.launchDeg) },
  { key: "noseDeg", label: "Nose", cell: (t) => formatDegrees(t.metrics.noseDeg) },
  { key: "hyzerDeg", label: "Hyzer", cell: (t) => formatDegrees(t.metrics.hyzerDeg) },
  { key: "wobbleDeg", label: "Wobble", cell: (t) => formatDegrees(t.metrics.wobbleDeg) },
  { key: null, label: "Distance", cell: (t, u) => formatDistance(t.metrics.distanceM, u) },
];

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "thrownAt:desc", label: "Newest first" },
  { value: "thrownAt:asc", label: "Oldest first" },
  { value: "speedMps:desc", label: "Fastest first" },
  { value: "spinRpm:desc", label: "Most spin first" },
  { value: "launchDeg:desc", label: "Highest launch first" },
  { value: "noseDeg:desc", label: "Most nose up first" },
  { value: "hyzerDeg:desc", label: "Most hyzer first" },
  { value: "wobbleDeg:asc", label: "Least wobble first" },
];

function formatWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Unknown" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function styleText(t: ThrowRecord): string {
  const style = t.style ? t.style[0]!.toUpperCase() + t.style.slice(1) : (t.styleRaw ?? "–");
  return t.shapeRaw ? `${style} · ${t.shapeRaw}` : style;
}

/**
 * The throws as a table on wide screens and as cards on phones (same markup; CSS switches).
 * Sort with the drop-down (always shown) or by clicking a column heading.
 */
export function ThrowList({ throws, units, onDelete }: { throws: ThrowRecord[]; units: Units; onDelete: (id: string) => Promise<void> }) {
  const [sortKey, setSortKey] = useState<SortKey>("thrownAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [shown, setShown] = useState(PAGE_SIZE);
  const [confirming, setConfirming] = useState<string | null>(null);
  const sortId = useId();

  const sorted = sortThrows(throws, sortKey, sortDir);
  const visible = sorted.slice(0, shown);

  const sortBy = (key: SortKey) => {
    if (key === sortKey) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      // Biggest first, except wobble, where less is better.
      setSortDir(key === "wobbleDeg" ? "asc" : "desc");
    }
  };

  const sortValue = `${sortKey}:${sortDir}`;
  return (
    <div className={s.stack}>
      <div className={s.row}>
        <label htmlFor={sortId}>Sort by</label>
        <select
          id={sortId}
          className={s.select}
          value={SORT_OPTIONS.some((o) => o.value === sortValue) ? sortValue : ""}
          onChange={(e) => {
            const [key, dir] = e.target.value.split(":") as [SortKey, SortDir];
            setSortKey(key);
            setSortDir(dir);
          }}
        >
          {!SORT_OPTIONS.some((o) => o.value === sortValue) && <option value="">Custom</option>}
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      <table className={s.table}>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c.label} scope="col" aria-sort={c.key === sortKey ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                {c.key ? (
                  <button type="button" className={s.sortButton} onClick={() => sortBy(c.key!)}>
                    {c.label}
                    <span aria-hidden>{c.key === sortKey ? (sortDir === "asc" ? " ▲" : " ▼") : ""}</span>
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
            <th scope="col">
              <span className={s.srOnly}>Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((t) => (
            <tr key={t.id}>
              {COLUMNS.map((c) => (
                <td key={c.label} data-label={c.label}>
                  {c.cell(t, units)}
                </td>
              ))}
              <td className={s.actions}>
                {confirming === t.id ? (
                  <span className={s.row}>
                    <span>Delete this throw?</span>
                    <Button
                      size="small"
                      variant="danger"
                      onClick={() => {
                        setConfirming(null);
                        void onDelete(t.id);
                      }}
                    >
                      Yes, delete
                    </Button>
                    <Button size="small" onClick={() => setConfirming(null)}>
                      Keep
                    </Button>
                  </span>
                ) : (
                  <Button size="small" onClick={() => setConfirming(t.id)} aria-label={`Delete the throw from ${formatWhen(t.thrownAt)}`}>
                    Delete
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {sorted.length > shown && (
        <div className={s.row}>
          <Button onClick={() => setShown(shown + PAGE_SIZE)}>Show more</Button>
          <span className={s.hint}>
            Showing {shown} of {sorted.length}
          </span>
        </div>
      )}
    </div>
  );
}
