import { useMemo, useReducer } from "react";
import type { KeyLabelEvent, ThrowEventType } from "../../../core/events/types";
import type { ReferenceInfo } from "../../../data/types";
import type { ThrowSetup } from "../../../core/pose/types";
import { analysisReducer, DEFAULT_SETUP, initialAnalysisState } from "../lib/analysisState";

/** Analysis state + bound actions. Derived results are recomputed by the reducer. */
export function useAnalysis(initialSetup: ThrowSetup = DEFAULT_SETUP) {
  const [state, dispatch] = useReducer(analysisReducer, initialSetup, initialAnalysisState);
  const actions = useMemo(
    () => ({
      setEventFrame: (eventType: ThrowEventType, frame: number) => dispatch({ type: "setEventFrame", eventType, frame }),
      clearEvent: (eventType: ThrowEventType) => dispatch({ type: "clearEvent", eventType }),
      resetEvent: (eventType: ThrowEventType) => dispatch({ type: "resetEvent", eventType }),
      setSetup: (setup: Partial<ThrowSetup>) => dispatch({ type: "setSetup", setup }),
      setFps: (fps: number) => dispatch({ type: "setFps", fps }),
      /** "Filmed at" fps; null = same as the file (not slow motion). */
      setCaptureFps: (captureFps: number | null) => dispatch({ type: "setCaptureFps", captureFps }),
      setReference: (patch: Partial<Omit<ReferenceInfo, "labels">>) => dispatch({ type: "setReference", patch }),
      confirmLabel: (eventType: KeyLabelEvent, frame: number) => dispatch({ type: "confirmLabel", eventType, frame, confirmedAt: new Date().toISOString() }),
      unconfirmLabel: (eventType: KeyLabelEvent) => dispatch({ type: "unconfirmLabel", eventType }),
    }),
    [],
  );
  return { state, dispatch, actions };
}

export type AnalysisActions = ReturnType<typeof useAnalysis>["actions"];
