import type { KeyboardEvent, PointerEvent } from "react";

interface Props {
  /** "columns": a bar between panels side by side, dragged sideways; "rows": between panels
   *  above each other, dragged up and down. */
  between: "columns" | "rows";
  /** The size it sets, in CSS pixels: the width of the panel to its left, or the height of the
   *  panel below it. */
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
}

/** How far an arrow key moves the bar, in CSS pixels. */
const step = 24;

/** A bar between two panels that sets the size of one: dragged, or with the arrow keys. */
export function Splitter({ between, value, min, max, onChange, label }: Props) {
  const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
  // Dragging right widens the panel to the left; dragging up heightens the panel below.
  const sign = between === "columns" ? 1 : -1;

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const bar = event.currentTarget;
    bar.setPointerCapture(event.pointerId);
    const start = between === "columns" ? event.clientX : event.clientY;
    const from = value;
    const move = (e: globalThis.PointerEvent) => {
      const at = between === "columns" ? e.clientX : e.clientY;
      onChange(clamp(from + sign * (at - start)));
    };
    const up = () => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", up);
      bar.removeEventListener("pointercancel", up);
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up);
    bar.addEventListener("pointercancel", up);
  };

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = between === "columns" ? { less: "ArrowLeft", more: "ArrowRight" } : { less: "ArrowDown", more: "ArrowUp" };
    if (event.key === keys.less) onChange(clamp(value - step));
    else if (event.key === keys.more) onChange(clamp(value + step));
    else if (event.key === "Home") onChange(clamp(min));
    else if (event.key === "End") onChange(clamp(max));
    else return;
    event.preventDefault();
  };

  return (
    <div
      className={`splitter ${between}`}
      role="separator"
      // A bar between columns stands upright.
      aria-orientation={between === "columns" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      onPointerDown={drag}
      onKeyDown={key}
    />
  );
}
