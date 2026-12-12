import type { FluktEvent, RecordingFormat, UnitConversion } from "../engine/types";
import { ChartView, type ChartSpec, type DrawnRun } from "./ChartView";
import { formatNumber } from "./format";
import { Menu } from "./Menu";
import type { RunRecord } from "./series";
import type { Part } from "./variables";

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
  /** Ticks an earlier run to be drawn faintly, or unticks it. */
  onShow: (number: number) => void;
  onDeleteEarlier: () => void;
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
  const latest = history[history.length - 1];
  const earlier = history.slice(0, -1).reverse();
  return (
    <section className="panel charts-panel" aria-label="Charts">
      <div className="charts-head">
        {latest && (
          <div className="runs" role="group" aria-label="Runs">
            <span className="muted">Runs</span>
            <span className="run-chip current" title={latest.result.message}>
              #{latest.number} (latest)
            </span>
            {earlier.length > 0 && (
              <Menu
                label={`Earlier runs (${earlier.length})`}
                align="left"
                testId="earlier-runs"
                title="Draw earlier runs faintly behind the latest, or delete them"
                items={[
                  ...earlier.map((r) => ({
                    label: `#${r.number}: ${r.result.status} at ${formatNumber(r.result.time)} s`,
                    title: r.result.message,
                    checked: r.shown,
                    onSelect: () => props.onShow(r.number),
                  })),
                  { label: "Delete the earlier runs", group: true, onSelect: props.onDeleteEarlier },
                ]}
                footer="Ticked runs are drawn faintly behind the latest, and kept until unticked. The others go after eight newer runs."
              />
            )}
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
