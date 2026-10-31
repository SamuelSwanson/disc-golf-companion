import { Icon, type IconName } from "./icons";
import { THEME_LABEL, useThemePref, type ThemePref } from "./theme";
import s from "./ThemeToggle.module.css";

const ORDER: ThemePref[] = ["system", "light", "dark"];
const ICON: Record<ThemePref, IconName> = { system: "system", light: "sun", dark: "moon" };
const NEXT: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };

/** Compact icon button: each tap moves System → Light → Dark → System. */
export function ThemeToggle({ className }: { className?: string }) {
  const [pref, setPref] = useThemePref();
  const next = NEXT[pref];
  const label = `Theme: ${THEME_LABEL[pref]}. Switch to ${THEME_LABEL[next]}`;
  return (
    <button type="button" className={[s.iconButton, className].filter(Boolean).join(" ")} onClick={() => setPref(next)} aria-label={label} title={label}>
      <Icon name={ICON[pref]} size={20} />
    </button>
  );
}

/** Three small buttons side by side (System / Light / Dark), for the desktop sidebar. */
export function ThemeSwitch({ className }: { className?: string }) {
  const [pref, setPref] = useThemePref();
  return (
    <div className={[s.switch, className].filter(Boolean).join(" ")} role="group" aria-label="Theme">
      {ORDER.map((p) => (
        <button key={p} type="button" className={s.option} aria-pressed={pref === p} onClick={() => setPref(p)} title={THEME_LABEL[p]}>
          <Icon name={ICON[p]} size={16} />
          <span>{THEME_LABEL[p]}</span>
        </button>
      ))}
    </div>
  );
}
