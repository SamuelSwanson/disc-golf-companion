import { useEffect, useState } from "react";
import { Link } from "react-router";
import { listAnalyses } from "../../../data/repositories/analyses";
import type { VideoAnalysisRecord } from "../../../data/types";
import { Card, Notice } from "../../../ui/components";
import { formatDate, setupSummary } from "../lib/format";
import s from "./va.module.css";

type ListState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; items: VideoAnalysisRecord[] };

/** Saved analyses with thumbnail, title, date and setup, linking to /analyze/:id. */
export function SavedAnalysesList() {
  const [list, setList] = useState<ListState>({ status: "loading" });

  useEffect(() => {
    let alive = true;
    listAnalyses()
      .then((items) => alive && setList({ status: "ready", items }))
      .catch((e: unknown) => alive && setList({ status: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Card>
      <div className={s.panelTitle}>
        <h2>Saved analyses</h2>
        {list.status === "ready" && list.items.length >= 2 && <Link to="/compare">Compare two throws</Link>}
      </div>
      {list.status === "loading" && <p className={s.small}>Loading…</p>}
      {list.status === "error" && <Notice tone="error">Couldn't load saved analyses: {list.message}</Notice>}
      {list.status === "ready" && list.items.length === 0 && <p className={s.small}>Nothing saved yet. Analyse a throw and press “Save analysis”.</p>}
      {list.status === "ready" && list.items.length > 0 && (
        <ul className={s.savedGrid}>
          {list.items.map((a) => (
            <li key={a.id}>
              <Link to={`/analyze/${encodeURIComponent(a.id)}`} className={s.savedCard}>
                {a.thumbnail ? <img className={s.savedThumb} src={a.thumbnail} alt="" /> : <div className={s.savedThumb} aria-hidden />}
                <div className={s.savedBody}>
                  <strong>{a.title || "Untitled throw"}</strong>
                  <span className={s.hint}>{formatDate(a.createdAt)}</span>
                  <span className={s.hint}>
                    {setupSummary(a.setup)} · {a.fps} fps
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
