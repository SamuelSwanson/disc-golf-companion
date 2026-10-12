import { useMemo, useReducer } from "react";
import type { ThrowEventType } from "../../../core/events/types";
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
    }),
    [],
  );
  return { state, dispatch, actions };
}

export type AnalysisActions = ReturnType<typeof useAnalysis>["actions"];
