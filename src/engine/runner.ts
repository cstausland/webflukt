// Setting a configuration up and running it with Flukt's module, in slices. No browser or worker
// in here: the worker uses it, and the tests drive it from Node.js with the same module.

import type { MainModule, Model, Simulation } from "../../vendor/flukt/flukt.js";
import { withAppRecorder } from "./recorder";
import type {
  CheckResult, ErrorPlace, Progress, Project, Recording, RunRequest, RunResult, RunStatus, Unrecorded,
} from "./types";

export interface RunHooks {
  /** A clock in milliseconds. */
  now(): number;
  /** The time a slice of the run may take, in milliseconds, before the run pauses. */
  sliceMs: number;
  /** Called after each slice, with how far the run got and the rows recorded since. */
  progress(progress: Progress): void;
  /** Lets other work happen between slices, such as a request to stop. */
  pause(): Promise<void>;
  /** Asked before each slice. */
  stopRequested(): boolean;
  /** Takes the model and the simulation when the run ends, instead of their being deleted. */
  keep?(model: Model, sim: Simulation): void;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * The place Flukt gives with an error in a configuration, in `error.place` (design note,
 * section 7, item 4). Not the error's own `line` and `column`: in Safari, those are where in
 * Flukt's script the error was made.
 */
export function placeOf(e: unknown): ErrorPlace {
  const place: ErrorPlace = {};
  const given = e instanceof Error ? (e as Error & { place?: unknown }).place : undefined;
  if (typeof given !== "object" || given === null) return place;
  const x = given as Record<string, unknown>;
  if (typeof x.where === "string") place.where = x.where;
  if (typeof x.pointer === "string") place.pointer = x.pointer;
  if (typeof x.exact === "boolean") place.exact = x.exact;
  if (typeof x.line === "number") place.line = x.line;
  if (typeof x.column === "number") place.column = x.column;
  return place;
}

/** The folder of the main file, against which the paths in it are read. */
function baseDir(project: Project): string {
  const slash = project.main.lastIndexOf("/");
  return slash < 0 ? "" : project.main.slice(0, slash);
}

function mainText(project: Project): string {
  const text = project.files[project.main];
  if (text === undefined) throw new Error(`the project has no file ${project.main}`);
  if (typeof text !== "string") throw new Error(`${project.main} is not a text file`);
  return text;
}

interface SetUp {
  model: Model;
  sim: Simulation;
  appRecorder: string | null;
  unrecorded: Unrecorded[];
}

/** Whether Flukt's message names the variable, or one of its components, such as `name.x`. */
export function names(message: string, variable: string): boolean {
  const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w.])${escaped}(?!\\w)`).test(message);
}

/** The model and its simulation, or an error, with everything made deleted on an error. */
function build(make: () => Model): { model: Model; sim: Simulation } {
  const model = make();
  try {
    return { model, sim: model.simulation() };
  } catch (e) {
    model.delete();
    throw e;
  }
}

/**
 * Sets the configuration up, with the app's recorder of `record` added. An output the
 * configuration cannot record, such as a latitude over a flat Earth or a rate nothing computes,
 * is not the user's mistake: Flukt's model lists it, and the user ticked it. So when Flukt names
 * outputs of the app's recorder in its error, they are left out and the rest tried again, and
 * the run says which they were and why. Any other mistake is the configuration's own, and is
 * reported as the configuration alone gives it.
 */
function setUp(flukt: MainModule, project: Project, record: string[]): SetUp {
  const options = { files: project.files, baseDir: baseDir(project) };
  const text = mainText(project);
  const unrecorded: Unrecorded[] = [];
  let wanted = record;
  let unexplained = "";
  // A recorder of time alone would plot nothing.
  while (wanted.some((v) => v !== "time")) {
    const added = withAppRecorder(text, wanted);
    if (!added) {
      unexplained = "the app could not read the configuration to add its recorder";
      break;
    }
    try {
      return { ...build(() => flukt.Model.fromObject(added.config, options)), appRecorder: added.recorder, unrecorded };
    } catch (e) {
      const message = errorMessage(e);
      const named = wanted.filter((v) => v !== "time" && names(message, v));
      if (named.length === 0) {
        unexplained = message;
        break;
      }
      for (const name of named) unrecorded.push({ name, reason: message });
      wanted = wanted.filter((v) => !named.includes(v));
    }
  }
  // Without the app's recorder. The configuration's own mistake, if any, is thrown here; if it
  // has none, the outputs still wanted were the trouble.
  const plain = build(() => flukt.Model.fromText(text, options));
  for (const name of wanted) if (name !== "time") unrecorded.push({ name, reason: unexplained });
  return { ...plain, appRecorder: null, unrecorded };
}

/** Sets the configuration up as a run would, without running it, and lists its variables. */
export function check(flukt: MainModule, project: Project): CheckResult {
  try {
    const { model, sim } = setUp(flukt, project, []);
    const variables = model.variableInfo();
    sim.delete();
    model.delete();
    return { ok: true, variables };
  } catch (e) {
    return { ok: false, error: errorMessage(e), place: placeOf(e) };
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
 * fails or is stopped, with the app's recorder of `request.record` added. The model and the
 * simulation are deleted at the end, unless `hooks.keep` takes them.
 */
export async function run(flukt: MainModule, request: RunRequest, hooks: RunHooks): Promise<RunResult> {
  const start = hooks.now();
  let setup: SetUp;
  try {
    setup = setUp(flukt, request.project, request.record);
  } catch (e) {
    return {
      status: "invalid", message: errorMessage(e), place: placeOf(e), time: 0, phase: "",
      setupMs: hooks.now() - start, runMs: 0, statistics: null, events: [], recordings: {},
      appRecorder: null, unrecorded: [], variables: [], output: [],
    };
  }
  const { model, sim, appRecorder, unrecorded } = setup;
  const setupMs = hooks.now() - start;
  let runMs = 0;

  // The rows each recorder wrote since they were last passed on.
  const passed: Record<string, number> = {};
  const newRows = (): Record<string, Recording> => {
    const rows: Record<string, Recording> = {};
    for (const name of sim.recorderNames()) {
      const from = passed[name] ?? 0;
      const r = sim.results(name, from);
      if (r.rows > 0) {
        rows[name] = r;
        passed[name] = from + r.rows;
      }
    }
    return rows;
  };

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
        hooks.progress({ time: sim.time, phase: phaseOf(sim), rows: newRows() });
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
      status, message, place: null, time: sim.time, phase: phaseOf(sim), setupMs, runMs,
      statistics: sim.statistics(), events: sim.events(), recordings, appRecorder, unrecorded,
      variables: model.variableInfo(), output: [],
    };
  } finally {
    if (hooks.keep) {
      hooks.keep(model, sim);
    } else {
      sim.delete();
      model.delete();
    }
  }
}
