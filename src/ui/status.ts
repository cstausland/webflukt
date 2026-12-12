// What the run bar says: what the run is doing or did, or why there is nothing to run.

import type { CheckResult, Progress, RunResult } from "../engine/types";
import { formatMs, formatNumber } from "./format";

/** "fetching": a run waits for the data files its configuration names. */
export type EngineState = "loading" | "ready" | "fetching" | "running" | "broken";

/** What the run is doing or did, in a sentence or two. */
export interface RunStatus {
  text: string;
  tone: "ok" | "bad" | "plain";
}

function resultText(result: RunResult): RunStatus {
  const s = result.statistics;
  const figures = s
    ? `${formatNumber(s.steps, 0)} steps, ${formatNumber(s.evaluations, 0)} evaluations, set up in ${formatMs(result.setupMs)}`
    : "";
  switch (result.status) {
    case "finished":
      return {
        text: `Finished at ${formatNumber(result.time)} s in ${formatMs(result.runMs)}: ${result.message}. ${figures}`,
        tone: "ok",
      };
    case "failed":
      return { text: `Failed at ${formatNumber(result.time)} s: ${result.message}`, tone: "bad" };
    case "stopped":
      return { text: `Stopped at ${formatNumber(result.time)} s. ${figures}`, tone: "plain" };
    case "invalid":
      return { text: `Cannot run: ${result.message}`, tone: "bad" };
  }
}

/** What the status says, and Run tells, when the project has no configuration to run. */
export const nothingToRun =
  "Nothing to run: the project has no configuration that Run runs. Add one, or show one and choose Run in the Files menu.";

/** The status. `runnable`: whether the project has a configuration that Run runs; `check` is the
 *  check of that configuration. */
export function runStatus(
  engine: EngineState,
  engineError: string,
  progress: Progress | null,
  result: RunResult | null,
  check: CheckResult | null,
  runnable: boolean,
): RunStatus {
  if (engine === "loading") return { text: "Loading Flukt…", tone: "plain" };
  if (engine === "broken") return { text: `Flukt could not start: ${engineError}`, tone: "bad" };
  if (engine === "fetching") return { text: "Fetching the data files the configuration names…", tone: "plain" };
  if (engine === "running") {
    return {
      text: progress ? `Running: ${formatNumber(progress.time)} s${progress.phase ? `, phase ${progress.phase}` : ""}` : "Running…",
      tone: "plain",
    };
  }
  if (!runnable) return { text: nothingToRun, tone: "plain" };
  if (check && !check.ok) return { text: `Cannot run: ${check.error}`, tone: "bad" };
  // A run that could not start is old news once the check finds that the configuration can.
  if (result && !(result.status === "invalid" && check?.ok)) return resultText(result);
  return { text: "Ready. Run with the button or Ctrl+Enter.", tone: "plain" };
}
