import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import s from "./Tabs.module.css";

export interface TabItem {
  id: string;
  label: ReactNode;
  /** Rendered only while the tab is selected. */
  content: ReactNode;
}

/** Index of the tab to move to for a key press, or null when the key isn't a tab-navigation key. */
export function nextTabIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (current + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/**
 * Accessible tabs (WAI-ARIA tabs pattern, automatic activation): roving tabindex, arrow keys /
 * Home / End move and select, aria-selected on the active tab. Controlled when `value` is given.
 */
export function Tabs({
  items,
  label,
  value,
  defaultValue,
  onChange,
}: {
  items: TabItem[];
  /** Accessible name of the tab list. */
  label: string;
  value?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
}) {
  const baseId = useId();
  const [inner, setInner] = useState(defaultValue ?? items[0]?.id ?? "");
  const selected = value ?? inner;
  const activeIndex = Math.max(
    0,
    items.findIndex((t) => t.id === selected),
  );
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (index: number, focus: boolean) => {
    const item = items[index];
    if (!item) return;
    if (value === undefined) setInner(item.id);
    onChange?.(item.id);
    if (focus) tabRefs.current[index]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = nextTabIndex(e.key, activeIndex, items.length);
    if (next == null) return;
    e.preventDefault();
    // Stop the player's frame-step shortcuts from also reacting to the arrow key.
    e.stopPropagation();
    select(next, true);
  };

  const active = items[activeIndex];
  return (
    <div className={s.tabs}>
      <div role="tablist" aria-label={label} className={s.tablist}>
        {items.map((t, i) => {
          const isActive = i === activeIndex;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${t.id}`}
              aria-selected={isActive}
              aria-controls={`${baseId}-panel-${t.id}`}
              tabIndex={isActive ? 0 : -1}
              className={s.tab}
              onClick={() => select(i, false)}
              onKeyDown={onKeyDown}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {active && (
        <div role="tabpanel" id={`${baseId}-panel-${active.id}`} aria-labelledby={`${baseId}-tab-${active.id}`} tabIndex={0} className={s.panel}>
          {active.content}
        </div>
      )}
    </div>
  );
}
