import { useMemo, useState } from "react";
import { Link } from "react-router";
import { ALL_DRILLS } from "../../content/drills";
import { SKILL_LEVELS, TOPICS, TOPIC_LABELS, type SkillLevel, type Topic } from "../../content/schema";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../../core/measurements/catalog";
import type { ThrowStyle } from "../../core/pose/types";
import { Badge, Button, Card, Notice } from "../../ui/components";
import { EMPTY_FILTERS, filterDrills, type DrillFilters } from "./filterDrills";
import { SKILL_COLORS, SKILL_LABELS, STYLE_LABELS } from "./labels";
import s from "./drills.module.css";

const MEASUREMENT_OPTIONS = [...new Set(ALL_DRILLS.flatMap((d) => d.relatedMeasurementIds))]
  .map((id: MeasurementId) => ({ id, label: MEASUREMENT_CATALOG[id].label }))
  .sort((a, b) => a.label.localeCompare(b.label));

const TOPIC_OPTIONS = TOPICS.filter((t) => ALL_DRILLS.some((d) => d.topics.includes(t)));

export default function DrillsPage() {
  const [filters, setFilters] = useState<DrillFilters>(EMPTY_FILTERS);
  const results = useMemo(() => filterDrills(ALL_DRILLS, filters), [filters]);
  const set = <K extends keyof DrillFilters>(k: K, v: DrillFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const active = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);

  return (
    <div className={s.page}>
      <h1>Drills</h1>
      <p className={s.intro}>
        Practice drills written for this app. Each one lists what to watch for and how to check progress on video. Start with one
        drill at a time.
      </p>

      <form className={s.filters} role="search" aria-label="Filter drills" onSubmit={(e) => e.preventDefault()}>
        <label className={`${s.field} ${s.search}`}>
          Search
          <input type="search" value={filters.query} placeholder="e.g. plant, reach-back, forehand" onChange={(e) => set("query", e.target.value)} />
        </label>
        <label className={s.field}>
          Skill level
          <select value={filters.skillLevel} onChange={(e) => set("skillLevel", e.target.value as SkillLevel | "")}>
            <option value="">All levels</option>
            {SKILL_LEVELS.map((l) => (
              <option key={l} value={l}>
                {SKILL_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
        <label className={s.field}>
          Throwing style
          <select value={filters.style} onChange={(e) => set("style", e.target.value as ThrowStyle | "")}>
            <option value="">Backhand and forehand</option>
            <option value="backhand">Backhand</option>
            <option value="forehand">Forehand</option>
          </select>
        </label>
        <label className={s.field}>
          Topic
          <select value={filters.topic} onChange={(e) => set("topic", e.target.value as Topic | "")}>
            <option value="">All topics</option>
            {TOPIC_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {TOPIC_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className={s.field}>
          Related measurement
          <select value={filters.measurementId} onChange={(e) => set("measurementId", e.target.value)}>
            <option value="">Any measurement</option>
            {MEASUREMENT_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </form>

      <div className={s.resultsBar}>
        <p role="status" aria-live="polite" style={{ margin: 0 }}>
          {results.length} of {ALL_DRILLS.length} drills
        </p>
        {active && (
          <Button size="small" onClick={() => setFilters(EMPTY_FILTERS)}>
            Clear filters
          </Button>
        )}
      </div>

      {results.length === 0 ? (
        <Notice>No drills match these filters. Try clearing one.</Notice>
      ) : (
        <ul className={s.grid}>
          {results.map((d) => (
            <li key={d.id}>
              <Link to={`/drills/${d.id}`} className={s.cardLink}>
                <Card className={s.cardInner}>
                  <h2>{d.name}</h2>
                  <p>{d.objective}</p>
                  <div className={s.badges}>
                    <Badge color={SKILL_COLORS[d.skillLevel]}>{SKILL_LABELS[d.skillLevel]}</Badge>
                    {d.styles.map((st) => (
                      <Badge key={st}>{STYLE_LABELS[st]}</Badge>
                    ))}
                    {d.topics.slice(0, 2).map((t) => (
                      <Badge key={t} color="var(--text-muted)">
                        {TOPIC_LABELS[t]}
                      </Badge>
                    ))}
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
