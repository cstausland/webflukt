// What the engine takes and gives: shared by the page, the worker and the tests.

import type { Simulation } from "../../vendor/flukt/flukt.js";

/** The files of a configuration: the main file and every file it reads, by the paths it uses. */
export interface Project {
  /** The path of the main configuration among `files`. */
  main: string;
  files: Record<string, string>;
}

/** A recording as Flukt gives it: columns, their units, and the data column by column. */
export type Recording = ReturnType<Simulation["results"]>;
export type FluktEvent = ReturnType<Simulation["events"]>[number];
export type Statistics = ReturnType<Simulation["statistics"]>;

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
}

export interface RunResult {
  status: RunStatus;
  message: string;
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
  /** Text the run printed, from Lua scripts for example. */
  output: string[];
}

export type CheckResult = { ok: true } | { ok: false; error: string };

export interface FluktInfo {
  version: string;
  revision: string;
}
