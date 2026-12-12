// The data of a run for plotting: a column from the app's recording, or from the
// configuration's own, and a run that is still going, assembled from the rows of each slice.

import type { Recording, RunResult, Unrecorded } from "../engine/types";

/** What a chart needs of a run: its recordings, which of them is the app's, and the outputs
 *  the configuration could not record. */
export interface RunData {
  recordings: Record<string, Recording>;
  appRecorder: string | null;
  unrecorded?: Unrecorded[];
}

/** Flukt's reason that an output cannot be recorded, without the part that names the output:
 *  "phase 'main': geo.latitude is needed by an output or condition, but a flat Earth has no
 *  latitude or longitude" gives "in phase 'main', a flat Earth has no latitude or longitude". */
export function whyUnrecorded(reason: string): string {
  const m = /^phase '([^']*)': \S+ is needed by an output or condition, but (.*)$/s.exec(reason.trim());
  return (m ? `in phase '${m[1]}', ${m[2]}` : reason.trim()).replace(/\.$/, "");
}

export interface Column {
  data: Float64Array;
  unit: string;
}

/** A column of a run: from the app's recording first, else the first recording that has it. */
export function columnOf(run: RunData, name: string): Column | null {
  const names = Object.keys(run.recordings);
  if (run.appRecorder) names.sort((a, b) => (a === run.appRecorder ? -1 : b === run.appRecorder ? 1 : 0));
  for (const n of names) {
    const r = run.recordings[n]!;
    const data = r.data[name];
    if (data) return { data, unit: r.units[r.columns.indexOf(name)] ?? "" };
  }
  return null;
}

/** Every column name any recording of a run has. */
export function recordedNames(run: RunData): Set<string> {
  const names = new Set<string>();
  for (const r of Object.values(run.recordings)) for (const c of r.columns) names.add(c);
  return names;
}

/** The names the configuration's own recorders record, without the app's. */
export function ownRecordedNames(run: RunData): Set<string> {
  const names = new Set<string>();
  for (const [n, r] of Object.entries(run.recordings)) {
    if (n !== run.appRecorder) for (const c of r.columns) names.add(c);
  }
  return names;
}

/** A recording that grows as the rows of each slice come in. */
class GrowingRecording {
  rows = 0;
  private capacity = 0;
  private data: Record<string, Float64Array> = {};

  constructor(
    readonly columns: string[],
    readonly units: string[],
  ) {}

  append(chunk: Recording): void {
    const needed = this.rows + chunk.rows;
    if (needed > this.capacity) {
      this.capacity = Math.max(needed, this.capacity * 2, 256);
      for (const c of this.columns) {
        const grown = new Float64Array(this.capacity);
        const old = this.data[c];
        if (old) grown.set(old.subarray(0, this.rows));
        this.data[c] = grown;
      }
    }
    for (const c of this.columns) {
      const from = chunk.data[c];
      if (from) this.data[c]!.set(from, this.rows);
    }
    this.rows = needed;
  }

  /** The rows so far, as views that a later append does not change. */
  snapshot(): Recording {
    const data: Record<string, Float64Array> = {};
    for (const c of this.columns) data[c] = this.data[c]?.subarray(0, this.rows) ?? new Float64Array(0);
    return { columns: this.columns, units: this.units, rows: this.rows, data };
  }
}

/** A run that is still going, made of the rows that each slice reports. */
export class LiveRun {
  private recordings = new Map<string, GrowingRecording>();

  constructor(readonly appRecorder: string | null) {}

  append(rows: Record<string, Recording>): void {
    for (const [name, chunk] of Object.entries(rows)) {
      let r = this.recordings.get(name);
      if (!r) {
        r = new GrowingRecording(chunk.columns, chunk.units);
        this.recordings.set(name, r);
      }
      r.append(chunk);
    }
  }

  snapshot(): RunData {
    const recordings: Record<string, Recording> = {};
    for (const [name, r] of this.recordings) recordings[name] = r.snapshot();
    return { recordings, appRecorder: this.appRecorder };
  }
}

/** A finished run in the list of runs. */
export interface RunRecord {
  /** Counted from 1 since the example was opened. */
  number: number;
  result: RunResult;
  /** Ticked in the list of earlier runs: drawn faintly behind the latest run, and kept. */
  shown: boolean;
}
