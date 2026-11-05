import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "../../ui/components";
import { startPlanFrom, type PlanSource } from "./lib/planRecord";

/**
 * "Make my 2-week plan": writes the plan from a finished throw test, saves it and goes to Today.
 * `getSession` builds the session's summary at the moment of the click (after any correction).
 */
export function MakePlanButton({
  getSession,
  label = "Make my 2-week plan",
  onMade,
  className,
}: {
  getSession: () => PlanSource | null;
  label?: string;
  className?: string;
  /** Instead of going to Today (for a button that is already on Today). */
  onMade?: () => void;
}) {
  const navigate = useNavigate();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const make = async () => {
    const session = getSession();
    if (!session) return;
    setState("busy");
    try {
      await startPlanFrom(session);
      if (onMade) onMade();
      else void navigate("/");
    } catch (e) {
      console.warn("[plan] couldn't save the plan", e);
      setState("failed");
    }
  };
  return (
    <>
      <Button variant="primary" className={className} onClick={() => void make()} disabled={state === "busy"}>
        {state === "busy" ? "Making your plan…" : label}
      </Button>
      {state === "failed" && (
        <span role="alert" className="muted">
          Couldn’t save the plan on this device. Try again; if it keeps failing, the browser may be blocking storage (a private window does).
        </span>
      )}
    </>
  );
}
