import { useMemo, useState } from "react";
import { Link } from "react-router";
import { ALL_DRILLS } from "../../content/drills";
import {
  DRILL_STAGES,
  DRILL_STAGE_HINTS,
  DRILL_STAGE_LABELS,
  drillGear,
  GEAR,
  GEAR_LABELS,
  isWorkout,
  SKILL_LEVELS,
  TOPICS,
  TOPIC_LABELS,
  type Drill,
  type DrillStage,
  type Gear,
  type SkillLevel,
  type Topic,
} from "../../content/schema";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../../core/measurements/catalog";
import type { ThrowStyle } from "../../core/pose/types";
import { Badge, Button, Card, Notice } from "../../ui/components";
import { Tabs } from "../../ui/Tabs";
import { EMPTY_FILTERS, filterDrills, groupByStage, groupByThrow, groupWorkoutsByGear, type DrillFilters, type ThrowGroup } from "./filterDrills";
import { SKILL_COLORS, SKILL_LABELS, STYLE_LABELS } from "./labels";
import { StageBadge } from "./StageBadge";
import s from "./drills.module.css";

const MEASUREMENT_OPTIONS = [...new Set(ALL_DRILLS.flatMap((d) => d.relatedMeasurementIds))]
  .map((id: MeasurementId) => ({ id, label: MEASUREMENT_CATALOG[id].label }))
  .sort((a, b) => a.label.localeCompare(b.label));

const TOPIC_OPTIONS = TOPICS.filter((t) => ALL_DRILLS.some((d) => d.topics.includes(t)));
const GEAR_OPTIONS = GEAR.filter((g) => ALL_DRILLS.some((d) => drillGear(d).includes(g)));

const THROW_GROUPS: Record<ThrowGroup, { title: string; hint: string }> = {
  backhand: {
    title: "Backhand",
    hint: "Closer to a one-handed tennis backhand or a baseball swing: the front leg drives the turn and the shoulders stay a little behind the hips into the pull.",
  },
  forehand: {
    title: "Forehand",
    hint: "Closer to a baseball pitch: stride onto a front foot pointing at the target, hips then trunk, the elbow leads and the forearm whips through.",
  },
  both: { title: "Both throws", hint: "Plant, balance, posture and hips-first sequencing that every throw shares." },
};

type Heading = "h2" | "h3";

function DrillCard({ drill: d, heading: H }: { drill: Drill; heading: Heading }) {
  return (
    <Link to={`/drills/${d.id}`} className={s.cardLink}>
      <Card className={s.cardInner}>
        <H>{d.name}</H>
        <p>{d.objective}</p>
        <div className={s.badges}>
          <Badge color={SKILL_COLORS[d.skillLevel]}>{SKILL_LABELS[d.skillLevel]}</Badge>
          <StageBadge stage={d.stage} />
          {d.styles.map((st) => (
            <Badge key={st}>{STYLE_LABELS[st]}</Badge>
          ))}
          {isWorkout(d) && <Badge color="var(--accent-strong)">Workout</Badge>}
          {drillGear(d)
            .filter((g) => g !== "none")
            .map((g) => (
              <Badge key={g} color="var(--text-muted)">
                {GEAR_LABELS[g]}
              </Badge>
            ))}
          {d.topics.slice(0, 2).map((t) => (
            <Badge key={t} color="var(--text-muted)">
              {TOPIC_LABELS[t]}
            </Badge>
          ))}
        </div>
      </Card>
    </Link>
  );
}

function DrillGrid({ drills, heading = "h2" }: { drills: Drill[]; heading?: Heading }) {
  return (
    <ul className={s.grid}>
      {drills.map((d) => (
        <li key={d.id}>
          <DrillCard drill={d} heading={heading} />
        </li>
      ))}
    </ul>
  );
}

