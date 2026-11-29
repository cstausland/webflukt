import { useEffect, useRef } from "react";
import { fileUri, monaco } from "./monaco";
import { useDarkMode } from "./theme";

interface Props {
  /** The file's path in the project, which picks its schema. */
  path: string;
  value: string;
  onChange: (value: string) => void;
  /** Ctrl+Enter (Cmd+Enter on a Mac). */
  onRun: () => void;
}

/** Monaco on one file. A new path or value from outside replaces the text. */
export function Editor({ path, value, onChange, onRun }: Props) {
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
      current.setValue(value);
    }
  }, [path, value]);

  useEffect(() => {
    monaco.editor.setTheme(dark ? "vs-dark" : "vs");
  }, [dark]);

  return <div className="editor" ref={host} data-testid="editor" />;
}
