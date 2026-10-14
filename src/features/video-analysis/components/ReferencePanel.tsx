import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { KeyLabelEvent } from "../../../core/events/types";
import type { ReviewMoment } from "../../../core/review/types";
import { describeTimebase } from "../../../core/timing";
import { Badge, Button, Notice } from "../../../ui/components";
import type { AnalysisActions } from "../hooks/useAnalysis";
import type { AnalysisState } from "../lib/analysisState";
import { LABEL_SHORTCUTS, labelRows, labelShortcutFor, nextUnconfirmed, type LabelRow } from "../lib/labelling";
import { STATUS_TEXT } from "../lib/events";
import { SetupForm } from "./SetupForm";
import s from "./va.module.css";

const THROWER_SUGGESTIONS = ["Me", "Friend A", "Friend B", "Pro: "];

/** Training mode is now the main way to label many clips. */
function TrainingPointer() {
  return (
    <Notice>
      Labelling lots of clips? Use <Link to="/training">Training mode</Link>: drop many videos at once and label them one after another — they
      go into the training set without being saved to your history.
    </Notice>
  );
}

/**
 * Reference labelling: mark this analysis as a labelled reference throw, describe it, and confirm
 * the key moments. The app's guess is where each moment starts; step to the right frame and press
 * Confirm. Only confirmed moments count as labels (for the accuracy report and the dataset).
 */
