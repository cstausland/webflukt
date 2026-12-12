import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Engine, type RunHandle } from "../engine/engine";
import { copyRecorderInto, freeRecorderName, parseConfiguration } from "../engine/recorder";
import { errorMessage } from "../engine/runner";
import type {
  CheckResult, FluktInfo, Progress, Project, RecordingFormat, RunResult, UnitConversion, VariableInfo,
} from "../engine/types";
import { descriptionOf, examples, loadExample } from "../project/examples";
import {
  baseName, cleanPath, gather, guessMain, isJson, jsonKind, sameFiles, schemaReference, textFiles,
  type FileEntry, type Files, type Gathered,
} from "../project/files";
import { fetchDataFile, withData } from "../project/datafetch";
import { dataNeeds } from "../project/datafiles";
import { chosenFiles, droppedFiles, readPicked, type Picked, type PickedFiles } from "../project/picked";
import {
  exampleId, exampleOf, freeName, infoOf, newProjectId, safeFileName, type ProjectInfo, type ProjectView,
  type StoredProject,
} from "../project/project";
import { maxLinkLength, shareHash, sharedIn } from "../project/share";
import { openStore, type ProjectStore } from "../project/store";
import { isZip, unzipFiles, zipProject } from "../project/zip";
import { ChartsPanel } from "./ChartsPanel";
import type { ChartSpec, DrawnRun } from "./ChartView";
import { DataFilesBar, type DataState } from "./DataFilesBar";
import { Editor, type Problem } from "./Editor";
import { EventList, EventLog } from "./EventLog";
import { FileTabs } from "./FileTabs";
import { focusFold, Rail, type Foldable } from "./Fold";
import { Menu } from "./Menu";
import { fileUri, setSchemaUses, setVocabulary, type SchemaUse } from "./monaco";
import { OutputsPanel } from "./OutputsPanel";
import { rangeOf } from "./places";
import { ProjectBar } from "./ProjectBar";
import { recall, remember } from "./remember";
import { RunBar } from "./RunBar";
import { columnOf, LiveRun, ownRecordedNames, type RunData, type RunRecord } from "./series";
import { ShareDialog } from "./ShareDialog";
import { nothingToRun, runStatus, type EngineState } from "./status";
import { Splitter } from "./Splitter";
import { isNarrow, useNarrow, useViewportHeight, useViewportWidth } from "./theme";
import { defaultUnit } from "./units";
import { partIndex } from "./variables";

/** How long typing must pause before the configuration is checked, in milliseconds. */
const checkDelayMs = 500;
/** How long changes wait before they are kept in the browser, in milliseconds. */
const saveDelayMs = 400;
/** The smallest sizes of the panels, and the width of a splitter, in CSS pixels. */
const panelMinWidth = 180;
const chartsMinWidth = 260;
const splitterWidth = 6;
/** The width of a folded panel's strip, as in app.css. */
const railWidth = 28;
const logMinHeight = 40;
const workMinHeight = 260;
/** Below this width, a first visit starts with the Outputs panel folded, so that the chart has
 *  room beside the configuration: three columns in 900 to 1200 px leave it about 280 px. */
const outputsFoldedBelow = 1200;
/** How many runs the list of runs keeps, besides those ticked to be drawn. */
const runsKept = 8;
/** Files longer than this, in characters, are given to Flukt but not shown in the editor. */
const maxEditorLength = 4_000_000;

/** The panels of narrow screens, one at a time. */
type Tab = "editor" | "outputs" | "charts" | "events";
const tabNames: Record<Tab, string> = { editor: "Configuration", outputs: "Outputs", charts: "Charts", events: "Events" };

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

/** The runs list with a new run: the runs ticked to be drawn stay, and the latest few others. */
function withRun(history: RunRecord[], run: RunRecord): RunRecord[] {
  const all = [...history, run];
  const others = all.filter((r) => !r.shown);
  const dropped = new Set(others.slice(0, Math.max(0, others.length - runsKept)).map((r) => r.number));
  return all.filter((r) => !dropped.has(r.number));
}

/** How the app shows a project, as the project keeps it. */
function viewOf(charts: ChartSpec[], units: Record<string, string>, file: string): ProjectView {
  return { charts: charts.map(({ x, ys }) => ({ x, ys })), units, file };
}

/** A list of paths for a message, shortened when long. */
function listed(paths: string[], most = 4): string {
  return paths.length <= most ? paths.join(", ") : `${paths.slice(0, most).join(", ")} and ${paths.length - most} more`;
}

/** How the panels are laid out on wide screens, kept for the next visit. */
interface Layout {
  editorWidth: number;
  outputsWidth: number;
  logHeight: number;
  editorFolded: boolean;
  outputsFolded: boolean;
  eventsOpen: boolean;
}

