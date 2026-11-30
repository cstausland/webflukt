// The messages between the page and the worker that runs Flukt.

import type {
  CheckResult, FluktInfo, Progress, Project, RecordingFormat, RunRequest, RunResult, UnitConversion,
} from "./types";

export type ToWorker =
  /** Instantiates Flukt from the module the page compiled, so a new worker needs no download. */
  | { type: "init"; module: WebAssembly.Module }
  | { type: "check"; id: number; project: Project }
  | { type: "run"; id: number; request: RunRequest; sliceMs: number }
  | { type: "stop"; id: number }
  /** A recording of the last run, in a file format. */
  | { type: "recording"; id: number; recorder: string; format: RecordingFormat }
  /** How to convert values from one unit to another, by Flukt's units. */
  | { type: "conversion"; id: number; from: string; to: string };

export type FromWorker =
  | { type: "ready"; info: FluktInfo }
  | { type: "checked"; id: number; result: CheckResult }
  | { type: "progress"; id: number; progress: Progress }
  | { type: "done"; id: number; result: RunResult }
  | { type: "recording"; id: number; data: string | Uint8Array }
  | { type: "conversion"; id: number; conversion: UnitConversion | null }
  /** Flukt could not start, or a request failed outside a run. */
  | { type: "error"; id: number | null; message: string };
