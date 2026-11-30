import { useEffect, useRef } from "react";
import { fileUri, monaco } from "./monaco";
import type { TextRange } from "./places";
import { useDarkMode } from "./theme";

/** A problem Flukt found, to mark where it is. */
export interface Problem {
  message: string;
  range: TextRange;
}

interface Props {
  /** The file's path in the project, which picks its schema. */
  path: string;
  value: string;
  onChange: (value: string) => void;
  /** Ctrl+Enter (Cmd+Enter on a Mac). */
  onRun: () => void;
  problem: Problem | null;
}

/** Monaco on one file. A new path or value from outside replaces the text. */
export function Editor({ path, value, onChange, onRun, problem }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const callbacks = useRef({ onChange, onRun });
  const dark = useDarkMode();

  useEffect(() => {
    callbacks.current = { onChange, onRun };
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
    });
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => callbacks.current.onRun());
    const listener = e.onDidChangeModelContent(() => callbacks.current.onChange(e.getValue()));
    editor.current = e;
    return () => {
      listener.dispose();
      e.getModel()?.dispose();
      e.dispose();
      editor.current = null;
    };
  }, []);

  // A model per file, so that the schema follows its path.
  useEffect(() => {
    const e = editor.current;
    if (!e) return;
    const uri = fileUri(path);
    const current = e.getModel();
    if (current?.uri.toString() !== uri.toString()) {
      current?.dispose();
      const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(value, "json", uri);
      e.setModel(model);
    } else if (current.getValue() !== value) {
      // pushEditOperations keeps the change in the undo history, unlike setValue.
      current.pushEditOperations([], [{ range: current.getFullModelRange(), text: value }], () => null);
    }
  }, [path, value]);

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
  }, [problem, path]);

  useEffect(() => {
    monaco.editor.setTheme(dark ? "vs-dark" : "vs");
  }, [dark]);

  return <div className="editor" ref={host} data-testid="editor" data-problem-line={problem?.range.startLine} />;
}
