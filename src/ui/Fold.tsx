// Folding a panel away on wide screens, to give the charts its room: a button in the panel's
// header folds it to a narrow strip at its side, and the strip brings it back.

/** The panels that fold. */
export type Foldable = "editor" | "outputs";

const names: Record<Foldable, string> = { editor: "Configuration", outputs: "Outputs" };

/** The button in a panel's header that folds it away. */
export function FoldButton({ panel, onFold }: { panel: Foldable; onFold: () => void }) {
  return (
    <button
      type="button"
      className="fold"
      data-panel={panel}
      onClick={onFold}
      aria-label={`Hide the ${names[panel]} panel`}
      title={`Hide the ${names[panel]} panel; the strip left in its place brings it back`}
    >
      «
    </button>
  );
}

/** What is left of a folded panel: a strip with its name, which brings it back. */
export function Rail({ panel, onOpen }: { panel: Foldable; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="rail"
      data-panel={panel}
      onClick={onOpen}
      aria-label={`Show the ${names[panel]} panel`}
      title={`Show the ${names[panel]} panel`}
    >
      <span aria-hidden="true">»</span>
      <span className="rail-label" aria-hidden="true">
        {names[panel]}
      </span>
    </button>
  );
}

/** Moves the focus to the fold button or strip of a panel, once it is on the page. */
export function focusFold(panel: Foldable, folded: boolean): void {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`${folded ? ".rail" : ".fold"}[data-panel="${panel}"]`)?.focus(),
  );
}
