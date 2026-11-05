/**
 * What the screen shows around the camera, shared by the Guided Session (/session) and a plan day
 * (/day): what the camera is for before the browser asks, progress while it starts, a clear screen
 * when it can't start (each reason says what to do), and when it stops mid-session.
 */
import type { CameraErrorCode } from "../../../video/liveCamera";
import { isNativeApp } from "../../../platform/native";
import st from "./StartStatus.module.css";

export type StartError = { code: CameraErrorCode | "model"; message: string };

/** Plain words for why the session couldn't start, and what to do about it. */
export function startProblem(error: StartError): { title: string; text: string } {
  switch (error.code) {
    case "denied":
      return {
        title: "The camera is blocked",
        text: isNativeApp()
          ? "The coach needs the camera to see you. Allow it for this app in your phone's Settings, then try again."
          : "The coach needs the camera to see you. Tap the icon next to the web address, allow the camera for this site, then try again. On a phone, also check the browser is allowed to use the camera in the phone's Settings.",
      };
    case "insecure":
      return { title: "The camera can't be used here", text: "Browsers only allow the camera on a secure page. Open the app from its https:// address." };
    case "unsupported":
      return { title: "This browser can't use the camera", text: "Open the app in Chrome, Safari or Edge instead." };
    case "no-camera":
      return { title: "No camera found", text: "Check that this device has a camera and that it's switched on, then try again." };
    case "in-use":
      return { title: "The camera is busy", text: "Another app or tab may be using it. Close that, then try again." };
    case "model":
      return {
        title: "The coach didn't load",
        text: "It downloads once, the first time you start. Check your internet connection, then try again.",
      };
    default:
      return { title: "The camera didn't start", text: "Try again. If it keeps happening, reload the page." };
  }
}

/** Before the browser asks: what the camera (and, for spoken commands, the microphone) is used for. */
export function PermissionNote({ microphone = false }: { microphone?: boolean }) {
  return (
    <div className={st.note}>
      <CameraIcon />
      <p>
        <strong>Your browser will ask for the camera.</strong> The coach uses it to see how you move. The picture stays on this device: nothing is
        recorded or uploaded.
        {microphone && " Spoken commands also need the microphone."}
      </p>
    </div>
  );
}

/** The camera or the coach couldn't start: what happened, what to do, and one button. */
export function StartProblem({ error, onRetry }: { error: StartError; onRetry: () => void }) {
  const { title, text } = startProblem(error);
  return (
    <div className={st.problem} role="alert">
      <h2>{title}</h2>
      <p>{text}</p>
      <button type="button" className={st.primary} onClick={onRetry}>
        Try again
      </button>
      {error.message && <p className={st.detail}>Details: {error.message}</p>}
    </div>
  );
}

/** Starting: the camera, then the pose models. A moving bar so it never looks frozen. */
export function Starting({ step }: { step: "camera" | "models" | null }) {
  const models = step === "models";
  return (
    <div className={st.starting} role="status" aria-live="polite">
      <p className={st.startingTitle}>{models ? "Loading the coach…" : "Starting the camera…"}</p>
      <div className={st.busyBar} aria-hidden>
        <div />
      </div>
      <ol className={st.startSteps}>
        <li className={models ? st.done : st.now}>Camera</li>
        <li className={models ? st.now : undefined}>Coach{models ? " (the first time takes longer)" : ""}</li>
      </ol>
    </div>
  );
}

/** Scoring a throw (a few seconds): the same moving bar. */
export function BusyBar({ label }: { label: string }) {
  return (
    <div className={st.busyBar} role="progressbar" aria-label={label}>
      <div />
    </div>
  );
}

/** The camera stopped mid-session: everything waits until it's back. */
export function CameraLost({ onRestart }: { onRestart: () => void }) {
  return (
    <div className={st.problem} role="alert">
      <h2>The camera stopped</h2>
      <p>It may have been turned off, or taken by another app. Everything is paused where you were.</p>
      <button type="button" className={st.primary} onClick={onRestart}>
        Turn the camera back on
      </button>
    </div>
  );
}

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}
