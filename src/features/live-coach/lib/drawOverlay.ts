/**
 * Canvas drawing for the live overlay: a thin skeleton, the angle arc on the joint with a small
 * number, and the centring arrow during setup. Browser-only. Status and text are HTML (the glow
 * and the bar in LiveSessionPage), never drawn over the body.
 */
import { MIN_RELIABLE_VISIBILITY, POSE_CONNECTIONS, type Landmark } from "../../../core/pose/types";
import type { CheckStatus } from "../../../core/live";
import { arcGeometry, toScreen } from "./overlayMath";

export const STATUS_COLOR: Record<CheckStatus, string> = {
  pass: "#2dd4bf",
  warn: "#f59e0b",
  fail: "#ef4444",
  unknown: "#9ca3af",
};

export interface OverlayOptions {
  mirror: boolean;
  arc?: { points: [number, number, number]; status: CheckStatus; text: string } | null;
  /** Raw-image x direction to point at (centring help), or null. */
  arrow?: 1 | -1 | null;
  /** Angle number size and arc radius in CSS pixels (from overlayLayout). */
  arcPx?: number;
  arcRadiusPx?: number;
  /** Draw the skeleton (off in minimal mode: border + arc only). */
  skeleton?: boolean;
}

export function drawOverlay(canvas: HTMLCanvasElement, l: Landmark[] | null, o: OverlayOptions): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext("2d");
  if (!g) return;
  g.clearRect(0, 0, w, h);
  const unit = Math.max(2, Math.min(w, h) / 120);

  if (l) {
    const css = dpr;
    const ok = (i: number) => (l[i]?.visibility ?? 0) >= MIN_RELIABLE_VISIBILITY;
    const P = (i: number) => toScreen(l[i]!, w, h, o.mirror);
    g.lineCap = "round";
    for (const pass of o.skeleton === false ? [] : [0, 1]) {
      g.strokeStyle = pass === 0 ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.85)";
      g.lineWidth = pass === 0 ? unit * 1.4 : unit * 0.7;
      g.beginPath();
      for (const [a, b] of POSE_CONNECTIONS) {
        if (!ok(a) || !ok(b)) continue;
        const pa = P(a), pb = P(b);
        g.moveTo(pa.x, pa.y);
        g.lineTo(pb.x, pb.y);
      }
      g.stroke();
    }

    if (o.arc && o.arc.points.every(ok)) {
      const [a, v, b] = o.arc.points;
      const fontPx = Math.round((o.arcPx ?? unit * 6) * css);
      const geo = arcGeometry(P(a), P(v), P(b), (o.arcRadiusPx ?? unit * 7) * css, fontPx * 1.1);
      const color = STATUS_COLOR[o.arc.status];
      g.lineWidth = unit * 2.5;
      g.strokeStyle = "rgba(0,0,0,0.7)";
      g.beginPath();
      g.arc(geo.cx, geo.cy, geo.r, geo.start, geo.end, geo.anticlockwise);
      g.stroke();
      g.lineWidth = unit * 1.6;
      g.strokeStyle = color;
      g.beginPath();
      g.arc(geo.cx, geo.cy, geo.r, geo.start, geo.end, geo.anticlockwise);
      g.stroke();
      for (const i of [a, b]) {
        const p = P(i);
        g.beginPath();
        g.moveTo(geo.cx, geo.cy);
        g.lineTo(p.x, p.y);
        g.stroke();
      }
      g.font = `800 ${fontPx}px system-ui, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = Math.max(2, fontPx / 6);
      g.strokeStyle = "rgba(0,0,0,0.85)";
      g.strokeText(o.arc.text, geo.label.x, geo.label.y);
      g.fillStyle = color;
      g.fillText(o.arc.text, geo.label.x, geo.label.y);
    }
  }

  if (o.arrow) {
    const dir = (o.mirror ? -o.arrow : o.arrow) as 1 | -1;
    const cx = w / 2, cy = h / 2, len = w * 0.18;
    g.strokeStyle = "#facc15";
    g.fillStyle = "#facc15";
    g.lineWidth = unit * 3;
    g.beginPath();
    g.moveTo(cx - (dir * len) / 2, cy);
    g.lineTo(cx + (dir * len) / 2, cy);
    g.stroke();
    g.beginPath();
    g.moveTo(cx + (dir * len) / 2 + dir * unit * 6, cy);
    g.lineTo(cx + (dir * len) / 2 - dir * unit * 2, cy - unit * 6);
    g.lineTo(cx + (dir * len) / 2 - dir * unit * 2, cy + unit * 6);
    g.closePath();
    g.fill();
  }
}
