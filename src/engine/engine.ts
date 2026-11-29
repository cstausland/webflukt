// The page's side of the engine: a typed interface to the worker that runs Flukt. The rest of the
// app talks to Flukt only through this.

import wasmUrl from "../../vendor/flukt/flukt.wasm?url";
import FluktWorker from "./worker?worker";
import type { FromWorker, ToWorker } from "./protocol";
import type { CheckResult, FluktInfo, Progress, Project, RunResult } from "./types";

/** How long a run may take, in milliseconds, between two chances to stop it. */
const sliceMs = 40;
/** How long a stop may take before the worker is ended and a new one started. */
const stopGraceMs = 1500;

export interface RunHandle {
  readonly result: Promise<RunResult>;
  stop(): void;
}

interface PendingRun {
  resolve(result: RunResult): void;
  onProgress(progress: Progress): void;
  stopTimer?: ReturnType<typeof setTimeout>;
}

interface PendingCheck {
  resolve(result: CheckResult): void;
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

function stoppedResult(message: string): RunResult {
  return {
    status: "stopped", message, time: 0, phase: "", setupMs: 0, runMs: 0, statistics: null,
    events: [], recordings: {}, output: [],
  };
}

export class Engine {
  /** Flukt's version and Git revision. */
  info: FluktInfo = { version: "", revision: "" };

  private worker: Worker | null = null;
  private nextId = 1;
  private runs = new Map<number, PendingRun>();
  private checks = new Map<number, PendingCheck>();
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
    if (m.type === "checked") {
      this.checks.get(m.id)?.resolve(m.result);
      this.checks.delete(m.id);
    } else if (m.type === "progress") {
      this.runs.get(m.id)?.onProgress(m.progress);
    } else if (m.type === "done") {
      const run = this.runs.get(m.id);
      if (run) {
        clearTimeout(run.stopTimer);
        this.runs.delete(m.id);
        run.resolve(m.result);
      }
    } else if (m.type === "error" && m.id !== null) {
      const message = m.message;
      this.checks.get(m.id)?.resolve({ ok: false, error: message });
      this.checks.delete(m.id);
      const run = this.runs.get(m.id);
      if (run) {
        this.runs.delete(m.id);
        run.resolve({ ...stoppedResult(message), status: "failed" });
      }
    }
  }

  /** Ends the worker and starts another with the compiled module; open requests end too. */
  private restart(reason: string): void {
    this.worker?.terminate();
    this.worker = null;
    for (const run of this.runs.values()) {
      clearTimeout(run.stopTimer);
      run.resolve(stoppedResult(reason));
    }
    this.runs.clear();
    for (const c of this.checks.values()) c.resolve({ ok: false, error: reason });
    this.checks.clear();
    this.spawn();
  }

  /** Sets the configuration up as a run would, without running it. */
  check(project: Project): Promise<CheckResult> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.checks.set(id, { resolve });
      this.post({ type: "check", id, project });
    });
  }

  /** Runs the configuration. `onProgress` hears how far it got after each slice. */
  run(project: Project, onProgress: (progress: Progress) => void): RunHandle {
    const id = this.nextId++;
    let pending: PendingRun | undefined;
    const result = new Promise<RunResult>((resolve) => {
      pending = { resolve, onProgress };
      this.runs.set(id, pending);
      this.post({ type: "run", id, project, sliceMs });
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

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
