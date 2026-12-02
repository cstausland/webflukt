import { useDeferredValue, useMemo, useState } from "react";
import type { VariableInfo } from "../engine/types";
import { FoldButton } from "./Fold";
import { grouped, type Part } from "./variables";

interface Props {
  variables: VariableInfo[];
  /** Whether the variables are the model's (else Flukt's built-in ones, until it is set up). */
  ofModel: boolean;
  /** What the configuration's own recorders record. */
  recordedByConfiguration: Set<string>;
  /** The outputs plotted on the chosen chart, and its name. */
  ticked: Set<string>;
  chartName: string;
  onToggle: (name: string) => void;
  /** Writes the app's recorder into the configuration; null when there is nothing to write. */
  onCopyRecorder: (() => void) | null;
  /** Whether the panel is folded away, and what folds it, on wide screens. */
  hidden?: boolean;
  onFold?: () => void;
}

function matches(part: Part, words: string[]): boolean {
  const text = `${part.name} ${part.description} ${part.unit}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

/** Every variable of the model, grouped, to tick for plotting (design note, section 4.2). */
export function OutputsPanel({
  variables, ofModel, recordedByConfiguration, ticked, chartName, onToggle, onCopyRecorder, hidden, onFold,
}: Props) {
  const [filter, setFilter] = useState("");
  const deferred = useDeferredValue(filter);
  const groups = useMemo(() => grouped(variables), [variables]);
  const words = deferred.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = groups
    .map((g) => ({ ...g, parts: words.length ? g.parts.filter((p) => matches(p, words)) : g.parts }))
    .filter((g) => g.parts.length > 0);

  return (
    <section className="panel outputs" aria-label="Outputs" hidden={hidden}>
      <div className="outputs-head">
        <h2>Outputs</h2>
        <span className="muted">ticked: plotted on {chartName}</span>
        {onFold && <FoldButton panel="outputs" onFold={onFold} />}
      </div>
      <input
        type="search"
        className="filter"
        placeholder="Filter by name, unit or description"
        aria-label="Filter outputs"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {!ofModel && <p className="note">Flukt's built-in variables, until the configuration is set up.</p>}
      <div className="outputs-list" data-testid="outputs">
        {shown.map((g) => (
          <details
            key={`${g.name}:${words.length > 0}`}
            open={words.length > 0 || g.parts.some((p) => ticked.has(p.name)) || g.name === ""}
          >
            <summary>
              {g.name || "This configuration's own"} <span className="muted">{g.parts.length}</span>
            </summary>
            <ul>
              {g.parts.map((p) => (
                <li key={p.name} title={p.description}>
                  <label>
                    <input type="checkbox" checked={ticked.has(p.name)} onChange={() => onToggle(p.name)} />
                    <span className="name">{p.name}</span>
                    {p.unit && <span className="unit">{p.unit}</span>}
                    {recordedByConfiguration.has(p.name) && (
                      <span className="badge" title="The configuration's own recorders record it">
                        recorded
                      </span>
                    )}
                  </label>
                  {p.description && <span className="description">{p.description}</span>}
                </li>
              ))}
            </ul>
          </details>
        ))}
        {shown.length === 0 && <p className="empty">Nothing matches “{deferred}”.</p>}
      </div>
      <button
        type="button"
        className="copy-recorder"
        disabled={!onCopyRecorder}
        onClick={() => onCopyRecorder?.()}
        title="Adds a recorder of the plotted outputs to the configuration, for keeping them"
      >
        Copy the plotted outputs into the configuration
      </button>
    </section>
  );
}
