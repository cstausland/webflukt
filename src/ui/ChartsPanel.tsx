import type { FluktEvent, RecordingFormat, UnitConversion } from "../engine/types";
import { ChartView, type ChartSpec, type DrawnRun } from "./ChartView";
import type { RunRecord } from "./series";
import type { Part } from "./variables";

/** How many earlier runs are drawn faintly behind the current one. */
export const earlierRunsShown = 3;

interface Props {
  charts: ChartSpec[];
  chosen: number;
  runs: DrawnRun[];
  events: FluktEvent[];
  parts: Map<string, Part>;
  units: Record<string, string>;
  conversion: (from: string, to: string) => UnitConversion | null | undefined;
  history: RunRecord[];
  onChoose: (id: number) => void;
  onChange: (spec: ChartSpec) => void;
  onAdd: () => void;
  onRemove: (id: number) => void;
  onUnit: (name: string, unit: string) => void;
  onPin: (number: number) => void;
  /** The recorders of the last run that can be downloaded, or none. */
  downloads: string[];
  onDownload: (recorder: string, format: RecordingFormat) => void;
  baseName: string;
}

const formats: { format: RecordingFormat; label: string }[] = [
  { format: "csv", label: "CSV" },
  { format: "json", label: "JSON" },
  { format: "parquet", label: "Parquet" },
  { format: "mat", label: "MAT" },
];

/** The charts, the runs they show and the downloads (design note, section 4.3). */
export function ChartsPanel(props: Props) {
  const { charts, chosen, history, downloads } = props;
  return (
    <section className="panel charts-panel" aria-label="Charts">
      <div className="charts-head">
        {history.length > 0 && (
          <div className="runs" role="group" aria-label="Runs">
            <span className="muted">Runs</span>
            {[...history].reverse().map((r, i) => (
              <span key={r.number} className={`run-chip${i === 0 ? " current" : ""}`}>
                <span title={r.result.message}>
                  #{r.number}
                  {i === 0 ? " (latest)" : ""}
                </span>
                {i > 0 && (
                  <button
                    type="button"
                    aria-pressed={r.pinned}
                    onClick={() => props.onPin(r.number)}
                    title={r.pinned ? "Pinned as a baseline: drawn dashed. Click to unpin." : "Pin as a baseline, drawn dashed"}
                  >
                    {r.pinned ? "Pinned" : "Pin"}
                  </button>
                )}
              </span>
            ))}
            <span className="muted hint">
              faint: the {earlierRunsShown} runs before; dashed: pinned
            </span>
          </div>
        )}
        <span className="spacer" />
        {downloads.length > 0 && (
          <details className="menu">
            <summary>Download</summary>
            <div className="menu-items" role="menu">
              {downloads.map((recorder) =>
                formats.map(({ format, label }) => (
                  <button
                    key={`${recorder}.${format}`}
                    type="button"
                    role="menuitem"
                    onClick={(e) => {
                      // The menu closes once a download is chosen.
                      const menu = e.currentTarget.closest("details");
                      if (menu) menu.open = false;
                      props.onDownload(recorder, format);
                    }}
                  >
                    {recorder} as {label}
                  </button>
                )),
              )}
            </div>
          </details>
        )}
        <button type="button" onClick={props.onAdd}>
          + Chart
        </button>
      </div>
      <div className="chart-list">
        {charts.map((spec, i) => (
          <ChartView
            key={spec.id}
            spec={spec}
            name={`Chart ${i + 1}`}
            chosen={spec.id === chosen}
            runs={props.runs}
            events={props.events}
            parts={props.parts}
            units={props.units}
            conversion={props.conversion}
            onChoose={() => props.onChoose(spec.id)}
            onChange={props.onChange}
            onUnit={props.onUnit}
            onRemove={charts.length > 1 ? () => props.onRemove(spec.id) : null}
            fileName={`${props.baseName}-chart-${i + 1}`}
          />
        ))}
      </div>
    </section>
  );
}
