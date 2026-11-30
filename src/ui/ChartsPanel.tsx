import type { FluktEvent, RecordingFormat, UnitConversion } from "../engine/types";
import { ChartView, type ChartSpec, type DrawnRun } from "./ChartView";
import { Menu } from "./Menu";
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
          <Menu
            label="Download"
            items={downloads.flatMap((recorder, r) =>
              formats.map(({ format, label }, f) => ({
                label: `${recorder} as ${label}`,
                group: r > 0 && f === 0,
                onSelect: () => props.onDownload(recorder, format),
              })),
            )}
          />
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
