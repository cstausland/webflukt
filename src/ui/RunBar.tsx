import type { EngineState, RunStatus } from "./status";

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
        <span aria-hidden="true">▶</span> Run
      </button>
      <button type="button" onClick={onStop} disabled={engine !== "running"}>
        <span aria-hidden="true">■</span> Stop
      </button>
      {onStatus ? (
        // Named by the message it shows, as its label must be; the title says what it does.
        <button type="button" className="status-button" onClick={onStatus} title="Show the whole message and the events">
          {message}
        </button>
      ) : (
        message
      )}
    </div>
  );
}
