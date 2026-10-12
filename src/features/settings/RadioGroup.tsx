import { useId, type ReactNode } from "react";
import s from "./SettingsPage.module.css";

export interface RadioOption<T extends string> {
  value: T;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

/** Accessible radio group: a <fieldset> with a <legend>, one native radio per option. */
export function RadioGroup<T extends string>({
  legend,
  value,
  options,
  onChange,
  stacked = false,
  name,
}: {
  legend: ReactNode;
  value: T;
  options: RadioOption<T>[];
  onChange: (value: T) => void;
  stacked?: boolean;
  name?: string;
}) {
  const autoName = useId();
  const groupName = name ?? autoName;
  return (
    <fieldset className={s.fieldset}>
      <legend>{legend}</legend>
      <div className={[s.choices, stacked && s.stack].filter(Boolean).join(" ")}>
        {options.map((o) => (
          <label key={o.value} className={s.choice}>
            <input
              type="radio"
              name={groupName}
              value={o.value}
              checked={value === o.value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
            />
            <span className={s.choiceBlock}>
              <span>{o.label}</span>
              {o.hint && <span className={s.choiceHint}>{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
