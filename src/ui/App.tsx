import { useCallback, useEffect, useRef, useState } from "react";
import { Engine, type RunHandle } from "../engine/engine";
import { errorMessage } from "../engine/runner";
import type { CheckResult, FluktInfo, Progress, Project, RunResult } from "../engine/types";
import { descriptionOf, examples, loadExample } from "../project/examples";
import { ChartPanel, chooseColumns, type ChartChoice } from "./ChartPanel";
import { Editor } from "./Editor";
import { EventLog } from "./EventLog";
import { RunBar, type EngineState } from "./RunBar";
import { Splitter } from "./Splitter";

/** How long typing must pause before the configuration is checked, in milliseconds. */
const checkDelayMs = 500;

export function App() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [engineError, setEngineError] = useState("");
  const [info, setInfo] = useState<FluktInfo | null>(null);

  const [exampleFile, setExampleFile] = useState(examples[0]?.file ?? "");
  const [project, setProject] = useState<Project | null>(null);
  const [original, setOriginal] = useState("");
  const [text, setText] = useState("");

  const [run, setRun] = useState<RunHandle | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [choice, setChoice] = useState<ChartChoice | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [split, setSplit] = useState(0.5);

  // Flukt starts once; the strict mode of development starts and ends it twice.
  useEffect(() => {
    let started: Engine | null = null;
    let cancelled = false;
    Engine.start().then(
      (e) => {
        if (cancelled) {
          e.dispose();
          return;
        }
        started = e;
        setEngine(e);
        setInfo(e.info);
      },
      (e: unknown) => {
        if (!cancelled) setEngineError(errorMessage(e));
      },
    );
    return () => {
      cancelled = true;
      started?.dispose();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadExample(exampleFile).then(
      (p) => {
        if (cancelled) return;
        const main = p.files[p.main] ?? "";
        setProject(p);
        setOriginal(main);
        setText(main);
        setResult(null);
        setChoice(null);
        setCheck(null);
      },
      (e: unknown) => {
        if (!cancelled) setEngineError(errorMessage(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [exampleFile]);

  const current = useCallback(
    (): Project | null => (project ? { main: project.main, files: { ...project.files, [project.main]: text } } : null),
    [project, text],
  );

  // Checking while typing: the worker sets the configuration up shortly after typing stops.
  const latestCheck = useRef(0);
  useEffect(() => {
    const p = current();
    if (!engine || !p) return;
    const ticket = ++latestCheck.current;
    const timer = setTimeout(() => {
      void engine.check(p).then((c) => {
        if (ticket === latestCheck.current) setCheck(c);
      });
    }, checkDelayMs);
    return () => clearTimeout(timer);
  }, [engine, current]);

  // Opening another example begins a new generation; a run of an earlier one shows nothing.
  const generation = useRef(0);

  const startRun = useCallback(() => {
    const p = current();
    if (!engine || !p || run) return;
    const started = generation.current;
    const example = examples.find((e) => e.file === exampleFile) ?? null;
    setProgress(null);
    const handle = engine.run(p, setProgress);
    setRun(handle);
    void handle.result.then((r) => {
      setRun(null);
      if (started !== generation.current) return;
      setResult(r);
      setCheck(null);
      setChoice((previous) => chooseColumns(r, previous, example));
    });
  }, [engine, current, run, exampleFile]);

  const chooseExample = (file: string) => {
    if (text !== original && !window.confirm(`Discard your changes to ${exampleFile}?`)) return;
    ++generation.current;
    run?.stop();
    setExampleFile(file);
  };

  const state: EngineState = engineError && !engine ? "broken" : !engine ? "loading" : run ? "running" : "ready";
  const example = examples.find((e) => e.file === exampleFile);

  return (
    <div className="app">
      <header className="top">
        <h1>WebFlukt</h1>
        <label className="example">
          <span>Example</span>
          <select value={exampleFile} onChange={(e) => chooseExample(e.target.value)} data-testid="example">
            {examples.map((e) => (
              <option key={e.file} value={e.file}>
                {e.title}
              </option>
            ))}
          </select>
        </label>
        <span className="file" title={example ? descriptionOf(original) : ""}>
          {project?.main}
          {text !== original ? " (changed)" : ""}
        </span>
        <span className="version" data-testid="version">
          {info ? `Flukt ${info.version} (${info.revision})` : ""}
        </span>
      </header>
      <main className="work" style={{ gridTemplateColumns: `${split}fr auto ${1 - split}fr` }}>
        <section className="panel" aria-label="Configuration">
          {project && <Editor path={project.main} value={text} onChange={setText} onRun={startRun} />}
        </section>
        <Splitter value={split} onChange={setSplit} label="Width of the editor" />
        <ChartPanel result={result} choice={choice} onChoice={setChoice} />
      </main>
      <footer className="bottom">
        <RunBar
          engine={state}
          engineError={engineError}
          progress={progress}
          result={result}
          check={check}
          onRun={startRun}
          onStop={() => run?.stop()}
        />
        <EventLog result={result} />
      </footer>
    </div>
  );
}
