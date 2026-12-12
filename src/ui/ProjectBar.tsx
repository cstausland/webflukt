import { useRef } from "react";
import type { Example } from "../project/examples";
import { exampleId, exampleOf, type ProjectInfo } from "../project/project";
import { Menu } from "./Menu";

interface Props {
  examples: Example[];
  /** The projects in the browser, the examples' changed copies among them. */
  projects: ProjectInfo[];
  /** The open project's id, its name, whether it is an example changed from Flukt's version, and
   *  its description. */
  open: string;
  name: string;
  changed: boolean;
  description: string;
  /** Whether projects outlive the page in this browser. */
  lasting: boolean;
  /** Whether New project has a button of its own beside the menu, where there is room. */
  newButton: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onCopy: () => void;
  onRename: () => void;
  onReset: () => void;
  onDelete: () => void;
  onZipIn: (file: File) => void;
  onFolderIn: (files: FileList) => void;
  onZipOut: () => void;
  onShare: () => void;
}

const newTitle = "A project of your own without files, for yours: the open project stays as it is";

/** The choice of project, and what can be done with it (design note, section 5). */
export function ProjectBar(props: Props) {
  const { examples, projects, open } = props;
  const zipPicker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement>(null);
  const isExample = exampleOf(open) !== null;
  const changedExamples = new Set(projects.filter((p) => p.example && p.changed).map((p) => p.id));
  const own = projects.filter((p) => !p.example).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <label className="project">
        <span>Project</span>
        <select
          value={open}
          onChange={(e) => props.onOpen(e.target.value)}
          title={props.description}
          aria-label="Project"
          data-testid="project"
        >
          {own.length > 0 && (
            <optgroup label="Your projects">
              {own.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Flukt's examples">
            {examples.map((e) => {
              const id = exampleId(e.file);
              return (
                <option key={id} value={id}>
                  {e.title}
                  {changedExamples.has(id) || (id === open && props.changed) ? " (changed)" : ""}
                </option>
              );
            })}
          </optgroup>
        </select>
      </label>
      <Menu
        label="Project"
        align="left"
        testId="project-menu"
        items={[
          { label: "New project", onSelect: props.onNew, title: newTitle },
          {
            label: "Make a copy…",
            onSelect: props.onCopy,
            title: isExample ? "Copy this example into a project of your own" : "Copy this project",
          },
          { label: "Rename…", disabled: isExample, onSelect: props.onRename },
          {
            label: "Reset to Flukt's version…",
            disabled: !isExample || !props.changed,
            onSelect: props.onReset,
          },
          { label: "Delete…", disabled: isExample, onSelect: props.onDelete },
          { label: "Open a zip file…", group: true, onSelect: () => zipPicker.current?.click() },
          { label: "Open a folder…", onSelect: () => folderPicker.current?.click() },
          { label: "Save as a zip file", group: true, onSelect: props.onZipOut },
          { label: "Share a link…", onSelect: props.onShare },
        ]}
      />
      {props.newButton && (
        <button type="button" onClick={props.onNew} title={newTitle} data-testid="new-project">
          New project
        </button>
      )}
      {!props.lasting && (
        <span className="muted" title="This browser keeps no data for this site, in a private window for example">
          Projects are not kept after this page closes
        </span>
      )}
      <input
        ref={zipPicker}
        type="file"
        accept=".zip,application/zip"
        hidden
        data-testid="open-zip"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) props.onZipIn(file);
          e.target.value = "";
        }}
      />
      <input
        ref={folderPicker}
        type="file"
        hidden
        data-testid="open-folder"
        // React passes the attribute on as written; the folder picker is not in its types.
        {...{ webkitdirectory: "" }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) props.onFolderIn(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}
