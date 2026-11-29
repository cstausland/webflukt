import { useId } from "react";
import type { Recording, RunResult } from "../engine/types";
import { Chart } from "./Chart";

export interface ChartChoice {
  recorder: string;
  x: string;
  y: string;
}

/** The columns that never decrease, which can be the x axis of a line chart. */
export function risingColumns(recording: Recording): string[] {
  return recording.columns.filter((c) => {
    const d = recording.data[c];
    if (!d || d.length === 0) return false;
    for (let i = 1; i < d.length; ++i) if (!(d[i]! >= d[i - 1]!)) return false;
    return true;
  });
}

/** What to plot of a result: the choice kept if it still fits, else the example's or the first. */
export function chooseColumns(
  result: RunResult,
  previous: ChartChoice | null,
  preferred: { x: string; y: string } | null,
): ChartChoice | null {
  const names = Object.keys(result.recordings);
  const recorder = names.find((n) => n === previous?.recorder) ?? names[0];
  if (recorder === undefined) return null;
  const recording = result.recordings[recorder]!;
  const xs = risingColumns(recording);
  const pick = (options: string[], ...wanted: (string | undefined)[]) =>
    wanted.find((w) => w !== undefined && options.includes(w)) ?? options[0] ?? "";
  const x = pick(xs, previous?.x, preferred?.x, "time");
  const ys = recording.columns.filter((c) => c !== x);
  const y = pick(ys, previous?.y, preferred?.y);
  return { recorder, x, y };
}

interface Props {
  result: RunResult | null;
  choice: ChartChoice | null;
  onChoice: (choice: ChartChoice) => void;
}

/** One chart of a recorded column against another. */
export function ChartPanel({ result, choice, onChoice }: Props) {
  const id = useId();
  const recording = result && choice ? result.recordings[choice.recorder] : undefined;
  if (!result || !choice || !recording) {
    return (
      <section className="panel chart-panel" aria-label="Chart">
        <p className="empty">
          {result && Object.keys(result.recordings).length === 0 ? "This run recorded nothing." : "Run the configuration to see its recordings here."}
        </p>
      </section>
    );
  }
  const select = (label: string, name: string, value: string, options: string[], change: (v: string) => void) => (
    <span className="choice">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <select id={`${id}-${name}`} aria-label={name} value={value} onChange={(e) => change(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </span>
  );
  const recorders = Object.keys(result.recordings);
  return (
    <section className="panel chart-panel" aria-label="Chart">
      <div className="chart-controls">
        {recorders.length > 1 &&
          select("Recorder", "Recorder", choice.recorder, recorders, (recorder) => {
            onChoice(chooseColumns(result, { ...choice, recorder }, null) ?? choice);
          })}
        {select("y", "y axis", choice.y, recording.columns.filter((c) => c !== choice.x), (y) => onChoice({ ...choice, y }))}
        {select("x", "x axis", choice.x, risingColumns(recording), (x) => onChoice({ ...choice, x }))}
        <span className="rows">{recording.rows} rows</span>
      </div>
      <Chart recording={recording} x={choice.x} y={choice.y} />
    </section>
  );
}
