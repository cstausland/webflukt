// The page's side of the engine: a typed interface to the worker that runs Flukt. The rest of the
// app talks to Flukt only through this.

import wasmUrl from "../../vendor/flukt/flukt.wasm?url";
import FluktWorker from "./worker?worker";
import type { FromWorker, ToWorker } from "./protocol";
import type {
  CheckResult, FluktInfo, Progress, Project, RecordingFormat, RunRequest, RunResult, UnitConversion,
} from "./types";

/** How long a run may take, in milliseconds, between two chances to stop it. */
const sliceMs = 40;
/** How long a stop may take before the worker is ended and a new one started. */
const stopGraceMs = 1500;

export interface RunHandle {
  readonly result: Promise<RunResult>;
  stop(): void;
}

interface PendingRun {
  resolve: (result: RunResult) => void;
  onProgress: (progress: Progress) => void;
  stopTimer?: ReturnType<typeof setTimeout>;
}

/** A request answered by one message: a check, a recording or a conversion. */
interface Pending {
  resolve: (message: FromWorker) => void;
  reject: (error: Error) => void;
}

async function compile(url: string): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch(url));
  } catch {
    // compileStreaming needs the type application/wasm; any server can send the bytes.
    const response = await fetch(url);
    if (!response.ok) throw new Error(`could not load Flukt (${response.status} ${response.statusText})`);
    return WebAssembly.compile(await response.arrayBuffer());
  }
}

function endedResult(status: "stopped" | "failed", message: string): RunResult {
  return {
    status, message, place: null, time: 0, phase: "", setupMs: 0, runMs: 0, statistics: null,
    events: [], recordings: {}, appRecorder: null, unrecorded: [], variables: [], output: [],
  };
}

export class Engine {
  /** Flukt's version, Git revision and built-in variables. */
  info: FluktInfo = { version: "", revision: "", builtins: [] };

  private worker: Worker | null = null;
  private nextId = 1;
  private runs = new Map<number, PendingRun>();
  private requests = new Map<number, Pending>();
  private conversions = new Map<string, Promise<UnitConversion | null>>();
  private ready: Promise<FluktInfo> = Promise.resolve(this.info);

  private constructor(private readonly module: WebAssembly.Module) {}

  /** Downloads and compiles Flukt, and starts a worker with it. */
  static async start(): Promise<Engine> {
    const engine = new Engine(await compile(wasmUrl));
    engine.spawn();
    engine.info = await engine.ready;
    return engine;
  }

  private spawn(): void {
    const worker = new FluktWorker({ name: "flukt" });
    this.worker = worker;
    this.ready = new Promise<FluktInfo>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<FromWorker>) => {
        const m = event.data;
        if (m.type === "ready") resolve(m.info);
        else if (m.type === "error" && m.id === null) reject(new Error(m.message));
        else this.receive(m);
      };
    });
    worker.onerror = (event) => {
      event.preventDefault();
      this.restart(`the engine stopped working: ${event.message || "an error in the worker"}`);
    };
    this.post({ type: "init", module: this.module });
  }

  private post(message: ToWorker): void {
    this.worker?.postMessage(message);
  }

  private receive(m: FromWorker): void {
    if (m.type === "ready") return;
    if (m.type === "progress") {
      this.runs.get(m.id)?.onProgress(m.progress);
      return;
    }
    const run = m.id === null ? undefined : this.runs.get(m.id);
    if (run && m.id !== null && (m.type === "done" || m.type === "error")) {
      clearTimeout(run.stopTimer);
      this.runs.delete(m.id);
      run.resolve(m.type === "done" ? m.result : endedResult("failed", m.message));
      return;
    }
    const request = m.id === null ? undefined : this.requests.get(m.id);
    if (request && m.id !== null) {
      this.requests.delete(m.id);
      if (m.type === "error") request.reject(new Error(m.message));
      else request.resolve(m);
    }
  }

  /** Ends the worker and starts another with the compiled module; open requests end too. */
  private restart(reason: string): void {
    this.worker?.terminate();
    this.worker = null;
    for (const run of this.runs.values()) {
      clearTimeout(run.stopTimer);
      run.resolve(endedResult("stopped", reason));
    }
    this.runs.clear();
    for (const r of this.requests.values()) r.reject(new Error(reason));
    this.requests.clear();
    this.spawn();
  }

  private request(make: (id: number) => ToWorker): Promise<FromWorker> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.requests.set(id, { resolve, reject });
      this.post(make(id));
    });
  }

  /** Sets the configuration up as a run would, without running it, and lists its variables. */
  async check(project: Project): Promise<CheckResult> {
    try {
      const m = await this.request((id) => ({ type: "check", id, project }));
      return m.type === "checked" ? m.result : { ok: false, error: "no answer", place: {} };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), place: {} };
    }
  }

  /** Runs the configuration. `onProgress` hears how far it got after each slice. */
  run(request: RunRequest, onProgress: (progress: Progress) => void): RunHandle {
    const id = this.nextId++;
    let pending: PendingRun | undefined;
    const result = new Promise<RunResult>((resolve) => {
      pending = { resolve, onProgress };
      this.runs.set(id, pending);
      this.post({ type: "run", id, request, sliceMs });
    });
    return {
      result,
      stop: () => {
        if (!pending || !this.runs.has(id) || pending.stopTimer !== undefined) return;
        this.post({ type: "stop", id });
        // A slice that never ends cannot hear the stop: end the worker instead.
        pending.stopTimer = setTimeout(() => {
          if (this.runs.has(id)) {
            this.restart("stopped by restarting the engine, as the run did not pause; nothing was kept");
          }
        }, stopGraceMs);
      },
    };
  }

  /** A recording of the last run, in one of Flukt's file formats. */
  async recording(recorder: string, format: RecordingFormat): Promise<string | Uint8Array> {
    const m = await this.request((id) => ({ type: "recording", id, recorder, format }));
    if (m.type !== "recording") throw new Error("no recording came back");
    return m.data;
  }

  /** How to convert from one unit to another, or null if Flukt cannot. */
  conversion(from: string, to: string): Promise<UnitConversion | null> {
    const key = `${from}\u0000${to}`;
    let c = this.conversions.get(key);
    if (!c) {
      c = this.request((id) => ({ type: "conversion", id, from, to })).then(
        (m) => (m.type === "conversion" ? m.conversion : null),
        () => null,
      );
      this.conversions.set(key, c);
    }
    return c;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