export function ReferencePanel({
  state,
  actions,
  currentFrame,
  onSeek,
  moments,
  active,
}: {
  state: AnalysisState;
  actions: AnalysisActions;
  currentFrame: number;
  onSeek: (frame: number) => void;
  moments: readonly ReviewMoment[];
  /** Keyboard shortcuts only while the panel is visible. */
  active: boolean;
}) {
  const id = useId();
  const ref = state.reference;
  const enabled = !!ref?.isReference;
  const canEdit = state.fps != null;
  const rows = useMemo(() => labelRows(state.events, ref, moments), [state.events, ref, moments]);
  const [selected, setSelected] = useState<KeyLabelEvent>("plant-foot-contact");
  const confirmedCount = rows.filter((r) => r.confirmedFrame !== null).length;

  const select = (row: LabelRow) => {
    setSelected(row.type);
    const target = row.confirmedFrame ?? row.currentFrame;
    if (target !== null) onSeek(target);
  };
  const confirm = (type: KeyLabelEvent) => {
    if (!canEdit) return;
    actions.confirmLabel(type, currentFrame);
    const after = rows.map((r) => (r.type === type ? { ...r, confirmedFrame: currentFrame } : r));
    const next = nextUnconfirmed(after, type);
    if (next) {
      setSelected(next);
      const row = after.find((r) => r.type === next);
      if (row?.currentFrame != null) onSeek(row.currentFrame);
    }
  };

  // Keyboard: latest values through a ref so the listener is attached once per activation.
  const live = useRef({ rows, selected, select, confirm, unconfirm: actions.unconfirmLabel, onSeek });
  useEffect(() => {
    live.current = { rows, selected, select, confirm, unconfirm: actions.unconfirmLabel, onSeek };
  });
  useEffect(() => {
    if (!active || !enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      const sc = labelShortcutFor({ key: e.key, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, targetTag: t?.tagName ?? null, targetEditable: !!t?.isContentEditable });
      if (!sc) return;
      e.preventDefault();
      const L = live.current;
      const row = L.rows.find((r) => r.type === L.selected);
      if (sc.kind === "select") {
        const r = L.rows[sc.index];
        if (r) L.select(r);
      } else if (sc.kind === "confirm") L.confirm(L.selected);
      else if (sc.kind === "unconfirm") L.unconfirm(L.selected);
      else if (sc.kind === "jump" && row?.currentFrame != null) L.onSeek(row.currentFrame);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, enabled]);

  if (!enabled) {
    return (
      <div className={s.stack}>
        <p className={s.small} style={{ margin: 0 }}>
          Labelled reference throws are how the app's automatic moments get checked and improved. You confirm the true frames of the key
          moments; the <Link to="/accuracy">accuracy report</Link> then shows how far off the app's guesses are, and the labels can be exported
          as a skeleton-only dataset (no video) for future training.
        </p>
        <TrainingPointer />
        <div>
          <Button variant="primary" disabled={!canEdit} onClick={() => actions.setReference({ isReference: true })}>
            Use this throw as a labelled reference
          </Button>
        </div>
        {ref && confirmedCount > 0 && <p className={s.hint}>This throw has {confirmedCount} confirmed labels from before; they are kept.</p>}
      </div>
    );
  }

  return (
    <div className={s.stack}>
      <TrainingPointer />
      <div className={s.row} style={{ justifyContent: "space-between" }}>
        <strong>Labelled reference throw</strong>
        <Button size="small" onClick={() => actions.setReference({ isReference: false })}>
          Stop using as a reference
        </Button>
      </div>

      <div className={s.formGrid}>
        <div className={s.field}>
          <label htmlFor={`${id}-thrower`}>Thrower</label>
          <input
            id={`${id}-thrower`}
            list={`${id}-thrower-list`}
            value={ref?.thrower ?? ""}
            placeholder="Me, Friend A, Pro: <name>…"
            onChange={(e) => actions.setReference({ thrower: e.target.value })}
          />
          <datalist id={`${id}-thrower-list`}>
            {THROWER_SUGGESTIONS.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
        <div className={s.field}>
          <label htmlFor={`${id}-source`}>Source and permission</label>
          <textarea
            id={`${id}-source`}
            value={ref?.source ?? ""}
            placeholder="e.g. My own clip. / Filmed by Friend A, OK to use. / Pro clip — permission from … on …"
            onChange={(e) => actions.setReference({ source: e.target.value })}
          />
        </div>
      </div>
      <details className={s.details}>
        <summary>
          Style, hand and camera view ({state.setup.style}, {state.setup.handedness} hand, {state.setup.view} view)
          {state.fps != null ? ` · ${describeTimebase(state.fps, state.captureFps)}` : ""}
        </summary>
        <div style={{ marginTop: "var(--space-2)" }}>
          <SetupForm setup={state.setup} onChange={actions.setSetup} />
          <p className={s.hint}>The “filmed at” frame rate is set with the video details above.</p>
        </div>
      </details>

      <h3 className={s.groupTitle} style={{ margin: 0 }}>
        Key moments — {confirmedCount} of {rows.length} confirmed
      </h3>
      <p className={s.hint}>
        Pick a moment (or press its number) to jump to the app's guess, step with ← / → until it's exactly right, then press Confirm (C).
        Only confirmed moments count as labels; moving a confirmed moment later un-confirms it. Remember to save.
      </p>
      <ol className={s.list} aria-label="Key moments to confirm">
        {rows.map((r, i) => {
          const isSel = r.type === selected;
          const matches = r.confirmedFrame !== null && r.confirmedFrame === currentFrame;
          return (
            <li
              key={r.type}
              className={s.item}
              aria-current={isSel ? "true" : undefined}
              style={isSel ? { outline: "2px solid var(--accent)", outlineOffset: -1 } : undefined}
            >
              <div className={s.itemHead}>
                <button type="button" className={s.linkButton} onClick={() => select(r)} aria-label={`${i + 1}: ${r.label} — pick and jump`}>
                  <span className={s.mono}>{i + 1}</span> <span className={s.itemTitle}>{r.label}</span>
                </button>
                {r.confirmedFrame !== null ? (
                  <Badge color="var(--q-high)">
                    <span aria-hidden>✓</span> Confirmed: frame {r.confirmedFrame}
                  </Badge>
                ) : (
                  <Badge color="var(--q-insufficient)">Not confirmed</Badge>
                )}
              </div>
              <div className={s.itemMeta}>
                <span>
                  {r.currentFrame !== null
                    ? `${r.currentStatus === "manual" ? "Your mark" : "App's guess"}: frame ${r.currentFrame}${r.approximate ? " (approximate)" : ""}${r.currentStatus && r.currentStatus !== "manual" ? ` · ${STATUS_TEXT[r.currentStatus]}` : ""}`
                    : "No guess — find it by stepping through the frames"}
                </span>
              </div>
              <div className={s.itemActions}>
                <Button size="small" disabled={r.currentFrame === null} onClick={() => r.currentFrame !== null && (setSelected(r.type), onSeek(r.currentFrame))}>
                  Jump to {r.currentStatus === "manual" ? "mark" : "guess"}
                </Button>
                <Button size="small" variant={isSel && !matches ? "primary" : "default"} disabled={!canEdit || matches} onClick={() => { setSelected(r.type); confirm(r.type); }}>
                  {matches ? `Confirmed at ${currentFrame}` : `Confirm frame ${currentFrame}`}
                </Button>
                {r.confirmedFrame !== null && (
                  <Button size="small" onClick={() => actions.unconfirmLabel(r.type)} aria-label={`Un-confirm ${r.label}`}>
                    Un-confirm
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <details className={s.details}>
        <summary>Keyboard shortcuts for labelling</summary>
        <ul className={s.limitList}>
          {LABEL_SHORTCUTS.map((k) => (
            <li key={k.keys}>
              <span className={s.mono}>{k.keys}</span> — {k.action}
            </li>
          ))}
        </ul>
      </details>
      {!canEdit && <Notice>Confirm the frame rate first.</Notice>}
    </div>
  );
}
