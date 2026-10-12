// Copies MediaPipe's WebAssembly runtime into public/ so it is served from our own site
// (no third-party CDN). Runs automatically after `npm install`.
import { cpSync, mkdirSync } from "node:fs";
mkdirSync("public/mediapipe-wasm", { recursive: true });
cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/mediapipe-wasm", { recursive: true });
console.log("Copied MediaPipe WASM to public/mediapipe-wasm");
