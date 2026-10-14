import type { ThrowStyle } from "../../../core/pose/types";

/**
 * The throwing style a live session coaches. It is the drill's own style when the drill has only
 * one, so a forehand drill never uses a backhand plant leg. Otherwise it is the player's default
 * from Settings when the drill covers it, or the drill's first style when it doesn't.
 */
export function sessionStyle(drillStyles: readonly ThrowStyle[], defaultStyle: ThrowStyle): ThrowStyle {
  if (drillStyles.includes(defaultStyle)) return defaultStyle;
  return drillStyles[0] ?? defaultStyle;
}
