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
 * Monaco's dark theme, with comments in a lighter green: its own, #608b4e on #1e1e1e, has a
 * contrast of 4.2 to 1, below the 4.5 that WCAG asks of text this size. #6a9955, the colour of
 * comments in VS Code's present dark theme, has 5.0.
 */
monaco.editor.defineTheme("webflukt-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [{ token: "comment", foreground: "6a9955" }],
  colors: {},
});

const leaveHint = "Tab moves on from here. After other keys, Tab indents: press Esc, then Tab, to leave.";
const hintShownMs = 8000;

/**
 * The keyboard's way through the editor. Tab indents in Monaco, so a keyboard user who tabs into
 * it would be caught there. So when the editor gains the focus from the keyboard, rather than
 * from a press on it, Tab (or Shift+Tab) moves on until another key is pressed, and a note in
 * its corner says so. After that, as in CodeMirror, Escape, then Tab, moves on. Monaco's own
 * Ctrl+M works too. Pressed with a mouse, a pen or a finger, the editor behaves as before.
 */
function keyboardWayOut(e: monaco.editor.IStandaloneCodeEditor): monaco.IDisposable {
  const hint = document.createElement("div");
  hint.className = "editor-hint";
  hint.setAttribute("role", "status");
  hint.hidden = true;
  const widget: monaco.editor.IOverlayWidget = {
    getId: () => "webflukt.leave-hint",
    getDomNode: () => hint,
    getPosition: () => ({ preference: monaco.editor.OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER }),
  };
  e.addOverlayWidget(widget);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hide = () => {
    clearTimeout(timer);
    hint.hidden = true;
    hint.textContent = "";
  };
  const tabMovesOn = (on: boolean) => {
    if (e.getOption(monaco.editor.EditorOption.tabFocusMode) !== on) e.updateOptions({ tabFocusMode: on });
  };

  let pressed = false;
  const container = e.getContainerDomNode();
  const onPointer = () => {
    pressed = true;
  };
  container.addEventListener("pointerdown", onPointer, { capture: true });
  const focus = e.onDidFocusEditorText(() => {
    if (!pressed) {
      tabMovesOn(true);
      hint.hidden = false;
      hint.textContent = leaveHint;
      clearTimeout(timer);
      timer = setTimeout(hide, hintShownMs);
    }
    pressed = false;
  });
  const modifiers = [monaco.KeyCode.Shift, monaco.KeyCode.Ctrl, monaco.KeyCode.Alt, monaco.KeyCode.Meta];
  const keys = e.onKeyDown((k) => {
    if (k.keyCode === monaco.KeyCode.Escape) tabMovesOn(true);
    else if (k.keyCode !== monaco.KeyCode.Tab && !modifiers.includes(k.keyCode) && !k.ctrlKey && !k.metaKey && !k.altKey) {
      tabMovesOn(false);
      hide();
    }
  });
  const blur = e.onDidBlurEditorText(() => {
    pressed = false;
    tabMovesOn(false);
    hide();
  });
  return {
    dispose() {
      hide();
      container.removeEventListener("pointerdown", onPointer, { capture: true });
      keys.dispose();
      focus.dispose();
      blur.dispose();
      e.removeOverlayWidget(widget);
    },
  };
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
    const leaving = keyboardWayOut(e);
    editor.current = e;
    return () => {
      leaving.dispose();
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
    monaco.editor.setTheme(dark ? "webflukt-dark" : "vs");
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
