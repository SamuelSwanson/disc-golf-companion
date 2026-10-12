import type { SkillLevel } from "../../content/schema";
import type { ThrowStyle } from "../../core/pose/types";

export const SKILL_LABELS: Record<SkillLevel, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" };
export const SKILL_COLORS: Record<SkillLevel, string> = { beginner: "var(--q-high)", intermediate: "var(--info)", advanced: "var(--ev-manual)" };
export const STYLE_LABELS: Record<ThrowStyle, string> = { backhand: "Backhand", forehand: "Forehand" };
export const TECHDISC_LABELS: Record<string, string> = {
  speed: "Speed",
  spin: "Spin",
  nose: "Nose angle",
  launch: "Launch angle",
  hyzer: "Hyzer angle",
  wobble: "Wobble",
};
