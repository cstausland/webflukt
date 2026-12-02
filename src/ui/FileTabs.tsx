import { useRef, type KeyboardEvent } from "react";
import { isJson } from "../project/files";
import { FoldButton } from "./Fold";
import { Menu } from "./Menu";
import { tabLabels, tabOrder } from "./tabs";

interface Props {
  paths: string[];
  /** The file Run runs. */
  main: string;
  /** The file in the editor. */
  shown: string;
  onShow: (path: string) => void;
  onNew: () => void;
  onAdd: (files: FileList) => void;
  onMain: (path: string) => void;
  onRename: (path: string) => void;
  onDelete: (path: string) => void;
  /** Folds the panel away, on wide screens. */
  onFold?: () => void;
}

/** The project's files as tabs above the editor, and what can be done with them. */
export function FileTabs({ paths, main, shown, onShow, onNew, onAdd, onMain, onRename, onDelete, onFold }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const ordered = tabOrder(paths, main);
  const labels = tabLabels(paths);
  const label = labels.get(shown) ?? shown;

  // Left and right move between the tabs, as in other tab lists.
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const i = ordered.indexOf(shown);
    const next =
      event.key === "ArrowRight" ? ordered[i + 1]
      : event.key === "ArrowLeft" ? ordered[i - 1]
      : event.key === "Home" ? ordered[0]
      : event.key === "End" ? ordered[ordered.length - 1]
      : undefined;
    if (next === undefined) return;
    event.preventDefault();
    onShow(next);
    const tab = event.currentTarget.querySelector<HTMLElement>(`[data-path="${CSS.escape(next)}"]`);
    tab?.focus();
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  return (
    <div className="file-bar">
      <div className="file-tabs" role="tablist" aria-label="Files" onKeyDown={key}>
        {ordered.map((path) => (
          <button
            key={path}
            type="button"
            role="tab"
            aria-selected={path === shown}
            tabIndex={path === shown ? 0 : -1}
            className={path === main ? "main" : undefined}
            title={path === main ? `${path}: the configuration Run runs` : path}
            data-path={path}
            onClick={() => onShow(path)}
          >
            {path === main && <span className="runs-mark" aria-hidden="true">▶ </span>}
            {labels.get(path)}
          </button>
        ))}
      </div>
      <Menu
        label="Files"
        testId="file-menu"
        items={[
          { label: "New file…", onSelect: onNew },
          { label: "Add files…", onSelect: () => picker.current?.click() },
          {
            label: `Run ${label}`,
            group: true,
            disabled: !shown || shown === main || !isJson(shown),
            title: "Make this the configuration that Run runs",
            onSelect: () => onMain(shown),
          },
          { label: `Rename ${label}…`, disabled: !shown, onSelect: () => onRename(shown) },
          { label: `Delete ${label}…`, disabled: !shown, onSelect: () => onDelete(shown) },
        ]}
      />
      {onFold && <FoldButton panel="editor" onFold={onFold} />}
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        data-testid="add-files"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) onAdd(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
