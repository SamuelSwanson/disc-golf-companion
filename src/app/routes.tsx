import { createBrowserRouter } from "react-router";
import { AppLayout } from "./AppLayout";
import { RouteError } from "./RouteError";

/**
 * Each feature owns its page component. Pages are lazy-loaded so the heavy video
 * analysis code is only downloaded when that page is opened.
 */
export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, lazy: async () => ({ Component: (await import("../features/dashboard/DashboardPage")).default }) },
      { path: "analyze", lazy: async () => ({ Component: (await import("../features/video-analysis/AnalyzePage")).default }) },
      { path: "analyze/:id", lazy: async () => ({ Component: (await import("../features/video-analysis/AnalysisDetailPage")).default }) },
      { path: "training", lazy: async () => ({ Component: (await import("../features/training/TrainingPage")).default }) },
      { path: "accuracy", lazy: async () => ({ Component: (await import("../features/accuracy/AccuracyPage")).default }) },
      { path: "compare", lazy: async () => ({ Component: (await import("../features/video-analysis/ComparePage")).default }) },
      { path: "drills", lazy: async () => ({ Component: (await import("../features/drills/DrillsPage")).default }) },
      { path: "drills/:id", lazy: async () => ({ Component: (await import("../features/drills/DrillDetailPage")).default }) },
      { path: "session", lazy: async () => ({ Component: (await import("../features/session/SessionPage")).default }) },
      { path: "day", lazy: async () => ({ Component: (await import("../features/plan/DayPage")).default }) },
      { path: "net", lazy: async () => ({ Component: (await import("../features/net/NetPage")).default }) },
      { path: "live", lazy: async () => ({ Component: (await import("../features/live-coach/LiveCoachPage")).default }) },
      { path: "live/:id", lazy: async () => ({ Component: (await import("../features/live-coach/LiveSessionPage")).default }) },
      { path: "throws", lazy: async () => ({ Component: (await import("../features/throws/ThrowsPage")).default }) },
      { path: "resources", lazy: async () => ({ Component: (await import("../features/resources/ResourcesPage")).default }) },
      { path: "progress", lazy: async () => ({ Component: (await import("../features/progress/ProgressPage")).default }) },
      { path: "me", lazy: async () => ({ Component: (await import("../features/me/MePage")).default }) },
      { path: "settings", lazy: async () => ({ Component: (await import("../features/settings/SettingsPage")).default }) },
      { path: "*", lazy: async () => ({ Component: (await import("./NotFound")).default }) },
    ],
  },
], {
  // Matches Vite's base path so links work when the site is hosted under a sub-path (GitHub Pages).
  basename: import.meta.env.BASE_URL.replace(/\/$/, "") || "/",
});
