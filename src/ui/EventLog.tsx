import type { RunResult } from "../engine/types";
import { formatNumber } from "./format";

/** The run's events, and what it printed. */
export function EventList({ result }: { result: RunResult | null }) {
  const events = result?.events ?? [];
  const output = result?.output ?? [];
  return (
    <>
      {events.length > 0 && (
        <table className="events-table" data-testid="events">
          <thead>
            <tr>
              <th scope="col" className="number">
                Time [s]
              </th>
              <th scope="col">Phase</th>
              <th scope="col">Event</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e, i) => (
              <tr key={i}>
                <td className="number">{formatNumber(e.time)}</td>
                <td>{e.phase}</td>
                <td>{e.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {output.length > 0 && <pre className="output">{output.join("\n")}</pre>}
      {events.length === 0 && output.length === 0 && <p className="empty">No events yet.</p>}
    </>
  );
}

interface Props {
  result: RunResult | null;
  open: boolean;
  onToggle: (open: boolean) => void;
}

/** The events under the run bar on wide screens: one line, "Events (3)", until opened. */
export function EventLog({ result, open, onToggle }: Props) {
  const events = result?.events.length ?? 0;
  const output = result?.output.length ?? 0;
  return (
    <details className="log" open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary>
        Events{events > 0 ? ` (${events})` : ""}
        {output > 0 ? `, output (${output} lines)` : ""}
      </summary>
      <div className="log-body">
        <EventList result={result} />
      </div>
    </details>
  );
}
