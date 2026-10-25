// Minimal typing for the one Node global used here (avoids adding @types/node).
declare const process: { env: Record<string, string | undefined> };
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { configDefaults } from "vitest/config";

// BASE_PATH: set it to serve the app under a sub-path (e.g. "/disc-golf-companion/"). Cloudflare Pages and local dev use "/".
const base = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base,
  plugins: [react()],
  worker: { format: "es" },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    // Agent worktrees live in .claude/worktrees: never run their copies of the tests.
    exclude: [...configDefaults.exclude, ".claude/**"],
  },
});
