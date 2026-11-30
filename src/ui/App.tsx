import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Engine, type RunHandle } from "../engine/engine";
import { copyRecorderInto, freeRecorderName, parseConfiguration } from "../engine/recorder";
import { errorMessage } from "../engine/runner";
import type {
  CheckResult, FluktInfo, Progress, Project, RecordingFormat, RunResult, UnitConversion, VariableInfo,
} from "../engine/types";
import { descriptionOf, examples, loadExample } from "../project/examples";
import { ChartsPanel, earlierRunsShown } from "./ChartsPanel";
import type { ChartSpec, DrawnRun } from "./ChartView";
import { Editor, type Problem } from "./Editor";
import { EventLog } from "./EventLog";
import { setVocabulary } from "./monaco";
import { OutputsPanel } from "./OutputsPanel";
import { rangeOf } from "./places";
import { RunBar, type EngineState } from "./RunBar";
import { columnOf, LiveRun, ownRecordedNames, type RunData, type RunRecord } from "./series";
import { Splitter } from "./Splitter";
import { useViewportHeight, useViewportWidth } from "./theme";
import { defaultUnit } from "./units";
import { partIndex } from "./variables";

/** How long typing must pause before the configuration is checked, in milliseconds. */
const checkDelayMs = 500;
/** The smallest sizes of the panels, and the width of a splitter, in CSS pixels. */
const panelMinWidth = 180;
const chartsMinWidth = 260;
const splitterWidth = 6;
const logMinHeight = 40;
const workMinHeight = 260;
/** How many unpinned runs the list of runs keeps. */
const runsKept = 8;

type Tab = "editor" | "outputs" | "charts";

const conversionKey = (from: string, to: string) => `${from}\u0000${to}`;
const identity: UnitConversion = { scale: 1, offset: 0 };

const mimeTypes: Record<RecordingFormat, string> = {
  csv: "text/csv",
  json: "application/json",
  parquet: "application/vnd.apache.parquet",
  mat: "application/x-matlab-data",
};

