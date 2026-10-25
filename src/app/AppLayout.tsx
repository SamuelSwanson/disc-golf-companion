import { NavLink, Outlet } from "react-router";
import s from "./AppLayout.module.css";

const NAV = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/session", label: "Guided Session" },
  { to: "/analyze", label: "Video Analysis" },
  { to: "/compare", label: "Compare" },
  { to: "/training", label: "Training" },
  { to: "/accuracy", label: "Labels & Accuracy" },
  { to: "/drills", label: "Drills" },
  { to: "/live", label: "Live Coach" },
  { to: "/resources", label: "Resources" },
  { to: "/settings", label: "Settings & Data" },
];

export function AppLayout() {
  return (
    <div className={s.shell}>
      <a href="#main" className={s.skip}>Skip to content</a>
      <nav className={s.nav} aria-label="Main">
        <div className={s.brand}>
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden>
            <ellipse cx="16" cy="16" rx="14" ry="6" fill="var(--accent)" />
          </svg>
          <span>Disc Golf Companion</span>
        </div>
        <ul>
          {NAV.map((n) => (
            <li key={n.to}>
              <NavLink to={n.to} end={n.end} className={({ isActive }) => (isActive ? s.active : undefined)}>
                {n.label}
              </NavLink>
            </li>
          ))}
        </ul>
        <p className={s.privacy}>Videos are analysed on this device and never uploaded.</p>
      </nav>
      <main id="main" className={s.main}>
        <Outlet />
      </main>
    </div>
  );
}
