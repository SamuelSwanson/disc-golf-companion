import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Quality } from "../core/measurements/types";
import type { InterpretationConfidence } from "../core/coaching/types";
import s from "./components.module.css";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "danger";
  size?: "normal" | "small";
};

export function Button({ variant = "default", size = "normal", className, ...rest }: ButtonProps) {
  const cls = [s.button, variant === "primary" && s.primary, variant === "danger" && s.danger, size === "small" && s.small, className]
    .filter(Boolean)
    .join(" ");
  return <button type="button" className={cls} {...rest} />;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={[s.card, className].filter(Boolean).join(" ")}>{children}</section>;
}

export function Badge({ children, color, title }: { children: ReactNode; color?: string; title?: string }) {
  return (
    <span className={s.badge} style={{ color }} title={title}>
      {children}
    </span>
  );
}

const QUALITY_TEXT: Record<Quality, string> = {
  high: "High confidence",
  moderate: "Moderate confidence",
  low: "Low confidence",
  insufficient: "Insufficient evidence",
};

/** Measurement-quality indicator. Always pairs colour with text (never colour alone). */
export function QualityBadge({ quality, reasons }: { quality: Quality; reasons?: string[] }) {
  return (
    <span className={s.badge} style={{ color: `var(--q-${quality})` }} title={reasons?.join("\n")}>
      <span className={s.dot} aria-hidden />
      {QUALITY_TEXT[quality]}
    </span>
  );
}

const INTERP_TEXT: Record<InterpretationConfidence, { text: string; color: string }> = {
  supported: { text: "Supported by your data", color: "var(--q-high)" },
  possible: { text: "Possible interpretation", color: "var(--q-moderate)" },
  "insufficient-evidence": { text: "Insufficient evidence", color: "var(--q-insufficient)" },
};

/** Coaching-interpretation confidence. Deliberately distinct wording from QualityBadge. */
export function InterpretationBadge({ confidence }: { confidence: InterpretationConfidence }) {
  const { text, color } = INTERP_TEXT[confidence];
  return (
    <span className={s.badge} style={{ color }}>
      {text}
    </span>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" | "error" }) {
  return (
    <div className={[s.notice, tone === "warning" && s.warning, tone === "error" && s.error].filter(Boolean).join(" ")} role={tone === "error" ? "alert" : undefined}>
      {children}
    </div>
  );
}
