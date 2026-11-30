import { useEffect, useRef } from "react";
import { languageOf } from "../project/files";
import { fileUri, inScope, monaco } from "./monaco";
import type { TextRange } from "./places";
import { useDarkMode } from "./theme";

/** A problem Flukt found, to mark where it is. */
export interface Problem {
  message: string;
  range: TextRange;
}

interface Props {
  /** New each time a project opens (see fileUri). */
  scope: number;
  /** The file's path in the project, which picks its language and schema. */
  path: string;
  value: string;
  onChange: (path: string, value: string) => void;
  /** Ctrl+Enter (Cmd+Enter on a Mac). */
  onRun: () => void;
  /** Flukt's problem in this file, if any. */
  problem: Problem | null;
}

/**
 * Monaco on the project's files, one at a time. Each file keeps its own model, with its undo
 * history and where it was scrolled to, while the project is open. A new value from outside
 * replaces the file's text as an edit, which can be undone.
 */
export function Editor({ scope, path, value, onChange, onRun, problem }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const callbacks = useRef({ onChange, onRun, path });
  const views = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>());
  const dark = useDarkMode();

  useEffect(() => {
    callbacks.current = { onChange, onRun, path };
  });

  useEffect(() => {
    if (!host.current) return;
    const e = monaco.editor.create(host.current, {
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      tabSize: 2,
      scrollBeyondLastLine: false,
      fixedOverflowWidgets: true,
      ariaLabel: "Configuration",
      model: null,
    });
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => callbacks.current.onRun());
    const listener = e.onDidChangeModelContent(() => {
      const model = e.getModel();
      if (model) callbacks.current.onChange(callbacks.current.path, model.getValue());
    });
    editor.current = e;
    return () => {
      listener.dispose();
      e.dispose();
      editor.current = null;
      for (const m of monaco.editor.getModels()) if (m.uri.scheme === "file") m.dispose();
    };
  }, []);

  // A model per file: a file shown again comes back as it was left.
  useEffect(() => {
    const e = editor.current;
    if (!e) return;
    const uri = fileUri(scope, path);
    const current = e.getModel();
    if (current?.uri.toString() !== uri.toString()) {
      if (current) views.current.set(current.uri.toString(), e.saveViewState());
      // The models of a project opened before are no longer needed.
      for (const m of monaco.editor.getModels()) {
        if (m.uri.scheme === "file" && !inScope(m.uri, scope)) {
          views.current.delete(m.uri.toString());
          m.dispose();
        }
      }
      const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(value, languageOf(path), uri);
      if (model.getValue() !== value) {
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null);
      }
      e.setModel(model);
      e.updateOptions({ ariaLabel: `Editor: ${path}` });
      const view = views.current.get(uri.toString());
      if (view) e.restoreViewState(view);
    } else if (current.getValue() !== value) {
      // pushEditOperations keeps the change in the undo history, unlike setValue.
      current.pushEditOperations([], [{ range: current.getFullModelRange(), text: value }], () => null);
    }
  }, [scope, path, value]);

  // Flukt's problem, marked where it is, beside the schema's marks.
  useEffect(() => {
    const model = editor.current?.getModel();
    if (!model) return;
    monaco.editor.setModelMarkers(
      model,
      "flukt",
      problem
        ? [
            {
              severity: monaco.MarkerSeverity.Error,
              message: problem.message,
              source: "Flukt",
              startLineNumber: problem.range.startLine,
              startColumn: problem.range.startColumn,
              endLineNumber: problem.range.endLine,
              endColumn: problem.range.endColumn,
            },
          ]
        : [],
    );
  }, [problem, path, scope]);

  useEffect(() => {
    monaco.editor.setTheme(dark ? "vs-dark" : "vs");
  }, [dark]);

  return (
    <div
      className="editor"
      ref={host}
      data-testid="editor"
      data-path={path}
      data-problem-line={problem?.range.startLine}
    />
  );
}
