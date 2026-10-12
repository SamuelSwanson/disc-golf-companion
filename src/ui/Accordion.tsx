import { useId, useState, type ReactNode } from "react";
import s from "./Accordion.module.css";

/** A list of collapsible sections. */
export function Accordion({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className={s.accordion} role={label ? "group" : undefined} aria-label={label}>
      {children}
    </div>
  );
}

/**
 * One collapsible section: a full-width header button (aria-expanded / aria-controls) and a
 * region that is only rendered while open. Controlled when `open` is given.
 */
export function AccordionItem({
  title,
  children,
  defaultOpen = false,
  open,
  onOpenChange,
  className,
}: {
  /** Header content (phrasing content only — it sits inside a button). */
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const id = useId();
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = open ?? inner;
  const toggle = () => {
    if (open === undefined) setInner(!isOpen);
    onOpenChange?.(!isOpen);
  };
  return (
    <div className={[s.item, className].filter(Boolean).join(" ")} data-open={isOpen}>
      <button type="button" id={`${id}-h`} className={s.header} aria-expanded={isOpen} aria-controls={`${id}-p`} onClick={toggle}>
        <span className={s.chevron} aria-hidden>
          ▸
        </span>
        <span className={s.title}>{title}</span>
      </button>
      {isOpen && (
        <div id={`${id}-p`} role="region" aria-labelledby={`${id}-h`} className={s.body}>
          {children}
        </div>
      )}
    </div>
  );
}
