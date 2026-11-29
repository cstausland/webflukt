import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { Recording } from "../engine/types";
import { cssColour, useDarkMode } from "./theme";

interface Props {
  recording: Recording;
  x: string;
  y: string;
}

function label(recording: Recording, column: string): string {
  const unit = recording.units[recording.columns.indexOf(column)];
  return unit ? `${column} [${unit}]` : column;
}

/** The width in CSS pixels that a vertical axis needs for its tick labels, with room around them. */
function axisWidth(u: uPlot, values: string[] | null): number {
  const longest = (values ?? []).reduce((a, v) => (v.length > a.length ? v : a), "");
  const font = u.axes[1]?.font?.[0];
  if (font) u.ctx.font = font;
  return Math.ceil(u.ctx.measureText(longest).width / devicePixelRatio) + 24;
}

/** One series of a recording against another column, which must not decrease (such as time). */
export function Chart({ recording, x, y }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const dark = useDarkMode();

  useEffect(() => {
    const element = host.current;
    const xs = recording.data[x];
    const ys = recording.data[y];
    if (!element || !xs || !ys) return;
    const text = cssColour("--text");
    const grid = cssColour("--grid");
    const axis = (name: string, vertical: boolean): uPlot.Axis => ({
      label: name,
      stroke: text,
      grid: { stroke: grid, width: 1 },
      ticks: { stroke: grid, width: 1 },
      // A vertical axis as wide as its longest number, so that its title never covers them.
      ...(vertical && { size: (u: uPlot, values: string[] | null) => axisWidth(u, values) }),
    });
    const size = () => ({ width: Math.max(element.clientWidth, 200), height: Math.max(element.clientHeight, 160) });
    const chart = new uPlot(
      {
        ...size(),
        scales: { x: { time: false } },
        legend: { show: true },
        cursor: { drag: { x: true, y: false } },
        axes: [axis(label(recording, x), false), axis(label(recording, y), true)],
        series: [{ label: x }, { label: y, stroke: cssColour("--series"), width: 1.5, points: { show: false } }],
      },
      [xs, ys] as uPlot.AlignedData,
      element,
    );
    const resize = new ResizeObserver(() => chart.setSize(size()));
    resize.observe(element);
    return () => {
      resize.disconnect();
      chart.destroy();
    };
  }, [recording, x, y, dark]);

  return <div className="chart" ref={host} data-testid="chart" data-rows={recording.rows} />;
}
