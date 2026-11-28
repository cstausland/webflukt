// Setting a configuration up and running it with Flukt's module, in slices. No browser or worker
// in here: the worker uses it, and the tests drive it from Node.js with the same module.

import type { MainModule, Model, Simulation } from "../../vendor/flukt/flukt.js";
import type { CheckResult, Progress, Project, Recording, RunResult, RunStatus } from "./types";

export interface RunHooks {
  /** A clock in milliseconds. */
  now(): number;
  /** The time a slice of the run may take, in milliseconds, before the run pauses. */
  sliceMs: number;
  /** Called after each slice, with how far the run got. */
  progress(progress: Progress): void;
  /** Lets other work happen between slices, such as a request to stop. */
  pause(): Promise<void>;
  /** Asked before each slice. */
  stopRequested(): boolean;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The folder of the main file, against which the paths in it are read. */
function baseDir(project: Project): string {
  const slash = project.main.lastIndexOf("/");
  return slash < 0 ? "" : project.main.slice(0, slash);
}

function mainText(project: Project): string {
  const text = project.files[project.main];
  if (text === undefined) throw new Error(`the project has no file ${project.main}`);
  return text;
}

function setUp(flukt: MainModule, project: Project): { model: Model; sim: Simulation } {
  const model = flukt.Model.fromText(mainText(project), {
    files: project.files,
    baseDir: baseDir(project),
  });
  try {
    return { model, sim: model.simulation() };
  } catch (e) {
    model.delete();
    throw e;
  }
}

/** Sets the configuration up as a run would, without running it. */
export function check(flukt: MainModule, project: Project): CheckResult {
  try {
    const { model, sim } = setUp(flukt, project);
    sim.delete();
    model.delete();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

function phaseOf(sim: Simulation): string {
  try {
    return sim.phase;
  } catch {
    return "";
  }
}

/**
 * Runs the configuration step by step, in slices of about `hooks.sliceMs`, until it finishes,
 * fails or is stopped. The model and the simulation are deleted before it returns.
 */
export async function run(flukt: MainModule, project: Project, hooks: RunHooks): Promise<RunResult> {
  const start = hooks.now();
  let setup: { model: Model; sim: Simulation };
  try {
    setup = setUp(flukt, project);
  } catch (e) {
    return {
      status: "invalid", message: errorMessage(e), time: 0, phase: "",
      setupMs: hooks.now() - start, runMs: 0, statistics: null, events: [], recordings: {}, output: [],
    };
  }
  const { model, sim } = setup;
  const setupMs = hooks.now() - start;
  let runMs = 0;
  try {
    let status: RunStatus | "running" = sim.status;
    let message = "";
    try {
      while (status === "running") {
        if (hooks.stopRequested()) {
          status = "stopped";
          message = `stopped at ${sim.time} s`;
          break;
        }
        const sliceStart = hooks.now();
        do {
          status = sim.step();
        } while (status === "running" && hooks.now() - sliceStart < hooks.sliceMs);
        runMs += hooks.now() - sliceStart;
        hooks.progress({ time: sim.time, phase: phaseOf(sim) });
        if (status === "running") await hooks.pause();
      }
      if (status !== "stopped") message = sim.message;
    } catch (e) {
      // An error during the run, such as a value outside a table: keep what was recorded.
      status = "failed";
      message = errorMessage(e);
    }
    const recordings: Record<string, Recording> = {};
    for (const name of sim.recorderNames()) recordings[name] = sim.results(name);
    return {
      status, message, time: sim.time, phase: phaseOf(sim), setupMs, runMs,
      statistics: sim.statistics(), events: sim.events(), recordings, output: [],
    };
  } finally {
    sim.delete();
    model.delete();
  }
}