/** Drills grouped by footwork stage, top to bottom: no throw → standstill → one step → run-up. */
function Progression({ drills }: { drills: Drill[] }) {
  return (
    <div className={s.progression}>
      <p className={s.intro}>
        Start at the top. Move down a stage when the drill feels easy and the coach stops correcting you. Setting up the phone? See{" "}
        <Link to="/drills/filming-setup">Film a Good Analysis Clip</Link>.
      </p>
      <ol className={s.stages}>
        {groupByStage(drills).map(({ stage, drills: inStage }, i) => (
          <li key={stage} className={s.stage}>
            <h2>
              <span className={s.stageNumber} aria-hidden>
                {i + 1}
              </span>{" "}
              {DRILL_STAGE_LABELS[stage]}
            </h2>
            <p className={s.stageHint}>{DRILL_STAGE_HINTS[stage]}</p>
            {inStage.length ? <DrillGrid drills={inStage} heading="h3" /> : <p className="muted">No drills at this stage match your filters.</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Technique drills by throw type: backhand, forehand, both. */
function ByThrow({ drills }: { drills: Drill[] }) {
  return (
    <div className={s.progression}>
      {groupByThrow(drills).map(({ group, drills: inGroup }) => (
        <section key={group} className={s.stage} aria-labelledby={`throw-${group}`}>
          <h2 id={`throw-${group}`}>{THROW_GROUPS[group].title}</h2>
          <p className={s.stageHint}>{THROW_GROUPS[group].hint}</p>
          {inGroup.length ? <DrillGrid drills={inGroup} heading="h3" /> : <p className="muted">No drills here match your filters.</p>}
        </section>
      ))}
    </div>
  );
}

/** Workouts for the body that throwing uses, grouped by the gear they need. */
function Workouts({ drills }: { drills: Drill[] }) {
  const groups = groupWorkoutsByGear(drills);
  return (
    <div className={s.progression}>
      <p className={s.intro}>
        Strength, balance and mobility for the legs and trunk that throwing uses. Most need no equipment. Gear-based workouts (bands, dumbbells,
        kettlebells, a box, a medicine ball, a barbell) will follow your equipment profile later.
      </p>
      {groups.length === 0 && <p className="muted">No workouts match your filters.</p>}
      {groups.map(({ gear, drills: inGroup }) => (
        <section key={gear} className={s.stage} aria-labelledby={`gear-${gear}`}>
          <h2 id={`gear-${gear}`}>{GEAR_LABELS[gear]}</h2>
          <DrillGrid drills={inGroup} heading="h3" />
        </section>
      ))}
    </div>
  );
}

export default function DrillsPage() {
  const [filters, setFilters] = useState<DrillFilters>(EMPTY_FILTERS);
  const results = useMemo(() => filterDrills(ALL_DRILLS, filters), [filters]);
  const set = <K extends keyof DrillFilters>(k: K, v: DrillFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const active = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);
  const empty = <Notice>No drills match these filters. Try clearing one.</Notice>;

  return (
    <div className={s.page}>
      <h1>Drills</h1>
      <p className={s.intro}>
        Practice drills written for this app, by throw: backhand drills borrow from the tennis backhand and baseball swing, forehand drills from
        pitching. Workouts build the body that throwing uses. Each drill lists what to watch for and how to check progress. Start with one at a
        time.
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
          Stage
          <select value={filters.stage} onChange={(e) => set("stage", e.target.value as DrillStage | "")}>
            <option value="">All stages</option>
            {DRILL_STAGES.map((st) => (
              <option key={st} value={st}>
                {DRILL_STAGE_LABELS[st]}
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
          Equipment
          <select value={filters.gear} onChange={(e) => set("gear", e.target.value as Gear | "")}>
            <option value="">Any</option>
            {GEAR_OPTIONS.map((g) => (
              <option key={g} value={g}>
                {g === "none" ? "No equipment needed" : GEAR_LABELS[g]}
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

      <Tabs
        label="How to show the drills"
        items={[
          { id: "by-throw", label: "By throw", content: results.length === 0 ? empty : <ByThrow drills={results} /> },
          { id: "workouts", label: "Workouts", content: results.length === 0 ? empty : <Workouts drills={results} /> },
          { id: "progression", label: "Progression", content: results.length === 0 ? empty : <Progression drills={results} /> },
          { id: "all", label: "All drills", content: results.length === 0 ? empty : <DrillGrid drills={results} /> },
        ]}
      />
    </div>
  );
}
