import { Link } from "react-router";
import { Icon, type IconName } from "../../ui/icons";
import { ThemeSwitch } from "../../ui/ThemeToggle";
import s from "./me.module.css";

interface Item {
  to: string;
  label: string;
  icon: IconName;
  hint: string;
}

/** Everything that isn't Today or Progress, so the phone tab bar can stay at three tabs. */
export const ME_GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Practice",
    items: [
      { to: "/session", label: "Guided Session", icon: "session", hint: "The throw test, drills and a retest, hands-free" },
      { to: "/net", label: "Net accuracy", icon: "target", hint: "Aim at a square on a practice net, or play the game" },
      { to: "/drills", label: "Drills", icon: "drills", hint: "Every drill, with how to do it" },
      { to: "/live", label: "Live Coach", icon: "live", hint: "One drill, coached live by voice" },
    ],
  },
  {
    title: "Your throws",
    items: [
      { to: "/analyze", label: "Video Analysis", icon: "analyze", hint: "Analyse a filmed throw" },
      { to: "/compare", label: "Compare", icon: "compare", hint: "Two throws side by side" },
      { to: "/throws", label: "Throws", icon: "throws", hint: "Speed and spin, e.g. from TechDisc" },
    ],
  },
  {
    title: "More",
    items: [
      { to: "/resources", label: "Resources", icon: "resources", hint: "Coaches and videos worth watching" },
      { to: "/settings", label: "Settings & data", icon: "settings", hint: "Preferences, backup and import" },
    ],
  },
  {
    title: "Lab",
    items: [
      { to: "/training", label: "Training", icon: "training", hint: "Label throws to improve the app" },
      { to: "/accuracy", label: "Labels & Accuracy", icon: "accuracy", hint: "How well the app finds each moment" },
    ],
  },
];

/** Route: /me — settings and the other tools, grouped. */
export default function MePage() {
  return (
    <div className={s.page}>
      <h1>Me</h1>
      {ME_GROUPS.map((g) => (
        <section key={g.title} aria-labelledby={`me-${g.title}`}>
          <h2 id={`me-${g.title}`} className={s.groupTitle}>
            {g.title}
          </h2>
          <ul className={s.list}>
            {g.items.map((it) => (
              <li key={it.to}>
                <Link to={it.to} className={s.row}>
                  <Icon name={it.icon} />
                  <span className={s.text}>
                    <span className={s.label}>{it.label}</span>
                    <span className={s.hint}>{it.hint}</span>
                  </span>
                  <Icon name="chevron" size={18} className={s.chevron} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section aria-labelledby="me-theme">
        <h2 id="me-theme" className={s.groupTitle}>
          Theme
        </h2>
        <ThemeSwitch />
      </section>
    </div>
  );
}
