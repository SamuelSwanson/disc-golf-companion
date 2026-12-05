import { useId, useState } from "react";
import { Link, matchPath, NavLink, Outlet, useLocation } from "react-router";
import { BrandMark, Icon, type IconName } from "../ui/icons";
import { ThemeSwitch, ThemeToggle } from "../ui/ThemeToggle";
import s from "./AppLayout.module.css";

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
}

/** Under "Tools" in the sidebar. On phones they live on the Me page instead. */
const TOOLS: NavItem[] = [
  { to: "/session", label: "Guided Session", icon: "session" },
  { to: "/net", label: "Net accuracy", icon: "target" },
  { to: "/drills", label: "Drills", icon: "drills" },
  { to: "/live", label: "Live Coach", icon: "live" },
  { to: "/analyze", label: "Video Analysis", icon: "analyze" },
  { to: "/compare", label: "Compare", icon: "compare" },
  { to: "/throws", label: "Throws", icon: "throws" },
  { to: "/resources", label: "Resources", icon: "resources" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

/** The owner's tools for improving the app. Folded away under "Lab" unless one is open. */
const LAB: NavItem[] = [
  { to: "/training", label: "Training", icon: "training" },
  { to: "/accuracy", label: "Labels & Accuracy", icon: "accuracy" },
];

/**
 * Always visible: the top of the sidebar on wide screens, the bottom tab bar on phones. Kept to
 * three for the beta (one main action per screen): Today, Progress, and Me for everything else.
 */
const PRIMARY: (NavItem & { also?: NavItem[] })[] = [
  { to: "/", label: "Today", icon: "today", end: true },
  { to: "/progress", label: "Progress", icon: "progress" },
  // On phones, Me also lights up on the pages it leads to.
  { to: "/me", label: "Me", icon: "me", also: [...TOOLS, ...LAB] },
];

const PRIVACY = "Runs on your device. Videos are never uploaded.";

function NavList({ items, className }: { items: (NavItem & { also?: NavItem[] })[]; className?: string }) {
  const { pathname } = useLocation();
  return (
    <ul className={className}>
      {items.map((n) => {
        const under = !!n.also?.some((a) => matchPath({ path: a.to, end: false }, pathname));
        return (
          <li key={n.to}>
            <NavLink to={n.to} end={n.end} className={({ isActive }) => (isActive ? s.active : under ? s.activeOnPhone : undefined)}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

export function AppLayout() {
  const { pathname } = useLocation();
  const inLab = LAB.some((n) => matchPath({ path: n.to, end: false }, pathname));
  const [labOpen, setLabOpen] = useState(false);
  const showLab = labOpen || inLab;
  const labId = useId();

  return (
    <div className={s.shell}>
      <a href="#main" className={s.skip}>
        Skip to content
      </a>

      {/* Phone top bar: brand and theme. Everything else is under Me in the tab bar. */}
      <header className={s.topbar}>
        <Link to="/" className={s.brand}>
          <BrandMark size={30} />
          <span>Disc Golf Companion</span>
        </Link>
        <div className={s.topActions}>
          <ThemeToggle />
        </div>
      </header>

      <div className={s.sidebar}>
        <Link to="/" className={`${s.brand} ${s.sidebarBrand}`}>
          <BrandMark size={34} />
          <span>Disc Golf Companion</span>
        </Link>
        <nav className={s.nav} aria-label="Main">
          <NavList items={PRIMARY} className={s.primary} />
          <div className={s.secondary}>
            <p className={s.groupLabel}>Tools</p>
            <NavList items={TOOLS} className={s.list} />
            <button type="button" className={s.groupToggle} aria-expanded={showLab} aria-controls={labId} onClick={() => setLabOpen(!showLab)}>
              <span>Lab</span>
              <Icon name="chevron" size={16} className={s.chevron} />
            </button>
            <div id={labId} hidden={!showLab}>
              <NavList items={LAB} className={s.list} />
            </div>
          </div>
        </nav>
        <div className={s.sidebarFoot}>
          <ThemeSwitch />
          <p className={s.privacy}>{PRIVACY}</p>
        </div>
      </div>

      <main id="main" className={s.main}>
        <Outlet />
      </main>
    </div>
  );
}