function recalledLayout(): Partial<Layout> {
  const l = recall("layout");
  if (l === null || typeof l !== "object") return {};
  const out: Partial<Layout> = {};
  for (const k of ["editorWidth", "outputsWidth", "logHeight"] as const) {
    const v = (l as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
  }
  for (const k of ["editorFolded", "outputsFolded", "eventsOpen"] as const) {
    const v = (l as Record<string, unknown>)[k];
    if (typeof v === "boolean") out[k] = v;
  }
  return out;
}

interface Notice {
  text: string;
  bad: boolean;
}

export function App() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [engineError, setEngineError] = useState("");
  const [info, setInfo] = useState<FluktInfo | null>(null);

  // The projects in this browser, the open one, and for an example Flukt's version of its files.
  const store = useRef<ProjectStore | null>(null);
  const [lasting, setLasting] = useState(true);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [project, setProject] = useState<StoredProject | null>(null);
  const [original, setOriginal] = useState<Files | null>(null);
  /** The file in the editor. */
  const [shown, setShown] = useState("");
  /** New each time a project opens, for the editor's models. */
  const [scope, setScope] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);

  const [variables, setVariables] = useState<VariableInfo[] | null>(null);
  /** Flukt's last check of the configuration Run runs, with that configuration's path. */
  const [check, setCheck] = useState<(CheckResult & { main: string }) | null>(null);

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
  // Opening another project begins a new generation; a run of an earlier one shows nothing.
  const generation = useRef(0);

  // The sizes of the panels, which the splitters between them set; the configuration and the
  // outputs folded away to strips at their side; and whether the events under the run bar are
  // open. All are for wide screens, and kept for the next visit. Narrow screens show one panel at
  // a time instead.
  const viewportWidth = useViewportWidth();
  const viewportHeight = useViewportHeight();
  const narrow = useNarrow();
  const [recalled] = useState(recalledLayout);
  const [editorWidth, setEditorWidth] = useState(() => recalled.editorWidth ?? Math.round(window.innerWidth * 0.38));
  const [outputsWidth, setOutputsWidth] = useState(() => recalled.outputsWidth ?? 304);
  const [logHeight, setLogHeight] = useState(() => recalled.logHeight ?? Math.round(window.innerHeight * 0.2));
  const [editorFolded, setEditorFolded] = useState(recalled.editorFolded ?? false);
  const [outputsFolded, setOutputsFolded] = useState(recalled.outputsFolded ?? window.innerWidth < outputsFoldedBelow);
  const [eventsOpen, setEventsOpen] = useState(recalled.eventsOpen ?? false);
  const [tab, setTab] = useState<Tab>("editor");
  useEffect(() => {
    const layout: Layout = { editorWidth, outputsWidth, logHeight, editorFolded, outputsFolded, eventsOpen };
    const timer = setTimeout(() => remember("layout", layout), 300);
    return () => clearTimeout(timer);
  }, [editorWidth, outputsWidth, logHeight, editorFolded, outputsFolded, eventsOpen]);
  const fold = (panel: Foldable, folded: boolean) => {
    (panel === "editor" ? setEditorFolded : setOutputsFolded)(folded);
    focusFold(panel, folded);
  };
  const editorAway = editorFolded && !narrow;
  const outputsAway = outputsFolded && !narrow;

  const say = useCallback((text: string, bad = false) => setNotice({ text, bad }), []);
  useEffect(() => {
    if (!notice || notice.bad) return;
    const timer = setTimeout(() => setNotice(null), 10_000);
    return () => clearTimeout(timer);
  }, [notice]);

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

  const main = project?.main ?? "";
  const mainContent = project?.files[main];
  /** The configuration Run runs. */
  const text = typeof mainContent === "string" ? mainContent : "";
  const changed = useMemo(
    () => !!project?.example && !!original && !sameFiles(project.files, original),
    [project, original],
  );

  const current = useCallback(
    (): Project | null =>
      project && typeof project.files[project.main] === "string"
        ? { main: project.main, files: project.files }
        : null,
    [project],
  );

  // Which schema checks each JSON file in the editor.
  useEffect(() => {
    const uses: SchemaUse[] = [];
    for (const [path, content] of Object.entries(project?.files ?? {})) {
      if (!isJson(path) || typeof content !== "string") continue;
      uses.push({ uri: fileUri(scope, path).toString(), kind: jsonKind(content), reference: schemaReference(content) });
    }
    setSchemaUses(uses);
  }, [project, scope]);

  // What the editor completes and the Outputs panel lists: the model's variables once it is set
  // up, Flukt's built-in ones until then.
  const builtins = info?.builtins;
  const outputs = useMemo(() => variables ?? builtins ?? [], [variables, builtins]);
  const parts = useMemo(() => partIndex(outputs), [outputs]);
  useEffect(() => {
    setVocabulary(partIndex([...(builtins ?? []), ...(variables ?? [])]));
  }, [builtins, variables]);

  // Flukt's data files that the project names but lacks (design note, section 6). The hosted
  // ones are fetched as soon as a configuration names them, and given to Flukt with the files.
  const needs = useMemo(() => (project ? dataNeeds(project.files) : []), [project]);
  const [dataStates, setDataStates] = useState<Record<string, DataState>>({});
  const dataStarted = useRef(new Set<string>());
  const dataFailed = useRef(new Set<string>());
  useEffect(() => {
    for (const { file } of needs) {
      const copy = file.hosted;
      if (!copy || dataStarted.current.has(file.name)) continue;
      dataStarted.current.add(file.name);
      let reported = 0;
      fetchDataFile(file, (received, total) => {
        // A hundred steps are enough to show.
        if (received < total && received - reported < total / 100) return;
        reported = received;
        setDataStates((s) => ({ ...s, [file.name]: { state: "loading", received, total } }));
      }).then(
        () => setDataStates((s) => ({ ...s, [file.name]: { state: "ready" } })),
        (e: unknown) => {
          dataFailed.current.add(file.name);
          setDataStates((s) => ({ ...s, [file.name]: { state: "failed", error: errorMessage(e) } }));
        },
      );
    }
  }, [needs]);

  // Checking while typing: the worker sets the configuration up shortly after typing stops.
  const latestCheck = useRef(0);
  useEffect(() => {
    const p = current();
    if (!engine || !p) return;
    const ticket = ++latestCheck.current;
    const timer = setTimeout(() => {
      void withData(p, needs, dataFailed.current)
        .then((full) => engine.check(full))
        .then((c) => {
          if (ticket !== latestCheck.current) return;
          setCheck({ ...c, main: p.main });
          if (c.ok) setVariables(c.variables);
        });
    }, checkDelayMs);
    return () => clearTimeout(timer);
  }, [engine, current, needs]);

  // What the app's recorder records: every output on a chart, and time.
  const record = useMemo(() => {
    const names = new Set(["time"]);
    for (const c of charts) for (const n of [c.x, ...c.ys]) names.add(n);
    return [...names].filter((n) => n === "time" || !variables || parts.has(n));
  }, [charts, parts, variables]);

  const latest = history[history.length - 1];

  // What callbacks of events, timers and the engine need, as of the last render.
  const now = useRef({ engine, current, text, record, handle, project, original, charts, units, shown, projects, needs });
  useEffect(() => {
    now.current = { engine, current, text, record, handle, project, original, charts, units, shown, projects, needs };
  });

  /** Whether a run waits for its data files to come. */
  const [fetching, setFetching] = useState(false);
  const waiting = useRef(false);

  /** Whether the charts take the screen once the run is under way: a run started with Run or
   *  Ctrl+Enter, on a narrow screen. A configuration that cannot run stays in view. */
  const showCharts = useRef(false);

  /** Starts a run, recording `recordNow` if given (else the charts' outputs as last rendered),
   *  once the hosted data files it needs have come. Whether it started. */
  const startRun = useCallback(function launch(recordNow?: string[]): boolean {
    const { engine, current, record, handle, needs } = now.current;
    const project = current();
    if (!engine || !project || handle || waiting.current) return false;
    const started = generation.current;
    waiting.current = true;
    setFetching(true);
    void withData(project, needs, dataFailed.current).then((p) => {
      waiting.current = false;
      setFetching(false);
      if (started === generation.current) go(engine, p, recordNow ?? record);
    });
    return true;

    function chartsShown() {
      if (!showCharts.current) return;
      showCharts.current = false;
      if (isNarrow()) setTab("charts");
    }

    function go(engine: Engine, p: Project, record: string[]) {
      const config = parseConfiguration(now.current.text);
      const liveRun = new LiveRun(config ? freeRecorderName(config) : null);
      setProgress(null);
      setLive(liveRun.snapshot());
      setKept(null);
      const h = engine.run({ project: p, record }, (prog) => {
        if (started !== generation.current) return;
        liveRun.append(prog.rows);
        setLive(liveRun.snapshot());
        setProgress(prog);
        chartsShown();
      });
      now.current.handle = h;
      setHandle(h);
      void h.result.then((r) => {
        now.current.handle = null;
        setHandle(null);
        setLive(null);
        setProgress(null);
        if (started !== generation.current) return;
        if (r.status === "finished" || r.status === "stopped") chartsShown();
        showCharts.current = false;
        setResult(r);
        setCheck(null);
        if (r.status !== "invalid") {
          const number = ++runCount.current;
          setHistory((list) => withRun(list, { number, result: r, shown: false }));
          setKept(number);
          if (r.variables.length > 0) setVariables(r.variables);
        }
        // Outputs ticked during the run, which it did not record.
        if (runAgain.current) {
          runAgain.current = false;
          launch();
        }
      });
    }
  }, []);
  const runAgain = useRef(false);

  /** A run started with Run or Ctrl+Enter. Without a configuration to run, it says so. */
  const runByHand = useCallback(() => {
    if (!now.current.current()) say(nothingToRun, true);
    else if (startRun()) showCharts.current = true;
  }, [startRun, say]);

  // ---- Projects: opening, keeping, and making them (design note, section 5).

  /** What was last kept of the open project, to keep only what changed. */
  const saved = useRef<{ project: StoredProject | null; charts: ChartSpec[]; units: Record<string, string> }>({
    project: null,
    charts: [],
    units: {},
  });

  /** Keeps the open project in the browser now, if it changed since it was last kept. */
  const keepNow = useCallback(() => {
    const { project, original, charts, units, shown } = now.current;
    const s = saved.current;
    if (!store.current || !project || (s.project === project && s.charts === charts && s.units === units)) return;
    saved.current = { project, charts, units };
    const entry: StoredProject = {
      ...project,
      modified: Date.now(),
      view: viewOf(charts, units, shown),
      ...(project.example ? { changed: !!original && !sameFiles(project.files, original) } : {}),
    };
    store.current.save(entry).then(
      () => setProjects((list) => [...list.filter((p) => p.id !== entry.id), infoOf(entry)]),
      (e: unknown) => say(`This browser could not keep the project: ${errorMessage(e)}`, true),
    );
  }, [say]);

  useEffect(() => {
    const s = saved.current;
    if (!project || (s.project === project && s.charts === charts && s.units === units)) return;
    const timer = setTimeout(keepNow, saveDelayMs);
    return () => clearTimeout(timer);
  }, [project, charts, units, keepNow]);

  // Changes still waiting are kept when the page is left or hidden.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") keepNow();
    };
    window.addEventListener("pagehide", keepNow);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", keepNow);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [keepNow]);

  /** Shows a project: its files, its charts as it last had them, and no runs yet. */
  const show = useCallback((p: StoredProject, flukts: Files | null) => {
    ++generation.current;
    now.current.handle?.stop();
    showCharts.current = false;
    const example = examples.find((e) => e.file === p.example);
    const views = p.view?.charts.length ? p.view.charts : [{ x: example?.x ?? "time", ys: example ? [example.y] : [] }];
    const specs = views.map((c, i) => ({ id: i + 1, x: c.x, ys: c.ys }));
    const chosenUnits = p.view?.units ?? {};
    saved.current = { project: p, charts: specs, units: chosenUnits };
    setProject(p);
    setOriginal(flukts);
    setShown(p.view?.file !== undefined && p.view.file in p.files ? p.view.file : p.main);
    setScope((s) => s + 1);
    setVariables(null);
    setCheck(null);
    setResult(null);
    setHistory([]);
    setKept(null);
    setLive(null);
    runCount.current = 0;
    nextChartId.current = specs.length + 1;
    setCharts(specs);
    setChosen(1);
    setUnits(chosenUnits);
    remember("project", p.id);
  }, []);

  const opening = useRef(0);

  /** Opens a project of the browser's, or an example: its copy if it has one, else Flukt's. */
  const openProject = useCallback(
    async (id: string) => {
      const s = store.current;
      if (!s) return;
      keepNow();
      const ticket = ++opening.current;
      try {
        const file = exampleOf(id);
        const example = examples.find((e) => e.file === file);
        if (file !== null && !example) throw new Error(`there is no example ${file}`);
        const flukts = example ? (await loadExample(example.file)).files : null;
        const stored = await s.load(id);
        if (ticket !== opening.current) return;
        if (stored) show(stored, flukts);
        else if (example && flukts) {
          show({ id, name: example.title, example: example.file, changed: false, main: example.file, modified: 0, view: null, files: flukts }, flukts);
        } else throw new Error("it is no longer in this browser");
      } catch (e) {
        say(`The project could not be opened: ${errorMessage(e)}`, true);
      }
    },
    [keepNow, show, say],
  );

  /** Keeps a new project in the browser, and opens it. */
  const addProject = useCallback(
    async (p: StoredProject) => {
      keepNow();
      try {
        await store.current?.save(p);
      } catch (e) {
        say(`This browser could not keep the project: ${errorMessage(e)}`, true);
      }
      setProjects((list) => [...list.filter((q) => q.id !== p.id), infoOf(p)]);
      ++opening.current;
      show(p, null);
    },
    [keepNow, show, say],
  );

  const takenNames = () => now.current.projects.filter((p) => !p.example).map((p) => p.name);

  /** A new project of the user's own from files of a folder or zip file. */
  const projectFrom = async (name: string, gathered: Gathered, skipped: string[] = []) => {
    const left = [...skipped, ...gathered.skipped];
    const paths = Object.keys(gathered.files);
    if (paths.length === 0) {
      say(`There are no files to open${left.length ? `; left out: ${listed(left)}` : ""}.`, true);
      return;
    }
    const main = guessMain(gathered.files) ?? "";
    const p: StoredProject = {
      id: newProjectId(),
      name: freeName(name, takenNames()),
      main,
      modified: Date.now(),
      view: null,
      files: gathered.files,
    };
    await addProject(p);
    say(
      `Opened ${paths.length} file${paths.length === 1 ? "" : "s"} as the project "${p.name}". ` +
        (main ? `Run runs ${main}.` : "None of them is a configuration to run.") +
        (left.length ? ` Left out: ${listed(left)}.` : ""),
      left.length > 0,
    );
  };

  /** A new project of the user's own, without files, for files to be added to. */
  const newProject = async () => {
    const p: StoredProject = {
      id: newProjectId(),
      name: freeName("New project", takenNames()),
      main: "",
      modified: Date.now(),
      view: null,
      files: {},
    };
    await addProject(p);
    say(`Made the project "${p.name}", without files. Rename it in the Project menu.`);
  };

  const openZip = async (file: File) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!isZip(file.name, bytes)) throw new Error(`${file.name} is not a zip file`);
      const gathered = gather(unzipFiles(bytes));
      await projectFrom(gathered.folder ?? file.name.replace(/\.zip$/i, ""), gathered);
    } catch (e) {
      say(`The zip file could not be opened: ${errorMessage(e)}`, true);
    }
  };

  const openPicked = async (picked: PickedFiles, name: string) => {
    try {
      const { entries, skipped } = await readPicked(picked.files);
      const gathered = gather(entries);
      await projectFrom(gathered.folder ?? name, gathered, skipped);
    } catch (e) {
      say(`The folder could not be opened: ${errorMessage(e)}`, true);
    }
  };

  /** Files added to the open project, at its top. */
  const addFiles = async (picked: Picked[]) => {
    const p = now.current.project;
    if (!p) return;
    let entries: FileEntry[];
    let skipped: string[];
    try {
      ({ entries, skipped } = await readPicked(picked.map((f) => ({ ...f, path: baseName(f.path) }))));
    } catch (e) {
      say(`The files could not be read: ${errorMessage(e)}`, true);
      return;
    }
    const gathered = gather(entries);
    const added = Object.keys(gathered.files);
    const replaced = added.filter((path) => path in p.files);
    if (replaced.length > 0 && !window.confirm(`Replace ${listed(replaced)} in the project?`)) return;
    // A project without a configuration to run runs the one added; one with it keeps it.
    const mainAfter = (q: StoredProject, files: Files) =>
      q.main !== "" && q.main in files ? q.main : (guessMain(files) ?? "");
    setProject((q) => {
      if (!q) return q;
      const files = { ...q.files, ...gathered.files };
      return { ...q, files, main: mainAfter(q, files) };
    });
    const main = mainAfter(p, { ...p.files, ...gathered.files });
    const config = guessMain(gathered.files);
    if (added[0]) setShown(main && main !== p.main ? main : added[0]);
    const left = [...skipped, ...gathered.skipped];
    const runs =
      main && main !== p.main ? ` Run runs ${main}.`
      : config && config !== main ? ` Run still runs ${main}: to run ${config}, show it and choose Run in the Files menu.`
      : "";
    say(`Added ${listed(added)}.${runs}${left.length ? ` Left out: ${listed(left)}.` : ""}`, left.length > 0);
  };

  const dropped = async (picked: Promise<PickedFiles>) => {
    let given: PickedFiles;
    try {
      given = await picked;
    } catch (e) {
      say(`The dropped files could not be read: ${errorMessage(e)}`, true);
      return;
    }
    const only = given.files.length === 1 ? given.files[0] : undefined;
    if (!given.folder && only && /\.zip$/i.test(only.file.name)) await openZip(only.file);
    else if (given.folder) await openPicked(given, "Dropped files");
    else if (given.files.length > 0) await addFiles(given.files);
  };

  /** Opens the project of a share link in the address, if it holds one. */
  const receive = async (hash: string): Promise<boolean> => {
    let shared;
    try {
      shared = sharedIn(hash);
    } catch (e) {
      window.history.replaceState(null, "", location.pathname + location.search);
      say(`The share link could not be opened: ${errorMessage(e)}.`, true);
      return false;
    }
    if (!shared) return false;
    // The address keeps no copy, so that a reload does not open the link again.
    window.history.replaceState(null, "", location.pathname + location.search);
    // A link opened again opens the project it made before, if that is unchanged.
    for (const info of now.current.projects) {
      if (info.example || (info.name !== shared.name && !info.name.startsWith(`${shared.name} (`))) continue;
      const stored = await store.current?.load(info.id);
      if (stored && stored.main === shared.main && sameFiles(stored.files, shared.files)) {
        keepNow();
        ++opening.current;
        show(stored, null);
        say(`This link's project is here already, as "${stored.name}".`);
        return true;
      }
    }
    const p: StoredProject = {
      id: newProjectId(),
      name: freeName(shared.name, takenNames()),
      main: shared.main,
      modified: Date.now(),
      view: shared.view,
      files: shared.files,
    };
    await addProject(p);
    say(`Opened the shared project "${p.name}". It is now a project of your own in this browser.`);
    return true;
  };

  // What window events call, as of the last render.
  const handlers = useRef({ receive, dropped });
  useEffect(() => {
    handlers.current = { receive, dropped };
  });

  // The store of projects, then the project of a share link, else the one open last time.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const s = await openStore();
      const list = await s.list().catch(() => []);
      if (cancelled) return;
      store.current = s;
      now.current.projects = list;
      setLasting(s.lasting);
      setProjects(list);
      if (await handlers.current.receive(location.hash)) return;
      const last = recall("project");
      const known =
        typeof last === "string" &&
        (examples.some((e) => exampleId(e.file) === last) || list.some((p) => p.id === last));
      await openProject(known ? last : exampleId(examples[0]?.file ?? ""));
    })();
    const hashChanged = () => void handlers.current.receive(location.hash);
    window.addEventListener("hashchange", hashChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", hashChanged);
    };
  }, [openProject]);

  // Files dragged over the page: a folder or zip file opens as a project, files join this one.
  useEffect(() => {
    let depth = 0;
    const withFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const enter = (e: DragEvent) => {
      if (!withFiles(e)) return;
      e.preventDefault();
      ++depth;
      setDropping(true);
    };
    const over = (e: DragEvent) => {
      if (!withFiles(e)) return;
      // Monaco would otherwise take the drop as text.
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent) => {
      if (!withFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDropping(false);
    };
    const drop = (e: DragEvent) => {
      if (!withFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      setDropping(false);
      void handlers.current.dropped(droppedFiles(e.dataTransfer));
    };
    const options = { capture: true };
    window.addEventListener("dragenter", enter, options);
    window.addEventListener("dragover", over, options);
    window.addEventListener("dragleave", leave, options);
    window.addEventListener("drop", drop, options);
    return () => {
      window.removeEventListener("dragenter", enter, options);
      window.removeEventListener("dragover", over, options);
      window.removeEventListener("dragleave", leave, options);
      window.removeEventListener("drop", drop, options);
    };
  }, []);

  const choose = (id: string) => {
    if (id !== project?.id) void openProject(id);
  };

  const copyProject = () => {
    if (!project) return;
    const name = window.prompt("Name of the copy:", freeName(`${project.name} (copy)`, takenNames()));
    if (name === null || !name.trim()) return;
    void addProject({
      id: newProjectId(),
      name: freeName(name.trim(), takenNames()),
      main: project.main,
      modified: Date.now(),
      view: viewOf(charts, units, shown),
      files: { ...project.files },
    });
  };

  const renameProject = () => {
    if (!project || project.example) return;
    const name = window.prompt("New name of the project:", project.name);
    if (name === null || !name.trim() || name.trim() === project.name) return;
    const others = takenNames().filter((n) => n !== project.name);
    setProject({ ...project, name: freeName(name.trim(), others) });
  };

  /** Takes the open project out of the browser: the user's own, or an example's copy. */
  const forget = async (id: string) => {
    // Nothing waiting is kept any more.
    saved.current = { project: now.current.project, charts: now.current.charts, units: now.current.units };
    try {
      await store.current?.remove(id);
    } catch (e) {
      say(`This browser could not delete the project: ${errorMessage(e)}`, true);
      return false;
    }
    setProjects((list) => list.filter((p) => p.id !== id));
    return true;
  };

  const deleteProject = async () => {
    if (!project || project.example) return;
    if (!window.confirm(`Delete the project "${project.name}" from this browser? This cannot be undone.`)) return;
    if (await forget(project.id)) {
      say(`Deleted "${project.name}".`);
      await openProject(exampleId(examples[0]?.file ?? ""));
    }
  };

  const resetExample = async () => {
    if (!project?.example) return;
    if (!window.confirm(`Reset "${project.name}" to Flukt's version? Your changes to its files are lost.`)) return;
    if (await forget(project.id)) await openProject(project.id);
  };

  const saveZip = () => {
    if (!project) return;
    save(zipProject(project.name, project.files) as BlobPart, "application/zip", `${safeFileName(project.name)}.zip`);
  };

  const share = () => {
    if (!project) return;
    if (!(project.main in project.files)) {
      say("A link opens a configuration to run, and this project has none. Save it as a zip file instead.", true);
      return;
    }
    const binary = Object.keys(project.files).filter((path) => typeof project.files[path] !== "string");
    if (binary.length > 0) {
      say(`A link holds only text files, and ${listed(binary)} ${binary.length === 1 ? "is" : "are"} not. Save the project as a zip file instead.`, true);
      return;
    }
    const hash = shareHash({ name: project.name, main: project.main, files: textFiles(project.files), view: viewOf(charts, units, shown) });
    if (hash.length > maxLinkLength) {
      say(
        `This project is too large for a link: ${hash.length.toLocaleString("en-GB")} characters compressed, beyond ${maxLinkLength.toLocaleString("en-GB")}. Save it as a zip file instead.`,
        true,
      );
      return;
    }
    setShareLink(`${location.origin}${location.pathname}#${hash}`);
  };

  // ---- The files of the open project.

  const editFile = (path: string, value: string) =>
    setProject((p) => (p && p.files[path] !== value ? { ...p, files: { ...p.files, [path]: value } } : p));

  const askPath = (question: string, suggestion: string): string | null => {
    const answer = window.prompt(question, suggestion);
    if (answer === null) return null;
    const path = cleanPath(answer.trim());
    if (!path) say(`"${answer}" is not a path inside the project.`, true);
    return path;
  };

  const newFile = () => {
    if (!project) return;
    const path = askPath("Path of the new file, such as data/table.csv or lua/script.lua:", "");
    if (!path) return;
    if (path in project.files) {
      say(`The project has ${path} already.`, true);
      return;
    }
    const files = { ...project.files, [path]: "" };
    setProject({ ...project, files, main: project.main || (isJson(path) ? path : "") });
    setShown(path);
  };

  const renameFile = (from: string) => {
    if (!project) return;
    const to = askPath(`New path of ${from}. Files that name it are not changed.`, from);
    if (!to || to === from) return;
    if (to in project.files) {
      say(`The project has ${to} already.`, true);
      return;
    }
    const files: Files = {};
    for (const [path, content] of Object.entries(project.files)) files[path === from ? to : path] = content;
    setProject({ ...project, files, main: project.main === from ? to : project.main });
    setShown(to);
  };

  const deleteFile = (path: string) => {
    if (!project || !window.confirm(`Delete ${path} from the project?`)) return;
    const files = { ...project.files };
    delete files[path];
    // Without its configuration, Run runs another, if the project has one; never a data file.
    const main = project.main === path ? (guessMain(files) ?? "") : project.main;
    setProject({ ...project, files, main });
    setShown(main || (Object.keys(files)[0] ?? ""));
    if (main && main !== project.main) say(`Deleted ${path}. Run now runs ${main}.`);
  };

  // ---- Charts and runs.

  /** Whether plotting `names` needs another run: there was a run, and it did not record them,
   *  nor find that it cannot. */
  const needsRun = (names: string[]) =>
    !!latest && names.some((n) => !columnOf(latest.result, n) && !latest.result.unrecorded.some((u) => u.name === n));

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

  // The runs a chart draws: the one going on, or the latest; and faintly, the earlier runs ticked
  // in the list, the latest of them first.
  const drawn = useMemo((): DrawnRun[] => {
    const out: DrawnRun[] = [];
    if (live) out.push({ data: live, kind: "current", label: "running" });
    else if (latest) out.push({ data: latest.result, kind: "current", label: `#${latest.number}` });
    const before = live ? history : history.slice(0, -1);
    for (const r of before.filter((r) => r.shown).reverse()) {
      out.push({ data: r.result, kind: "earlier", label: `#${r.number}` });
    }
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

  /** Ticks an earlier run to be drawn, or unticks it. */
  const toggleShown = (number: number) =>
    setHistory((list) => list.map((r) => (r.number === number ? { ...r, shown: !r.shown } : r)));
  /** Deletes the runs before the latest. */
  const deleteEarlier = () => setHistory((list) => list.slice(-1));

  const base = baseName(main).replace(/\.jsonc?$/i, "") || "webflukt";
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
    if (!config) return;
    // Not the outputs this configuration cannot record, which would stop it from running.
    const cannot = new Set(latest?.result.unrecorded.map((u) => u.name));
    editFile(main, copyRecorderInto(text, record.filter((n) => !cannot.has(n)), freeRecorderName(config)));
    setShown(main);
  };

  /** Whether the project has a configuration for Run to run. */
  const runnable = typeof mainContent === "string";
  /** The last check, while it is of the configuration Run runs: not of one deleted or replaced. */
  const checked = runnable && check?.main === main ? check : null;

  // Flukt's problem with the configuration, marked in the editor where it is.
  const problem = useMemo((): Problem | null => {
    if (!runnable) return null;
    const found = checked
      ? checked.ok
        ? null
        : { message: checked.error, place: checked.place }
      : result?.status === "invalid"
        ? { message: result.message, place: result.place ?? {} }
        : null;
    const range = found && rangeOf(text, found.place);
    return found && range ? { message: found.message, range } : null;
  }, [runnable, checked, result, text]);

  const state: EngineState =
    engineError && !engine ? "broken" : !engine ? "loading" : handle ? "running" : fetching ? "fetching" : "ready";
  const status = runStatus(state, engineError, progress, result, checked, runnable);
  const chartName = `Chart ${Math.max(1, charts.findIndex((c) => c.id === chosenChart?.id) + 1)}`;
  const shownRun = latest?.result ?? null;

  // The editor shows text files of a sensible length. While another file is described instead,
  // it stays, hidden, on the main configuration, so that it keeps its models and undo history.
  const shownContent = project?.files[shown];
  const editable = typeof shownContent === "string" && shownContent.length <= maxEditorLength;
  const editorPath = editable ? shown : main;
  const editorValue = project?.files[editorPath];

  const licences = `${import.meta.env.BASE_URL}licences.html`;
  const version = info ? `Flukt ${info.version} (${info.revision})` : "";
  // The columns of the panels on wide screens: a folded panel's strip has no splitter.
  const columns = [
    editorAway ? "auto" : `minmax(0, ${editorWidth}px)`,
    editorAway ? null : "auto",
    outputsAway ? "auto" : `minmax(0, ${outputsWidth}px)`,
    outputsAway ? null : "auto",
    `minmax(${chartsMinWidth}px, 1fr)`,
  ];
  const editorSpace = editorAway ? railWidth : editorWidth + splitterWidth;
  const outputsSpace = outputsAway ? railWidth : outputsWidth + splitterWidth;

  return (
    <div className="app">
      <header className="top">
        <h1>
          {/* Flukt's mark, drawn for small sizes (Flukt's brand/mark/flukt-mark-color-small.svg). */}
          <img className="mark" src={`${import.meta.env.BASE_URL}flukt-mark.svg`} alt="" />
          WebFlukt
        </h1>
        {import.meta.env.VITE_PREVIEW === "true" && (
          <span className="preview-badge" title="This site is being tried out before it is announced. Things may still change.">
            Preview
          </span>
        )}
        <ProjectBar
          examples={examples}
          projects={projects}
          open={project?.id ?? ""}
          name={project?.name ?? ""}
          changed={changed}
          description={descriptionOf(text)}
          lasting={lasting}
          newButton={!narrow}
          onOpen={choose}
          onNew={() => void newProject()}
          onCopy={copyProject}
          onRename={renameProject}
          onReset={() => void resetExample()}
          onDelete={() => void deleteProject()}
          onZipIn={(file) => void openZip(file)}
          onFolderIn={(list) => void openPicked(chosenFiles(list), "Folder")}
          onZipOut={saveZip}
          onShare={share}
        />
        {narrow ? (
          <Menu
            label={<span aria-hidden="true">⋯</span>}
            name="More"
            title="Licences and Flukt's version"
            testId="more-menu"
            items={[{ label: "Licences", href: licences }]}
            footer={<span data-testid="version">{version}</span>}
          />
        ) : (
          <>
            <span className="spacer" />
            <a className="licences" href={licences} target="_blank" rel="noopener">
              Licences
            </a>
            <span className="version" data-testid="version">
              {version}
            </span>
          </>
        )}
        {notice && (
          <p className={`notice${notice.bad ? " bad" : ""}`} role="status" data-testid="notice">
            <span>{notice.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
              ×
            </button>
          </p>
        )}
      </header>
      <nav className="tabs" aria-label="Panels">
        {(Object.keys(tabNames) as Tab[]).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {tabNames[t]}
          </button>
        ))}
      </nav>
      <main className="work" data-tab={tab} style={{ gridTemplateColumns: columns.filter(Boolean).join(" ") }}>
        {editorAway && <Rail panel="editor" onOpen={() => fold("editor", false)} />}
        <section className="panel editor-panel" aria-label="Configuration" hidden={editorAway}>
          {project && (
            <FileTabs
              onFold={narrow ? undefined : () => fold("editor", true)}
              paths={Object.keys(project.files)}
              main={main}
              shown={shown}
              onShow={setShown}
              onNew={newFile}
              onAdd={(list) => void addFiles(chosenFiles(list).files)}
              onMain={(path) => setProject({ ...project, main: path })}
              onRename={renameFile}
              onDelete={deleteFile}
            />
          )}
          {project && typeof editorValue === "string" && (
            <div className="editor-host" hidden={!editable}>
              <Editor
                scope={scope}
                path={editorPath}
                value={editorValue}
                onChange={editFile}
                onRun={runByHand}
                problem={editorPath === main ? problem : null}
              />
            </div>
          )}
          {project && !editable && (
            <div className="file-info" data-testid="file-info">
              {shown === "" ? (
                <p>
                  This project has no files yet. Add yours with Add files in the Files menu or by dropping them onto the
                  page, or make one with New file.
                </p>
              ) : typeof shownContent === "string" ? (
                <p>
                  {shown} is too long to show here ({shownContent.length.toLocaleString("en-GB")} characters). Flukt
                  reads it as usual.
                </p>
              ) : (
                <p>
                  {shown} is not a text file ({(shownContent?.length ?? 0).toLocaleString("en-GB")} bytes), so it is
                  not shown here. Flukt reads it as it is.
                </p>
              )}
            </div>
          )}
        </section>
        {!editorAway && (
          <Splitter
            between="columns"
            value={editorWidth}
            min={panelMinWidth}
            max={Math.max(panelMinWidth, viewportWidth - outputsSpace - chartsMinWidth - splitterWidth)}
            onChange={setEditorWidth}
            label="Width of the configuration"
          />
        )}
        {outputsAway && <Rail panel="outputs" onOpen={() => fold("outputs", false)} />}
        <OutputsPanel
          hidden={outputsAway}
          onFold={narrow ? undefined : () => fold("outputs", true)}
          variables={outputs}
          ofModel={variables !== null}
          recordedByConfiguration={shownRun ? ownRecordedNames(shownRun) : new Set()}
          ticked={new Set(chosenChart?.ys ?? [])}
          chartName={chartName}
          onToggle={toggle}
          onCopyRecorder={record.length > 1 && parseConfiguration(text) ? copyRecorder : null}
        />
        {!outputsAway && (
          <Splitter
            between="columns"
            value={outputsWidth}
            min={panelMinWidth}
            max={Math.max(panelMinWidth, viewportWidth - editorSpace - chartsMinWidth - splitterWidth)}
            onChange={setOutputsWidth}
            label="Width of the outputs"
          />
        )}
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
          onShow={toggleShown}
          onDeleteEarlier={deleteEarlier}
          downloads={downloads}
          onDownload={download}
          baseName={base}
        />
        {narrow && (
          <section className="panel events-panel" aria-label="Events">
            <p className={`run-message ${status.tone}`}>{status.text}</p>
            <div className="events-body">
              <EventList result={result} />
            </div>
          </section>
        )}
      </main>
      <footer className="bottom" style={{ "--log-height": `${logHeight}px` } as CSSProperties}>
        {!narrow && eventsOpen && (
          <Splitter
            between="rows"
            value={logHeight}
            min={logMinHeight}
            max={Math.max(logMinHeight, viewportHeight - workMinHeight)}
            onChange={setLogHeight}
            label="Height of the events"
          />
        )}
        <RunBar
          engine={state}
          status={status}
          onRun={runByHand}
          onStop={() => handle?.stop()}
          onStatus={narrow ? () => setTab("events") : undefined}
        />
        <DataFilesBar needs={needs} states={dataStates} />
        {!narrow && <EventLog result={result} open={eventsOpen} onToggle={setEventsOpen} />}
      </footer>
      {shareLink !== null && <ShareDialog link={shareLink} onClose={() => setShareLink(null)} />}
      {dropping && (
        <div className="drop-overlay" aria-hidden="true">
          <p>
            Drop a folder or a zip file to open it as a project,
            <br />
            or files to add them to this one.
          </p>
        </div>
      )}
    </div>
  );
}
