import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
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

/** Always visible: the sidebar on wide screens, the bottom tab bar on phones. Keep it to five. */
const PRIMARY: NavItem[] = [
  { to: "/", label: "Home", icon: "home", end: true },
  { to: "/session", label: "Session", icon: "session" },
  { to: "/drills", label: "Drills", icon: "drills" },
  { to: "/throws", label: "Throws", icon: "throws" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

/** Under "More": in the sidebar, and in the More menu on phones. */
const MORE: NavItem[] = [
  { to: "/live", label: "Live Coach", icon: "live" },
  { to: "/analyze", label: "Video Analysis", icon: "analyze" },
  { to: "/compare", label: "Compare", icon: "compare" },
  { to: "/resources", label: "Resources", icon: "resources" },
];

/** The owner's tools for improving the app. Folded away under "Lab" unless one is open. */
const LAB: NavItem[] = [
  { to: "/training", label: "Training", icon: "training" },
  { to: "/accuracy", label: "Labels & Accuracy", icon: "accuracy" },
];

const PRIVACY = "Runs on your device. Videos are never uploaded.";

function NavList({ items, className, onNavigate }: { items: NavItem[]; className?: string; onNavigate?: () => void }) {
  return (
    <ul className={className}>
      {items.map((n) => (
        <li key={n.to}>
          <NavLink to={n.to} end={n.end} className={({ isActive }) => (isActive ? s.active : undefined)} onClick={onNavigate}>
            <Icon name={n.icon} />
            <span>{n.label}</span>
          </NavLink>
        </li>
      ))}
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

      {/* Phone top bar: brand, theme, and the "More" menu (the tab bar only has room for five). */}
      <header className={s.topbar}>
        <Link to="/" className={s.brand}>
          <BrandMark size={30} />
          <span>Disc Golf Companion</span>
        </Link>
        <div className={s.topActions}>
          <ThemeToggle />
          <MoreMenu />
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
            <p className={s.groupLabel}>More</p>
            <NavList items={MORE} className={s.list} />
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

/** Phones: a button in the top bar that drops down the pages that don't fit in the tab bar. */
function MoreMenu() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const current = [...MORE, ...LAB].some((n) => matchPath({ path: n.to, end: false }, pathname));

  // Move focus into the menu when it opens so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (open) panelRef.current?.querySelector("a")?.focus();
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close(true);
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={[s.moreButton, current && s.moreCurrent].filter(Boolean).join(" ")}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open ? "close" : "more"} size={20} />
        <span>More</span>
      </button>
      {open && <div className={s.backdrop} onClick={() => close(false)} aria-hidden />}
      <div id={panelId} ref={panelRef} className={s.sheet} hidden={!open} onKeyDown={onKeyDown}>
        {open && (
          <nav aria-label="More pages">
            <p className={s.groupLabel}>More</p>
            <NavList items={MORE} className={s.list} onNavigate={() => close(false)} />
            <p className={s.groupLabel}>Lab</p>
            <NavList items={LAB} className={s.list} onNavigate={() => close(false)} />
            <p className={s.privacy}>{PRIVACY}</p>
          </nav>
        )}
      </div>
    </>
  );
}
