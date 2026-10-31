import { useId } from "react";
import type { CsvTable } from "../../../core/csv";
import { Button } from "../../../ui/components";
import { FIELD_LABELS, mappingIsUsable, THROW_FIELDS, type ColumnMapping, type DistanceUnit, type SpeedUnit, type ThrowField } from "../lib/csvImport";
import s from "../throws.module.css";

const NONE = "";

/**
 * "Which column is which?" for a CSV that isn't recognised as a TechDisc export. One drop-down
 * per field, pre-filled with a guess from the column names, each option showing the first row's
 * value so the user can tell columns apart.
 */
export function MappingStep(props: {
  fileName: string;
  table: CsvTable;
  mapping: ColumnMapping;
  onChange: (m: ColumnMapping) => void;
  onContinue: () => void;
  onCancel: () => void;
}) {
  const { table, mapping } = props;
  const baseId = useId();
  const sample = table.rows[0]?.cells ?? [];
  const usable = mappingIsUsable(mapping);

  const setColumn = (field: ThrowField, value: string) =>
    props.onChange({ ...mapping, columns: { ...mapping.columns, [field]: value === NONE ? null : Number(value) } });

  return (
    <div className={s.stack}>
      <h3 className={s.flush}>Which column is which?</h3>
      <p className={s.flush}>
        “{props.fileName}” isn&apos;t a format this app knows, so please match its columns. We guessed from the column
        names; check each one. Only <strong>when</strong> and at least one number are needed.
      </p>
      <div className={s.mappingGrid}>
        {THROW_FIELDS.map((field) => {
          const id = `${baseId}-${field}`;
          const current = mapping.columns[field];
          return (
            <div key={field} className={s.mappingField}>
              <label htmlFor={id}>{FIELD_LABELS[field]}</label>
              <select id={id} className={s.select} value={current === null ? NONE : String(current)} onChange={(e) => setColumn(field, e.target.value)}>
                <option value={NONE}>— not in this file —</option>
                {table.header.map((h, i) => (
                  <option key={i} value={String(i)}>
                    {h.trim() || `Column ${i + 1}`}
                    {sample[i]?.trim() ? ` (e.g. ${sample[i]!.trim().slice(0, 24)})` : ""}
                  </option>
                ))}
              </select>
              {field === "speed" && current !== null && (
                <UnitSelect<SpeedUnit>
                  label="Speed is in"
                  value={mapping.speedUnit}
                  options={[
                    ["mph", "mph"],
                    ["kmh", "km/h"],
                  ]}
                  onChange={(speedUnit) => props.onChange({ ...mapping, speedUnit })}
                />
              )}
              {field === "distance" && current !== null && (
                <UnitSelect<DistanceUnit>
                  label="Distance is in"
                  value={mapping.distanceUnit}
                  options={[
                    ["ft", "feet"],
                    ["m", "metres"],
                  ]}
                  onChange={(distanceUnit) => props.onChange({ ...mapping, distanceUnit })}
                />
              )}
            </div>
          );
        })}
      </div>
      <p className={s.hint}>
        Dates like 5/7/2026 are read as month/day/year. A plain number in the “when” column is read as a Unix time
        (seconds since 1970).
      </p>
      <div className={s.row}>
        <Button variant="primary" onClick={props.onContinue} disabled={!usable}>
          Check these columns
        </Button>
        <Button onClick={props.onCancel}>Cancel</Button>
        {!usable && <span className={s.hint}>Pick the “when” column and at least one number column.</span>}
      </div>
    </div>
  );
}

function UnitSelect<T extends string>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <span className={s.unitRow}>
      <label htmlFor={id}>{props.label}</label>
      <select id={id} className={s.select} value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </span>
  );
}
