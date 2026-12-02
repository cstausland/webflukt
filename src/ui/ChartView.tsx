import { useEffect, useMemo, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { FluktEvent, UnitConversion } from "../engine/types";
import { formatNumber } from "./format";
import { columnOf, whyUnrecorded, type RunData } from "./series";
import { cssColour, useDarkMode } from "./theme";
import { defaultUnit, unitChoices } from "./units";
import type { Part } from "./variables";

export interface ChartSpec {
  id: number;
  x: string;
  ys: string[];
}

/** A run to draw: the current one fully, earlier ones faintly, pinned ones dashed. */
export interface DrawnRun {
  data: RunData;
  kind: "current" | "earlier" | "pinned";
  label: string;
}

interface Props {
  spec: ChartSpec;
  name: string;
  chosen: boolean;
  runs: DrawnRun[];
  /** The events of the current run, drawn as lines (or marks, when x is not time). */
  events: FluktEvent[];
  parts: Map<string, Part>;
  /** The unit each output is shown in, where the user chose one. */
  units: Record<string, string>;
  /** A conversion between units: null if there is none, undefined while it is asked for. */
  conversion: (from: string, to: string) => UnitConversion | null | undefined;
  onChoose: () => void;
  onChange: (spec: ChartSpec) => void;
  onUnit: (name: string, unit: string) => void;
  onRemove: (() => void) | null;
  fileName: string;
}

const palette = ["--series-1", "--series-2", "--series-3", "--series-4", "--series-5", "--series-6"];

/** The colour with an opacity, for earlier runs. */
function faint(colour: string, alpha: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour)?.[1];
  if (!hex) return colour;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** The size of a plot in its element, in CSS pixels, never too small to draw. */
function sizeOf(element: HTMLElement): { width: number; height: number } {
  return { width: Math.max(element.clientWidth, 200), height: Math.max(element.clientHeight, 140) };
}

/** The width in CSS pixels that a vertical axis needs for its tick labels, with room around them. */
function axisWidth(u: uPlot, values: string[] | null, axis: number): number {
  const longest = (values ?? []).reduce((a, v) => (v.length > a.length ? v : a), "");
  const font = u.axes[axis]?.font?.[0];
  if (font) u.ctx.font = font;
  return Math.ceil(u.ctx.measureText(longest).width / devicePixelRatio) + 24;
}

/** The unit an output is shown in: the user's choice, else its default for the recorded unit. */
function shownUnit(units: Record<string, string>, name: string, recorded: string): string {
  return units[name] ?? defaultUnit(recorded);
}

function converted(data: Float64Array, c: UnitConversion): Float64Array {
  if (c.scale === 1 && c.offset === 0) return data;
  const out = new Float64Array(data.length);
  for (let i = 0; i < data.length; ++i) out[i] = data[i]! * c.scale + c.offset;
  return out;
}

function nonDecreasing(d: Float64Array): boolean {
  for (let i = 1; i < d.length; ++i) if (!(d[i]! >= d[i - 1]!)) return false;
  return true;
}

/** The index of the last value at most `v` in non-decreasing data (or 0). */
function lastAtMost(d: Float64Array, v: number): number {
  let lo = 0;
  let hi = d.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d[mid]! <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

interface Built {
  /** What decides whether the chart must be made again rather than given new data. */
  key: string;
  options: Omit<uPlot.Options, "width" | "height">;
  data: uPlot.AlignedData;
  /** The current run's series: name, unit, x and y, for the readout. */
  readout: { label: string; unit: string; xs: Float64Array; ys: Float64Array; rising: boolean; scale: string }[];
  xLabel: string;
  xUnit: string;
  missing: string[];
  /** Outputs on the chart that the configuration cannot record, and why. */
  cannot: { name: string; why: string }[];
  unconvertible: string[];
}

/** A chart of outputs against any other output (design note, section 4.3). */
export function ChartView(props: Props) {
  const { spec, name, chosen, runs, events, parts, units, conversion, onChoose, onChange, onUnit, onRemove, fileName } = props;
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<{ u: uPlot; key: string } | null>(null);
  const readoutRef = useRef<HTMLOutputElement>(null);
  const dark = useDarkMode();

  const built = useMemo((): Built | null => {
    if (spec.ys.length === 0) return null;
    const text = cssColour("--text");
    const grid = cssColour("--grid");
    const current = runs.find((r) => r.kind === "current");
    const cannotRecord = new Map((current?.data.unrecorded ?? []).map((u) => [u.name, u.reason]));
    const recordedUnit = (n: string) => (current && columnOf(current.data, n)?.unit) ?? parts.get(n)?.unit ?? "";
    const xUnit = shownUnit(units, spec.x, recordedUnit(spec.x));
    const series: uPlot.Series[] = [{}];
    const data: (null | [Float64Array, Float64Array])[] = [null];
    const readout: Built["readout"] = [];
    const missing: string[] = [];
    const unconvertible: string[] = [];
    // Outputs in up to two units, one axis each; with more, all share the left one.
    const yUnit = new Map(spec.ys.map((y) => [y, shownUnit(units, y, recordedUnit(y))]));
    const yUnits = [...new Set(yUnit.values())];
    const scaleOf = (y: string) => (yUnits.length === 2 && yUnit.get(y) === yUnits[1] ? "y2" : "y");
    spec.ys.forEach((y, i) => {
      const colour = cssColour(palette[i % palette.length]!);
      for (const run of runs) {
        const xc = columnOf(run.data, spec.x);
        const yc = columnOf(run.data, y);
        if (!xc || !yc) {
          if (run.kind === "current" && !yc) missing.push(y);
          continue;
        }
        const unit = yUnit.get(y)!;
        const scale = scaleOf(y);
        // A series waits for its conversions, so that no value is shown in the wrong unit.
        const cx = conversion(xc.unit, xUnit);
        const cy = conversion(yc.unit, unit);
        if (!cx || !cy) {
          if (run.kind === "current" && (cx === null || cy === null)) unconvertible.push(y);
          continue;
        }
        const xs = converted(xc.data, cx);
        const ys = converted(yc.data, cy);
        data.push([xs, ys]);
        series.push({
          label: run.kind === "current" ? y : `${y} (${run.label})`,
          stroke: run.kind === "earlier" ? faint(colour, 0.35) : colour,
          width: run.kind === "current" ? 1.75 : 1.25,
          ...(run.kind === "pinned" && { dash: [6, 4] }),
          points: { show: false },
          facets: [
            { scale: "x", auto: true },
            { scale, auto: true },
          ],
          paths: uPlot.paths.linear!(),
        });
        if (run.kind === "current") {
          readout.push({ label: y, unit, xs, ys, rising: nonDecreasing(xs), scale });
        }
      }
    });
    const axis = (label: string, scale: string, side: number, gridded: boolean): uPlot.Axis => ({
      label,
      scale,
      side,
      stroke: text,
      grid: { show: gridded, stroke: grid, width: 1 },
      ticks: { stroke: grid, width: 1 },
      ...(side !== 2 && {
        size: (u: uPlot, values: string[] | null, axisIdx: number) => axisWidth(u, values, axisIdx),
      }),
    });
    const label = (names: string[]) => {
      const shown = [...new Set(names.map((n) => yUnit.get(n)).filter(Boolean))];
      return `${names.join(", ")}${shown.length ? ` [${shown.join(", ")}]` : ""}`;
    };
    const axes: uPlot.Axis[] = [
      axis(xUnit ? `${spec.x} [${xUnit}]` : spec.x, "x", 2, true),
      axis(label(spec.ys.filter((y) => scaleOf(y) === "y")), "y", 3, true),
    ];
    if (yUnits.length === 2) axes.push(axis(label(spec.ys.filter((y) => scaleOf(y) === "y2")), "y2", 1, false));
    const key = JSON.stringify([series.map((s) => [s.label, s.stroke, s.dash]), axes.map((a) => a.label), dark]);
    return {
      key,
      options: {
        mode: 2,
        legend: { show: false },
        cursor: { drag: { x: true, y: true }, points: { show: false } },
        scales: { x: { time: false, auto: true }, y: { auto: true }, y2: { auto: true } },
        axes,
        series,
      },
      data: data as unknown as uPlot.AlignedData,
      readout,
      xLabel: spec.x,
      xUnit,
      missing: missing.filter((n) => !cannotRecord.has(n)),
      cannot: [...new Set([spec.x, ...missing])]
        .filter((n) => cannotRecord.has(n))
        .map((name) => ({ name, why: whyUnrecorded(cannotRecord.get(name)!) })),
      unconvertible,
    };
  }, [spec, runs, parts, units, conversion, dark]);

  // Events: lines across the chart at their times when x is time, else marks on the first output.
  const eventMarks = useMemo(() => {
    if (!built || events.length === 0) return null;
    const current = runs.find((r) => r.kind === "current");
    if (!current) return null;
    if (spec.x === "time") {
      const c = conversion("s", built.xUnit);
      return c ? { lines: events.map((e) => e.time * c.scale + c.offset), points: [] } : null;
    }
    const time = columnOf(current.data, "time")?.data;
    const first = built.readout[0];
    if (!time || !first || time.length !== first.xs.length) return null;
    const points = events.map((e) => {
      const i = lastAtMost(time, e.time);
      return [first.xs[i]!, first.ys[i]!] as const;
    });
    return { lines: [], points };
  }, [built, events, runs, spec.x, conversion]);

  const eventsRef = useRef(eventMarks);
  useEffect(() => {
    eventsRef.current = eventMarks;
    plot.current?.u.redraw(false, false);
  }, [eventMarks]);

  const readoutData = useRef(built?.readout ?? []);
  useEffect(() => {
    readoutData.current = built?.readout ?? [];
  }, [built]);

  useEffect(() => {
    const element = host.current;
    // uPlot draws pairs of x and y in mode 2; without any yet, there is nothing to draw.
    if (!element || !built || built.readout.length + (built.options.series?.length ?? 0) <= 1) {
      plot.current?.u.destroy();
      plot.current = null;
      return;
    }
    if (plot.current && plot.current.key === built.key) {
      plot.current.u.setData(built.data, true);
      return;
    }
    plot.current?.u.destroy();
    const size = () => sizeOf(element);
    const background = cssColour("--bg");
    const eventColour = cssColour("--event");
    const showReadout = (u: uPlot) => {
      const out = readoutRef.current;
      if (!out) return;
      const { left, top } = u.cursor;
      if (left === undefined || top === undefined || left < 0) {
        out.textContent = "";
        return;
      }
      const xv = u.posToVal(left, "x");
      const parts: string[] = [];
      for (const s of readoutData.current) {
        let i = 0;
        if (s.rising) {
          i = lastAtMost(s.xs, xv);
          if (i + 1 < s.xs.length && Math.abs(s.xs[i + 1]! - xv) < Math.abs(s.xs[i]! - xv)) ++i;
        } else {
          // The point nearest the cursor on the screen.
          const yv = u.posToVal(top, s.scale);
          const xr = (u.scales.x!.max ?? 1) - (u.scales.x!.min ?? 0) || 1;
          const yr = (u.scales[s.scale]?.max ?? 1) - (u.scales[s.scale]?.min ?? 0) || 1;
          let best = Infinity;
          for (let j = 0; j < s.xs.length; ++j) {
            const d = ((s.xs[j]! - xv) / xr) ** 2 + ((s.ys[j]! - yv) / yr) ** 2;
            if (d < best) {
              best = d;
              i = j;
            }
          }
        }
        if (s.xs.length === 0) continue;
        if (parts.length === 0) parts.push(`${built.xLabel} ${formatNumber(s.xs[i]!)} ${built.xUnit}`.trim());
        parts.push(`${s.label} ${formatNumber(s.ys[i]!)} ${s.unit}`.trim());
      }
      out.textContent = parts.join("   ");
    };
    const u = new uPlot(
      {
        ...size(),
        ...built.options,
        hooks: {
          drawClear: [
            (self: uPlot) => {
              self.ctx.save();
              self.ctx.fillStyle = background;
              self.ctx.fillRect(0, 0, self.ctx.canvas.width, self.ctx.canvas.height);
              self.ctx.restore();
            },
          ],
          draw: [
            (self: uPlot) => {
              const marks = eventsRef.current;
              if (!marks) return;
              const { ctx, bbox } = self;
              ctx.save();
              ctx.strokeStyle = eventColour;
              ctx.fillStyle = eventColour;
              ctx.lineWidth = devicePixelRatio;
              ctx.setLineDash([3 * devicePixelRatio, 3 * devicePixelRatio]);
              for (const t of marks.lines) {
                const x = self.valToPos(t, "x", true);
                if (x < bbox.left || x > bbox.left + bbox.width) continue;
                ctx.beginPath();
                ctx.moveTo(x, bbox.top);
                ctx.lineTo(x, bbox.top + bbox.height);
                ctx.stroke();
              }
              for (const [px, py] of marks.points) {
                ctx.beginPath();
                ctx.arc(self.valToPos(px, "x", true), self.valToPos(py, "y", true), 3 * devicePixelRatio, 0, 2 * Math.PI);
                ctx.fill();
              }
              ctx.restore();
            },
          ],
          setCursor: [showReadout],
        },
      },
      built.data,
      element,
    );
    plot.current = { u, key: built.key };
  }, [built]);

  // The plot follows the size of its element, whichever plot it is: one made anew, or one given
  // new data.
  const hosted = built !== null;
  useEffect(() => {
    const element = host.current;
    if (!hosted || !element) return;
    const resize = new ResizeObserver(() => plot.current?.u.setSize(sizeOf(element)));
    resize.observe(element);
    return () => resize.disconnect();
  }, [hosted]);

  useEffect(
    () => () => {
      plot.current?.u.destroy();
      plot.current = null;
    },
    [],
  );

  const downloadPng = () => {
    plot.current?.u.ctx.canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${fileName}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  };

  const names = useMemo(() => [...parts.keys()].sort(), [parts]);
  const unitSelect = (n: string, label: string) => {
    const recorded = parts.get(n)?.unit ?? "";
    const choices = unitChoices(recorded);
    const value = shownUnit(units, n, recorded);
    if (choices.length < 2) return recorded ? <span className="unit">{recorded}</span> : null;
    return (
      <select aria-label={label} value={value} onChange={(e) => onUnit(n, e.target.value)}>
        {choices.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    );
  };

  return (
    <section
      className={`chart-card${chosen ? " chosen" : ""}`}
      aria-label={name}
      data-testid="chart"
      onPointerDown={onChoose}
      onFocus={onChoose}
    >
      <div className="chart-toolbar">
        <button type="button" className="chart-name" aria-pressed={chosen} onClick={onChoose}>
          {name}
        </button>
        <span className="choice">
          <label>
            x
            <select aria-label={`${name} x axis`} value={spec.x} onChange={(e) => onChange({ ...spec, x: e.target.value })}>
              {!names.includes(spec.x) && <option value={spec.x}>{spec.x}</option>}
              {names.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {unitSelect(spec.x, `Unit of ${spec.x}`)}
        </span>
        <span className="spacer" />
        <button type="button" onClick={downloadPng} disabled={!built} title="Download the chart as a PNG image">
          PNG
        </button>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} title="Remove this chart">
            ×
          </button>
        )}
      </div>
      <ul className="series-list">
        {spec.ys.map((y, i) => (
          <li key={y} className="series-chip">
            <span className="swatch" style={{ background: `var(${palette[i % palette.length]})` }} />
            <span className="name">{y}</span>
            {unitSelect(y, `Unit of ${y}`)}
            <button
              type="button"
              aria-label={`Remove ${y} from ${name}`}
              onClick={() => onChange({ ...spec, ys: spec.ys.filter((v) => v !== y) })}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {built ? (
        <>
          <div
            className="chart"
            ref={host}
            role="img"
            aria-label={`${(built.options.axes ?? []).slice(1).map((a) => a.label).join("; ")} against ${String(built.options.axes?.[0]?.label ?? "")}`}
            data-rows={built.readout[0]?.xs.length ?? 0}
          />
          <output className="readout" ref={readoutRef} aria-live="off" />
          {runs.length === 0 && <p className="note">Run the configuration to plot these.</p>}
          {runs.length > 0 && built.missing.length > 0 && (
            <p className="note">Not recorded in this run yet: {built.missing.join(", ")}. Run again to plot.</p>
          )}
          {built.cannot.map((c) => (
            <p key={c.name} className="note" data-testid="unrecorded">
              {c.name} cannot be recorded in this configuration{c.why ? `: ${c.why}` : ""}.
            </p>
          ))}
          {built.unconvertible.length > 0 && (
            <p className="note">Flukt cannot show {built.unconvertible.join(", ")} in the unit chosen.</p>
          )}
        </>
      ) : (
        <p className="empty">Tick outputs in the Outputs panel to plot them here.</p>
      )}
    </section>
  );
}
