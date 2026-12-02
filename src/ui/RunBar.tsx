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

export function runStatus(
  engine: EngineState,
  engineError: string,
  progress: Progress | null,
  result: RunResult | null,
  check: CheckResult | null,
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
  if (check && !check.ok) return { text: `Cannot run: ${check.error}`, tone: "bad" };
  if (result) return resultText(result);
  return { text: "Ready. Run with the button or Ctrl+Enter.", tone: "plain" };
}

interface Props {
  engine: EngineState;
  status: RunStatus;
  onRun: () => void;
  onStop: () => void;
  /** On narrow screens, where the status is one line: shows all of it, with the events. */
  onStatus?: () => void;
}

/** Run and Stop, and what the run is doing or did. */
export function RunBar({ engine, status, onRun, onStop, onStatus }: Props) {
  const message = (
    <output className={`status ${status.tone}`} aria-live="polite" data-testid="status">
      {status.text}
    </output>
  );
  return (
    <div className="runbar">
      <button type="button" className="primary" onClick={onRun} disabled={engine !== "ready"}>
        ▶ Run
      </button>
      <button type="button" onClick={onStop} disabled={engine !== "running"}>
        ■ Stop
      </button>
      {onStatus ? (
        // Named for what it does; the message inside is still read out as it changes.
        <button
          type="button"
          className="status-button"
          onClick={onStatus}
          aria-label="Show the whole message and the events"
          title="Show the whole message and the events"
        >
          {message}
        </button>
      ) : (
        message
      )}
    </div>
  );
}
