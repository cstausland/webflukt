// The messages between the page and the worker that runs Flukt.

import type { CheckResult, FluktInfo, Progress, Project, RunResult } from "./types";

export type ToWorker =
  /** Instantiates Flukt from the module the page compiled, so a new worker needs no download. */
  | { type: "init"; module: WebAssembly.Module }
  | { type: "check"; id: number; project: Project }
  | { type: "run"; id: number; project: Project; sliceMs: number }
  | { type: "stop"; id: number };

export type FromWorker =
  | { type: "ready"; info: FluktInfo }
  | { type: "checked"; id: number; result: CheckResult }
  | { type: "progress"; id: number; progress: Progress }
  | { type: "done"; id: number; result: RunResult }
  /** Flukt could not start, or a request failed outside a run. */
  | { type: "error"; id: number | null; message: string };
