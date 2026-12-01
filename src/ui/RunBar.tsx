import type { CheckResult, Progress, RunResult } from "../engine/types";
import { formatMs, formatNumber } from "./format";

/** "fetching": a run waits for the data files its configuration names. */
export type EngineState = "loading" | "ready" | "fetching" | "running" | "broken";

interface Props {
  engine: EngineState;
  engineError: string;
  progress: Progress | null;
  result: RunResult | null;
  check: CheckResult | null;
  onRun: () => void;
  onStop: () => void;
}

function resultText(result: RunResult): { text: string; tone: "ok" | "bad" | "plain" } {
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

/** Run and Stop, and what the run is doing or did. */
export function RunBar({ engine, engineError, progress, result, check, onRun, onStop }: Props) {
  let status: { text: string; tone: "ok" | "bad" | "plain" };
  if (engine === "loading") status = { text: "Loading Flukt…", tone: "plain" };
  else if (engine === "broken") status = { text: `Flukt could not start: ${engineError}`, tone: "bad" };
  else if (engine === "fetching") status = { text: "Fetching the data files the configuration names…", tone: "plain" };
  else if (engine === "running") {
    status = {
      text: progress ? `Running: ${formatNumber(progress.time)} s${progress.phase ? `, phase ${progress.phase}` : ""}` : "Running…",
      tone: "plain",
    };
  } else if (check && !check.ok) status = { text: `Cannot run: ${check.error}`, tone: "bad" };
  else if (result) status = resultText(result);
  else status = { text: "Ready. Run with the button or Ctrl+Enter.", tone: "plain" };

  return (
    <div className="runbar">
      <button type="button" className="primary" onClick={onRun} disabled={engine !== "ready"}>
        ▶ Run
      </button>
      <button type="button" onClick={onStop} disabled={engine !== "running"}>
        ■ Stop
      </button>
      <output className={`status ${status.tone}`} aria-live="polite" data-testid="status">
        {status.text}
      </output>
    </div>
  );
}
