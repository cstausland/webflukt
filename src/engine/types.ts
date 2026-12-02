// What the engine takes and gives: shared by the page, the worker and the tests.

import type { MainModule, Model, Simulation } from "../../vendor/flukt/flukt.js";

/** The files of a configuration: the main file and every file it reads, by the paths it uses.
 *  Text files are strings; files that are not text, such as JPL's ephemerides, are bytes. */
export interface Project {
  /** The path of the main configuration among `files`. */
  main: string;
  files: Record<string, string | Uint8Array>;
}

/** A recording as Flukt gives it: columns, their units, and the data column by column. */
export type Recording = ReturnType<Simulation["results"]>;
export type FluktEvent = ReturnType<Simulation["events"]>[number];
export type Statistics = ReturnType<Simulation["statistics"]>;
/** A variable with its shape, origin, unit and description. */
export type VariableInfo = ReturnType<Model["variableInfo"]>[number];
export type RecordingFormat = "json" | "csv" | "parquet" | "mat";
export type FluktReference = ReturnType<MainModule["reference"]>;

/** Where Flukt says an error in a configuration is (all absent for other errors). */
export interface ErrorPlace {
  /** The place as Flukt's message names it, such as "setup.models.drag.cd". */
  where?: string;
  /** A JSON pointer into the main configuration, as far as the configuration holds the place. */
  pointer?: string;
  /** Whether the configuration holds the whole place. */
  exact?: boolean;
  /** For text that is not JSON: where reading stopped. */
  line?: number;
  column?: number;
}

/**
 * How a run ended:
 * - finished: Flukt ran it to its end;
 * - failed: Flukt stopped it with an error during the run (the message says why);
 * - stopped: the user stopped it;
 * - invalid: the configuration could not be set up, so it never ran.
 */
export type RunStatus = "finished" | "failed" | "stopped" | "invalid";

export interface Progress {
  /** Simulated time, in seconds. */
  time: number;
  phase: string;
  /** The rows each recorder wrote since the last progress (or the start). */
  rows: Record<string, Recording>;
}

export interface RunRequest {
  project: Project;
  /** Variables for the app's own recorder; none adds no recorder. */
  record: string[];
}

export interface RunResult {
  status: RunStatus;
  message: string;
  /** Where the configuration is wrong, when it is invalid. */
  place: ErrorPlace | null;
  /** Simulated time at the end, in seconds. */
  time: number;
  phase: string;
  /** Milliseconds spent setting the model up, and running it. */
  setupMs: number;
  runMs: number;
  statistics: Statistics | null;
  events: FluktEvent[];
  /** The recordings by recorder name, as far as the run got. */
  recordings: Record<string, Recording>;
  /** The name of the app's own recorder among the recordings, if it had one. */
  appRecorder: string | null;
  /** Outputs the app was asked to record that this configuration cannot record. */
  unrecorded: Unrecorded[];
  /** The variables of the model, once it was set up. */
  variables: VariableInfo[];
  /** Text the run printed, from Lua scripts for example. */
  output: string[];
}

/** An output the configuration cannot record, with Flukt's reason. */
export interface Unrecorded {
  name: string;
  reason: string;
}

export type CheckResult =
  | { ok: true; variables: VariableInfo[] }
  | { ok: false; error: string; place: ErrorPlace };

export interface FluktInfo {
  version: string;
  revision: string;
  /** Flukt's built-in variables, as its reference describes them. */
  builtins: VariableInfo[];
}

/** A conversion from one unit to another: value × scale + offset. */
export interface UnitConversion {
  scale: number;
  offset: number;
}