function save(data: BlobPart, type: string, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** The runs list with a new run: pinned runs stay, and the latest few unpinned ones. */
function withRun(history: RunRecord[], run: RunRecord): RunRecord[] {
  const all = [...history, run];
  const unpinned = all.filter((r) => !r.pinned);
  const dropped = new Set(unpinned.slice(0, Math.max(0, unpinned.length - runsKept)).map((r) => r.number));
  return all.filter((r) => !dropped.has(r.number));
}

export function App() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [engineError, setEngineError] = useState("");
  const [info, setInfo] = useState<FluktInfo | null>(null);

  const [exampleFile, setExampleFile] = useState(examples[0]?.file ?? "");
  const [project, setProject] = useState<Project | null>(null);
  const [original, setOriginal] = useState("");
  const [text, setText] = useState("");

  const [variables, setVariables] = useState<VariableInfo[] | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);

  const [charts, setCharts] = useState<ChartSpec[]>([]);
  const [chosen, setChosen] = useState(1);
  const nextChartId = useRef(2);
  const [units, setUnits] = useState<Record<string, string>>({});
  const [conversions, setConversions] = useState<Record<string, UnitConversion | null>>({});

  const [handle, setHandle] = useState<RunHandle | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [live, setLive] = useState<RunData | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [history, setHistory] = useState<RunRecord[]>([]);
  /** The number of the run whose simulation the worker keeps, for downloads. */
  const [kept, setKept] = useState<number | null>(null);
  const runCount = useRef(0);
  // Opening another example begins a new generation; a run of an earlier one shows nothing.
  const generation = useRef(0);

  // The sizes of the panels, which the splitters between them set.
  const viewportWidth = useViewportWidth();
  const viewportHeight = useViewportHeight();
  const [editorWidth, setEditorWidth] = useState(() => Math.round(window.innerWidth * 0.38));
  const [outputsWidth, setOutputsWidth] = useState(304);
  const [logHeight, setLogHeight] = useState(() => Math.round(window.innerHeight * 0.2));
  const [tab, setTab] = useState<Tab>("editor");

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
        const example = examples.find((e) => e.file === exampleFile);
        setProject(p);
        setOriginal(main);
        setText(main);
        setVariables(null);
        setCheck(null);
        setResult(null);
        setHistory([]);
        setKept(null);
        setLive(null);
        runCount.current = 0;
        nextChartId.current = 2;
        setCharts([{ id: 1, x: example?.x ?? "time", ys: example ? [example.y] : [] }]);
        setChosen(1);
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

  // What the editor completes and the Outputs panel lists: the model's variables once it is set
  // up, Flukt's built-in ones until then.
  const builtins = info?.builtins;
  const listed = useMemo(() => variables ?? builtins ?? [], [variables, builtins]);
  const parts = useMemo(() => partIndex(listed), [listed]);
  useEffect(() => {
    setVocabulary(partIndex([...(builtins ?? []), ...(variables ?? [])]));
  }, [builtins, variables]);

  // Checking while typing: the worker sets the configuration up shortly after typing stops.
  const latestCheck = useRef(0);
  useEffect(() => {
    const p = current();
    if (!engine || !p) return;
    const ticket = ++latestCheck.current;
    const timer = setTimeout(() => {
      void engine.check(p).then((c) => {
        if (ticket !== latestCheck.current) return;
        setCheck(c);
        if (c.ok) setVariables(c.variables);
      });
    }, checkDelayMs);
    return () => clearTimeout(timer);
  }, [engine, current]);

  // What the app's recorder records: every output on a chart, and time.
  const record = useMemo(() => {
    const names = new Set(["time"]);
    for (const c of charts) for (const n of [c.x, ...c.ys]) names.add(n);
    return [...names].filter((n) => n === "time" || !variables || parts.has(n));
  }, [charts, parts, variables]);

  const latest = history[history.length - 1];

  // What a run needs, as of the last render, for starting runs from callbacks.
  const now = useRef({ engine, current, text, record, handle });
  useEffect(() => {
    now.current = { engine, current, text, record, handle };
  });

  /** Starts a run, recording `recordNow` if given (else the charts' outputs as last rendered). */
  const startRun = useCallback(function launch(recordNow?: string[]) {
    const { engine, current, text, record, handle } = now.current;
    const p = current();
    if (!engine || !p || handle) return;
    const started = generation.current;
    const config = parseConfiguration(text);
    const liveRun = new LiveRun(config ? freeRecorderName(config) : null);
    setProgress(null);
    setLive(liveRun.snapshot());
    setKept(null);
    const h = engine.run({ project: p, record: recordNow ?? record }, (prog) => {
      if (started !== generation.current) return;
      liveRun.append(prog.rows);
      setLive(liveRun.snapshot());
      setProgress(prog);
    });
    now.current.handle = h;
    setHandle(h);
    void h.result.then((r) => {
      now.current.handle = null;
      setHandle(null);
      setLive(null);
      setProgress(null);
      if (started !== generation.current) return;
      setResult(r);
      setCheck(null);
      if (r.status !== "invalid") {
        const number = ++runCount.current;
        setHistory((list) => withRun(list, { number, result: r, pinned: false }));
        setKept(number);
        if (r.variables.length > 0) setVariables(r.variables);
      }
      // Outputs ticked during the run, which it did not record.
      if (runAgain.current) {
        runAgain.current = false;
        launch();
      }
    });
  }, []);
  const runAgain = useRef(false);

  /** Whether plotting `names` needs another run: there was a run, and it did not record them. */
  const needsRun = (names: string[]) => !!latest && names.some((n) => !columnOf(latest.result, n));

  const changeChart = (spec: ChartSpec) => {
    const before = charts.find((c) => c.id === spec.id);
    const next = charts.map((c) => (c.id === spec.id ? spec : c));
    setCharts(next);
    const added = [spec.x, ...spec.ys].filter((n) => n !== before?.x && !before?.ys.includes(n));
    if (!needsRun(added)) return;
    if (handle) {
      runAgain.current = true;
    } else {
      const names = new Set(["time"]);
      for (const c of next) for (const n of [c.x, ...c.ys]) names.add(n);
      startRun([...names].filter((n) => n === "time" || !variables || parts.has(n)));
    }
  };

  const chosenChart = charts.find((c) => c.id === chosen) ?? charts[0];
  const toggle = (name: string) => {
    if (!chosenChart) return;
    const on = !chosenChart.ys.includes(name);
    changeChart({ ...chosenChart, ys: on ? [...chosenChart.ys, name] : chosenChart.ys.filter((y) => y !== name) });
  };

  const addChart = () => {
    const id = nextChartId.current++;
    setCharts((list) => [...list, { id, x: "time", ys: [] }]);
    setChosen(id);
  };
  const removeChart = (id: number) => {
    const rest = charts.filter((c) => c.id !== id);
    setCharts(rest);
    if (chosen === id && rest[0]) setChosen(rest[0].id);
  };

  // The runs a chart draws: the one going on, or the latest; the few before it faintly; pinned
  // ones dashed.
  const drawn = useMemo((): DrawnRun[] => {
    const out: DrawnRun[] = [];
    if (live) out.push({ data: live, kind: "current", label: "running" });
    else if (latest) out.push({ data: latest.result, kind: "current", label: `#${latest.number}` });
    const before = live ? history : history.slice(0, -1);
    const pinned = before.filter((r) => r.pinned);
    const earlier = before.filter((r) => !r.pinned).slice(-earlierRunsShown);
    for (const r of [...earlier].reverse()) out.push({ data: r.result, kind: "earlier", label: `#${r.number}` });
    for (const r of pinned) out.push({ data: r.result, kind: "pinned", label: `#${r.number}, pinned` });
    return out;
  }, [live, latest, history]);

  // Conversions for the units the charts show, asked of Flukt as they are needed.
  useEffect(() => {
    if (!engine) return;
    const wanted = new Set<string>();
    for (const c of charts) {
      for (const n of [c.x, ...c.ys]) {
        for (const r of drawn) {
          const from = columnOf(r.data, n)?.unit ?? parts.get(n)?.unit;
          if (from === undefined) continue;
          const to = units[n] ?? defaultUnit(parts.get(n)?.unit ?? from);
          if (from !== to) wanted.add(conversionKey(from, to));
        }
      }
    }
    for (const key of wanted) {
      if (key in conversions) continue;
      const [from, to] = key.split("\u0000") as [string, string];
      void engine.conversion(from, to).then((c) => setConversions((all) => ({ ...all, [key]: c })));
    }
  }, [engine, charts, drawn, parts, units, conversions]);

  const conversion = useCallback(
    (from: string, to: string) => (from === to ? identity : conversions[conversionKey(from, to)]),
    [conversions],
  );

  const pin = (number: number) =>
    setHistory((list) => list.map((r) => (r.number === number ? { ...r, pinned: !r.pinned } : r)));

  const base = exampleFile.replace(/\.jsonc?$/, "");
  const download = (recorder: string, format: RecordingFormat) => {
    if (!engine) return;
    engine.recording(recorder, format).then(
      (data) => save(data as BlobPart, mimeTypes[format], `${base}-${recorder}.${format}`),
      (e: unknown) => setEngineError(errorMessage(e)),
    );
  };
  const downloads = latest && kept === latest.number && !handle ? Object.keys(latest.result.recordings) : [];

  const copyRecorder = () => {
    const config = parseConfiguration(text);
    if (config) setText(copyRecorderInto(text, record, freeRecorderName(config)));
  };

  // Flukt's problem with the configuration, marked in the editor where it is.
  const problem = useMemo((): Problem | null => {
    const found = check
      ? check.ok
        ? null
        : { message: check.error, place: check.place }
      : result?.status === "invalid"
        ? { message: result.message, place: result.place ?? {} }
        : null;
    const range = found && rangeOf(text, found.place);
    return found && range ? { message: found.message, range } : null;
  }, [check, result, text]);

  const chooseExample = (file: string) => {
    if (text !== original && !window.confirm(`Discard your changes to ${exampleFile}?`)) return;
    ++generation.current;
    handle?.stop();
    setExampleFile(file);
  };

  const state: EngineState = engineError && !engine ? "broken" : !engine ? "loading" : handle ? "running" : "ready";
  const example = examples.find((e) => e.file === exampleFile);
  const chartName = `Chart ${Math.max(1, charts.findIndex((c) => c.id === chosenChart?.id) + 1)}`;
  const shownRun = latest?.result ?? null;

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
      <nav className="tabs" aria-label="Panels">
        {(["editor", "outputs", "charts"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t === "editor" ? "Configuration" : t === "outputs" ? "Outputs" : "Charts"}
          </button>
        ))}
      </nav>
      <main
        className="work"
        data-tab={tab}
        style={{
          gridTemplateColumns: `minmax(0, ${editorWidth}px) auto minmax(0, ${outputsWidth}px) auto minmax(${chartsMinWidth}px, 1fr)`,
        }}
      >
        <section className="panel editor-panel" aria-label="Configuration">
          {project && <Editor path={project.main} value={text} onChange={setText} onRun={() => startRun()} problem={problem} />}
        </section>
        <Splitter
          between="columns"
          value={editorWidth}
          min={panelMinWidth}
          max={Math.max(panelMinWidth, viewportWidth - outputsWidth - chartsMinWidth - 2 * splitterWidth)}
          onChange={setEditorWidth}
          label="Width of the configuration"
        />
        <OutputsPanel
          variables={listed}
          ofModel={variables !== null}
          recordedByConfiguration={shownRun ? ownRecordedNames(shownRun) : new Set()}
          ticked={new Set(chosenChart?.ys ?? [])}
          chartName={chartName}
          onToggle={toggle}
          onCopyRecorder={record.length > 1 && parseConfiguration(text) ? copyRecorder : null}
        />
        <Splitter
          between="columns"
          value={outputsWidth}
          min={panelMinWidth}
          max={Math.max(panelMinWidth, viewportWidth - editorWidth - chartsMinWidth - 2 * splitterWidth)}
          onChange={setOutputsWidth}
          label="Width of the outputs"
        />
        <ChartsPanel
          charts={charts}
          chosen={chosenChart?.id ?? 0}
          runs={drawn}
          events={live ? [] : (shownRun?.events ?? [])}
          parts={parts}
          units={units}
          conversion={conversion}
          history={history}
          onChoose={setChosen}
          onChange={changeChart}
          onAdd={addChart}
          onRemove={removeChart}
          onUnit={(name, unit) => setUnits((all) => ({ ...all, [name]: unit }))}
          onPin={pin}
          downloads={downloads}
          onDownload={download}
          baseName={base}
        />
      </main>
      <Splitter
        between="rows"
        value={logHeight}
        min={logMinHeight}
        max={Math.max(logMinHeight, viewportHeight - workMinHeight)}
        onChange={setLogHeight}
        label="Height of the events"
      />
      <footer className="bottom" style={{ "--log-height": `${logHeight}px` } as CSSProperties}>
        <RunBar
          engine={state}
          engineError={engineError}
          progress={progress}
          result={result}
          check={check}
          onRun={() => startRun()}
          onStop={() => handle?.stop()}
        />
        <EventLog result={result} />
      </footer>
    </div>
  );
}
