/** PoseDetector backed by src/workers/pose.worker.ts. Browser-only. */
import type { Landmark } from "../core/pose/types";
import type { FromWorker, ToWorker } from "../workers/protocol";
import { MEDIAPIPE_WASM_BASE, resolveModelUrl, type PoseDetector, type PoseDetectorConfig, type PoseDetectorInfo } from "./detector";
import { abortError, PoseDetectorInitError } from "./errors";

type Pending = { resolve: (m: FromWorker) => void; reject: (e: Error) => void };

export class WorkerPoseDetector implements PoseDetector {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor(private readonly config: PoseDetectorConfig) {}

  async init(signal?: AbortSignal): Promise<PoseDetectorInfo> {
    try {
      this.worker = new Worker(new URL("../workers/pose.worker.ts", import.meta.url), { type: "module", name: "pose" });
    } catch (e) {
      throw new PoseDetectorInitError("Could not start the pose worker", { cause: e });
    }
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => {
      const p = this.pending.get(ev.data.id);
      if (!p) return;
      this.pending.delete(ev.data.id);
      if (ev.data.type === "error") p.reject(new Error(ev.data.message));
      else p.resolve(ev.data);
    };
    // Script load failures / uncaught errors: fail everything outstanding.
    this.worker.onerror = (ev) => {
      ev.preventDefault();
      this.failAll(new Error(ev.message || "Pose worker crashed"));
    };

    const onAbort = () => this.failAll(abortError());
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const reply = await this.request({
        type: "init",
        id: 0,
        wasmBase: new URL(MEDIAPIPE_WASM_BASE, location.origin).href,
        modelAssetPath: resolveModelUrl(this.config.model, location.origin),
        preferGpu: true,
      });
      if (reply.type !== "ready") throw new Error(`Unexpected worker reply: ${reply.type}`);
      return { backend: "worker", delegate: reply.delegate };
    } catch (e) {
      this.close();
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      throw new PoseDetectorInitError(
        `Could not load the pose model in a worker: ${e instanceof Error ? e.message : String(e)}`,
        { cause: e },
      );
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async detect(bitmap: ImageBitmap, timestampMs: number): Promise<Landmark[] | null> {
    if (!this.worker) {
      bitmap.close();
      throw new Error("Pose worker not initialised");
    }
    const reply = await this.request({ type: "detect", id: 0, bitmap, timestampMs }, [bitmap]);
    if (reply.type !== "result") throw new Error(`Unexpected worker reply: ${reply.type}`);
    return reply.landmarks;
  }

  close(): void {
    // terminate() frees the WASM heap and GL context even if close() never got a reply.
    this.worker?.terminate();
    this.worker = null;
    this.failAll(new Error("Pose worker closed"));
  }

  private request(msg: ToWorker, transfer: Transferable[] = []): Promise<FromWorker> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new Error("Pose worker not running"));
    const id = this.nextId++;
    return new Promise<FromWorker>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...msg, id }, transfer);
    });
  }

  private failAll(err: Error): void {
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) p.reject(err);
  }
}
