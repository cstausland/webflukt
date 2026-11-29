import type { KeyboardEvent, PointerEvent } from "react";

interface Props {
  /** The share of the width left of the splitter, from 0 to 1. */
  value: number;
  onChange: (value: number) => void;
  label: string;
}

const clamp = (v: number) => Math.min(0.85, Math.max(0.15, v));

/** A bar between two panels that sets their widths: dragged, or with the arrow keys. */
export function Splitter({ value, onChange, label }: Props) {
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const parent = event.currentTarget.parentElement;
    if (!parent) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = parent.getBoundingClientRect();
    const move = (e: globalThis.PointerEvent) => onChange(clamp((e.clientX - box.left) / box.width));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") onChange(clamp(value - 0.05));
    else if (event.key === "ArrowRight") onChange(clamp(value + 0.05));
    else return;
    event.preventDefault();
  };
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={15}
      aria-valuemax={85}
      tabIndex={0}
      onPointerDown={drag}
      onKeyDown={key}
    />
  );
}
