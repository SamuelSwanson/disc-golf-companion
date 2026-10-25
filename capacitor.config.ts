/**
 * Capacitor: the same web app (dist/) wrapped as an Android and (later) iOS app. See docs/MOBILE.md.
 *
 * appId is the store identity: change it before the first store release, never after.
 */
import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.discgolfcompanion.app",
  appName: "Disc Golf Companion",
  webDir: "dist",
  android: {
    // The camera preview and canvas are drawn by the web page; keep the WebView fast.
    webContentsDebuggingEnabled: true,
  },
};

export default config;
