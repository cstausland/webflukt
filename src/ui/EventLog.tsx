import type { RunResult } from "../engine/types";
import { formatNumber } from "./format";

/** The run's events, and what it printed. */
export function EventLog({ result }: { result: RunResult | null }) {
  const events = result?.events ?? [];
  const output = result?.output ?? [];
  return (
    <details className="log" open>
      <summary>
        Events{events.length > 0 ? ` (${events.length})` : ""}
        {output.length > 0 ? `, output (${output.length} lines)` : ""}
      </summary>
      <div className="log-body">
        {events.length > 0 && (
          <table data-testid="events">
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
      </div>
    </details>
  );
}
