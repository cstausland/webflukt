# WebFlukt, Flukt in the browser: design

Status: questions 1, 2, 4, 5, 6 and 11 decided on 27 and 28 November 2026, question 8 on 30 November, questions 3 and 7 on 2 December. Parts 1, 2 and 3 of the plan (section 13) are built, with Flukt's additions of section 7, items 1 to 5 and 7. Sections 12 and 13 hold the open questions and the plan.

**WebFlukt** (a working name) is a web app for Flukt. The user edits a Flukt configuration, runs it in the browser with Flukt compiled to WebAssembly, picks the variables to look at and sees them plotted. Changing a number and running again takes well under a second for most examples, so the app is a place to try Flukt, to learn it and to explore a design.

Everything runs on the visitor's computer. No server does more than hand out the files, and nothing the user types or runs leaves the browser.

## 1. Aims

- **Edit, run, look, change, run again**, in one window and with nothing to install.
- **Flukt itself, not a copy.** The app runs the same Flukt as the program and the Python module, built for WebAssembly, and gets the same results (section 9.2).
- **Plain Flukt files.** The user edits ordinary configurations, vehicle files and data files. They run in the `flukt` program as they are, and files from elsewhere open in the app. The app never adds settings to them unless asked.
- **A static site** on GitHub Pages: no accounts, no code on a server, nothing sent anywhere.
- **Desktop first.** Editing JSON needs a keyboard. The charts should still work on phones and tablets.

## 2. What Flukt has already

- **The JavaScript module.** Flukt's `bindings/wasm` compiles Flukt with Emscripten into `flukt.js` and `flukt.wasm` (0.1 and 2.9 MB), with TypeScript definitions in `flukt.d.ts`, for browsers, workers and Node.js (`docs/c_and_javascript.md` in Flukt). It sets up models from text or objects, with the files they name held in memory. It runs them whole or step by step (`run`, `advanceTo`, `advanceBy`), and gives variables, recordings (`Float64Array`s with their units), events, statistics, linear models and saved runs. Groups of simulations are covered too, and JavaScript functions and controllers can take part in a run.
- **The demonstration.** `flukt-demo.html` is one page with a text area, ten examples, a run button, a chart of two recorded columns and the event log. WebFlukt is the full version of that page. The demonstration stays in Flukt as a check of the module.
- **Schemas and the reference.** Flukt writes JSON schemas of its configuration, vehicle and group files (`flukt schema`), and a reference of its built-in variables with their units and descriptions (`flukt reference`).
- **Limits of the WebAssembly build.** It has no threads, so it offers no batch runs or Monte Carlo studies yet. Plugins cannot be loaded in a browser. Runs take 1.5 to 2.5 times as long as in the native build.

## 3. How it is built

- **TypeScript, Vite and React.** TypeScript because the app is large enough to need types, and Emscripten can generate them for Flukt's module. Vite builds a plain static site. React has the widest choice of editor, chart and panel components.
- **Monaco**, the editor of VS Code. It checks JSON with comments against a JSON Schema without extra work: completion, descriptions on hover, and marks under errors.
- **uPlot** for the charts. It is small (about 50 KB) and stays fast with series of 100,000 points, which some runs record.
- **Flukt runs in a Web Worker**, never on the page itself:
  - the page stays responsive during a run;
  - the worker runs in slices (`advanceBy`) and sends the progress and the rows recorded so far after each, so the chart grows while the run goes on;
  - Stop takes effect between slices. If a slice never ends, the app ends the worker and starts another; the compiled module is kept, so that takes a moment.
- **One layer talks to Flukt:** the worker and a small typed interface to it (`src/engine`), with no React in it. The rest of the app never calls Flukt directly, so the tests (section 9) can drive the same layer from Node.js.

## 4. The interface

```
┌ Examples ▾ │ main.jsonc │ vehicle.jsonc ┬─ Outputs ─────────┬─ Charts ──────────────────┐
│ {                                       │ filter...         │ geo.altitude [km] vs time │
│   "run": { ... },                       │ ▾ geo             │  current run ──           │
│   "record": { ... }                     │   [x] altitude  m │  previous run ┄┄          │
│ }                                       │   [ ] latitude  ° │ aero.mach vs time         │
│                                         │ ▸ aero  ▸ state   │                           │
├─────────────────────────────────────────┴───────────────────┴───────────────────────────┤
│ ▶ Run  ■ Stop   finished in 48 ms   events: burnout 3.2 s, apogee 21.4 s ...            │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

The panels can be resized. On a wide screen, the configuration and the outputs also fold away to narrow strips at their side, so that the charts have the room; a strip brings its panel back. In a window under 1200 px wide, such as half of a 1920 px screen, 1080p at 200 % zoom or a tablet held sideways, three columns leave the chart about 280 px, so a first visit there starts with the outputs folded (decided on 2 December 2026). The events under the run bar are one line until opened. Sizes, folds and the open events are kept for the next visit.

A narrow screen, such as a phone's, shows one panel at a time, picked with tabs: Configuration, Outputs, Charts and Events. The bars around the panel are kept small, so that it has most of the screen. The top bar is one row, with the licences and Flukt's version in its ⋯ menu. The run bar is one line, and its status opens the Events tab, which shows the whole message. Run shows the charts once the run is under way, unless the configuration cannot run. On a phone held sideways, the tabs share the top bar's row, and a chart's toolbar and series share one.

### 4.1 Editor

- Tabs for the files of the project (section 5).
- Flukt's three schemas are loaded into Monaco, chosen by the kind of file (configuration, vehicle file or group file), with comments allowed.
- Variable names inside strings, such as `"geo.altitude"` in a recorder, a condition or an expression, are not in the schemas. The editor completes them from Flukt's reference and the configuration's own variables, and shows their unit and description on hover.
- **Checking while typing.** Shortly after typing stops, the worker sets the model up without running it. Flukt's errors name the place in the configuration, and the editor marks it there.
- Ctrl+Enter runs.
- **The keyboard.** Tab indents in Monaco, which would catch a keyboard user in the editor. So when the editor gains the focus from the keyboard, rather than from a press on it, Tab (or Shift+Tab) moves on until another key is pressed, and a note in its corner says so. After that, Escape, then Tab, leaves it, as in CodeMirror. Monaco's own Ctrl+M works too.
- In dark mode, comments are #6a9955, the colour VS Code gives them, rather than Monaco's #608b4e, whose contrast of 4.2 to 1 is below the 4.5 that WCAG asks.

### 4.2 Outputs

- **The name.** The panel lists what a run gives, for plotting. It is called Outputs, as in Flukt's reference and `flukt fmu`, to keep it apart from two inputs: the configuration's `"variables"` section, which is edited in the editor, and parameters, the values a configuration sets.
- A recording holds only what a recorder records. The panel therefore lists every variable of the model, as soon as it is set up, grouped by prefix (`geo`, `aero`, `state` and so on), with unit, description and a filter.
- At run time the app adds a recorder of its own with the ticked variables, and ticking one that was not recorded runs again. The user's text is not changed. A button copies that recorder into the configuration, for those who want to keep it.
- Flukt's model also lists outputs that a configuration cannot record, such as a latitude over a flat Earth or a rate that nothing computes. Ticking one does not stop the configuration from running: the run leaves it out, and the chart says that it cannot be recorded and gives Flukt's reason. Copying the recorder leaves it out too (simplification 4).
- The configuration's own recorders are listed too, and their columns plot like any other.
- Vectors and quaternions show as their parts (`state.velocity.x`).

### 4.3 Charts

- Several charts, each with several series, and any variable on the x axis: altitude against downrange, not only against time.
- An example opens with a chart of its own (`src/project/examples.json`). For the four rocket examples whose chart shows altitude, the x axis is `launch.downrange` (Flukt 0.3.0), the distance along the ground in the launch direction. The user decided this on 15 December 2026. The rocket in a crosswind and the one with an autopilot keep their charts against time, of the angle each is about.
- Units chosen per variable for display (ft, km, degrees), converted with Flukt's own `convert`. The recordings themselves stay in SI.
- **Earlier runs behind the current one.** The charts draw the latest run. The runs before it are listed in an Earlier runs menu beside it. Ticking one draws it faintly behind the latest, so the effect of a change shows at once, and keeps it until it is unticked. The others go after eight newer runs, and the menu deletes them all. None is drawn until ticked: the user decided this on 12 December 2026, so that the charts start uncluttered. Ticking replaced pinning, which drew a run dashed as a baseline.
- Phase changes and events as vertical lines, and the values under the cursor.
- Any recording can be downloaded as JSON, CSV, Parquet or MAT, and a chart as a PNG image.

### 4.4 Status and log

The run's status and message, its duration and Flukt's statistics, the event log, and messages from Lua scripts and controllers. The events and messages sit under the run bar on a wide screen, and have a tab of their own on a narrow one.

## 5. Projects, files and sharing

- A configuration names other files: vehicle files, tables, Lua scripts, gravity fields. A **project** is the set of files the user works on. It is held in memory and given to Flukt as `files`, under the paths the configuration uses. One of them is the configuration that Run runs; the others are what it reads.
- The editor shows a project's files as tabs, with the one Run runs first. A file menu makes, adds, renames and deletes files, and makes another configuration the one Run runs. Each file keeps its place and undo history while the project is open. Each JSON file is checked against the schema of its kind: vehicle and group files say so with `"kind"`, and the rest are configurations or parts of one.
- Projects are kept in the browser (IndexedDB), so they are still there after a reload. Changes are kept shortly after typing stops, and when the page is left. With each project the app keeps its charts, chosen units and the file in the editor, beside the files and never in them. Where the browser keeps nothing, in some private windows for example, the app says so and keeps projects until the page closes. If two tabs change the same project, the last change kept wins.
- **The examples** come from Flukt (section 8). Changing one makes a copy the user may change, which the project list marks "(changed)". Reset takes it back to Flukt's version. Make a copy turns a project into one of the user's own, which can be renamed and deleted. New project makes one of the user's own without files, for the user's files to be added to: a button beside the Project menu where there is room, and the menu's first item.
- **Zip files.** A project is saved as a zip file with its files in a folder named after it. Opening a zip file makes a project of its own from it.
- **Folders.** A folder chosen with Open a folder, or dropped onto the page, becomes a project; so does a dropped zip file. Files dropped on their own join the open project. Hidden files and folders (`.git`) are left out, as is anything beyond 2000 files, 64 MB a file or 256 MB in all.
- **Which file runs.** For files from elsewhere the app guesses: a configuration (a JSON file with `"format_version"` and no `"kind"`) that no other one includes, the one nearest the top, then the first by name. It guesses each of Flukt's examples right. It guesses again when the file that runs is deleted, and when files are added to a project without one. It never picks a file that is not a configuration, such as a table or a script: that runs only when the user chooses it. Without a configuration to run, the status says so, and so does Run. A share link needs one; a zip file does not.
- **Share links.** A small project is compressed into the part of the address after `#` (`#project=`), which the browser never sends to the server. The link holds the text files, the charts and the units, up to 64,000 characters; every example fits. Larger projects, and those with files that are not text, are shared as zip files. A link opened makes a project of the reader's own. The address then drops the link, so that a reload does not open it again, and the same link opened again opens the project it made. `share-links.md` describes the format (version 1), so that other programs can make such links too.
- Files that are not text are kept with a project as bytes, saved in its zip file and given to Flukt as they are.

## 6. Large data files

Some configurations name public data files that Flukt does not ship: JPL's ephemerides (`de440s.bsp`, 32 MB) and orientation of the Moon, the IERS's Earth orientation files, the ocean tides of FES2004 and CelesTrak's space weather file. For the program, `flukt download` fetches them, and a configuration names each by its file name, such as `"ephemerides": "de440s.bsp"`. Natively, Flukt looks for such a file next to the configuration, then in the data folder that `FLUKT_DATA` names.

- **Which files are hosted** (question 8, decided on 30 November 2026), after reading each publisher's terms:
  - JPL's `de440s.bsp` and `moon_pa_de440_200625.bpc`, **unmodified**. NAIF allows copies of the kernels it distributes as long as they are not modified; an extract (DE440 for 2000 to 2050 would be about 5 MB) would have to be renamed and carry the modifier's name, so configurations would no longer run unchanged in native Flukt.
  - The IERS's `finals2000A.all`, made by the US Naval Observatory. No terms of use are published for it; as a work of the US Government it is very likely in the public domain, and others, such as Astropy, redistribute it.
  - Not hosted: CelesTrak's `SW-All.csv` (no licence; CelesTrak asks users not to download it often; it compiles data from GFZ, SILSO, NRCan and NOAA under their own terms, some for non-commercial use only), FES2004 and EOP 20 C04 (terms unclear), and `de440.bsp` (114 MB).
- **How a file comes.** The app looks through a project's JSON files for strings that are the names of Flukt's data files. Each that the project lacks is given to Flukt where Flukt looks for it first, next to the file that names it. A hosted copy is fetched from this site the first time a configuration names it, checked against its SHA-256, and kept in the browser's cache after that; a run waits for it. Under the run bar, the app lists the data files the configuration names: each hosted copy with its date and how far it has come, and for the others, where to get them. The user drops such a file onto the page, and it joins the project.
- A page can read files from another site only if that site allows it (CORS). NAIF and the IERS do not; CelesTrak does, but the app makes no request to another site.
- **Refreshing.** `npm run update-data -- <Flukt folder>` fetches the hosted files with Flukt's own `flukt download`, which checks that they can be read, copies them into `public/data/`, and writes the catalogue `src/project/datafiles.json` from `flukt download`'s list, with each copy's size, SHA-256 and date. The IERS file's predictions age, so it is refreshed for each release (`npm run update-data -- <Flukt folder> eop`); JPL's files do not change.
- The licences page lists the hosted files with their publishers and terms.
- Hosted files are not part of a project: they are not saved in its zip file or share link. The same configuration runs natively after `flukt download de440s moon eop`.
- Users can add their own data files to a project like any other file, text or not.

## 7. What Flukt needs

Additions to Flukt's JavaScript module, made in Flukt and tested under Node.js like the rest of it:

1. **TypeScript definitions** generated from the module by Emscripten (`--emit-tsd`).
2. **`flukt.reference()` and `flukt.schema(kind)`:** the reference of built-in variables and the schemas, as JSON from the module itself, so the editor always matches the Flukt it runs.
3. **Variables with their unit, shape, origin and description** for a model, its own variables included. Today `variables()` gives only the names.
4. **Errors with their place as data:** a JSON pointer beside the message, so the editor marks the right spot without reading the message's text.
5. **The rows recorded since a given row**, for plotting during a run without copying the whole recording after each slice.
6. **One run of a Monte Carlo study by its number** (later). Each run's random numbers follow from its number, so several workers can share a study and give exactly what `flukt monte-carlo` gives. Workers avoid a threaded WebAssembly build, which needs response headers (COOP and COEP) that GitHub Pages cannot send.

7. **Files given as bytes** as well as text, for data files that are not text, such as JPL's ephemerides (`.bsp`). Done in Flukt c89071e for part 3b: embind already passed a `Uint8Array` through unchanged, and the types, the docs and a check now say so.

Part 1 needs only item 1; the others come with the parts that use them (section 13).

## 8. The repository, and how WebFlukt gets Flukt

- The repository is `cstausland/webflukt`. It stays private until it goes public with Flukt and Rigg, and has the MIT licence like them.
- **Flukt's built files are kept in the repository**, under `vendor/flukt/`: `flukt.js`, `flukt.wasm`, the schemas, the examples with their data, and a `flukt.json` that records Flukt's version and Git revision, the Emscripten version and the SHA-256 of each file. A script (`npm run update-flukt -- <Flukt folder>`, with a checkout of https://github.com/cstausland/flukt) copies them from a Flukt build. It also makes the reference results of section 9.2 with the same revision.
  - The app's builds then need no access to Flukt's private repository, and so no token, and every commit says exactly which Flukt it runs.
  - Once Flukt is public and publishes its web files with each release, the script can download them instead.
- **The licences page** (`licences.html`, linked from the top of the app) is made when the site is built (`scripts/licences.ts`): WebFlukt's licence, Flukt's, those of the code and data from others in Flukt's WebAssembly build (copied by the script from Flukt's `third_party/`), and those of every package the app is built from, with their texts. The build fails if the app holds a package the page does not list.
- The planned layout:

```
src/engine/        the worker and the typed interface to Flukt
src/ui/            editor, panels, charts
src/project/       projects, files, zip files, share links
vendor/flukt/      Flukt's built files and examples
public/data/       hosted data files (section 6)
tests/unit/        Vitest, in Node.js
tests/e2e/         Playwright, in browsers
tests/reference/   results of native Flukt for the examples
docs/              this note; simplifications.md
```

## 9. Testing before it goes public

The aim is that, when the site goes public, it works in the browsers people use, gives Flukt's results and sends nothing anywhere. Most of the testing is automated and runs on this computer. A short list is done by hand before each release.

### 9.1 Tools and commands

- Node.js, the current LTS release (`winget install OpenJS.NodeJS.LTS`), with npm.
- `npm run check`: TypeScript and ESLint.
- `npm test`: the unit tests (Vitest), in Node.js.
- `npm run e2e`: the browser tests (Playwright) in Chromium, Firefox and WebKit, Safari's engine, against the built site. Playwright installs these browsers itself (`npx playwright install`).
- `npm run build`, then `npm run preview`: the site as GitHub Pages will serve it, at `http://localhost:4173/webflukt/`. It uses the same sub-path as on Pages, which catches links that only work at the root of a site.

### 9.2 Flukt's results in the app

- **The same results as the program.** For every example the app offers, a test runs it through `src/engine` and compares the recordings with those of the native `flukt run` at the same Flukt revision, kept in `tests/reference/` by the update script. The browser's mathematical functions can differ from the native ones in the last digit, and Flukt's adaptive integrators then choose slightly different steps. So each value must agree to 1e-5 of the largest magnitude in its column, rather than bit for bit or to Flukt's check-case tolerance of 1e-6 (simplification 1 in `simplifications.md`).
- **The vehicle check cases** of the example rocket, the launcher and the F-16 run in each browser through `checkVehicle` with `run: true`. They carry references of their own.
- **The app's recorder changes nothing.** A test runs each example with and without the recorder the app adds, and checks that the configuration's own recordings agree.
- **No leaks.** Objects made by Flukt must be deleted by hand. A test runs one example 200 times in one worker and checks that the module's memory stops growing.
- **Stop works** during a long run (a day of the satellite example, in slices), and the run after a stop gives the same results as a fresh one.

### 9.3 The app in browsers

Playwright tests against the built site, in all three browsers:

- each example opens, runs and finishes, and its chart has data;
- ticking a variable adds a series after the run, and another x axis or other units change the chart;
- an error typed into the editor is marked on the right line, and the run button says why it cannot run;
- a project survives a reload, exporting and importing it as a zip file gives the same files, and a share link opens the same project in a fresh browser;
- a downloaded recording reads back with the same values;
- a first visit (empty cache) and a second one both work, and a hosted data file is fetched once and then comes from the cache;
- **no errors in the console** in any test, and no content blocked by the security policy below;
- **nothing leaves the site:** the tests record every request the page makes and fail on any to another address. The app uses no fonts, scripts or statistics from elsewhere.

**Security policy.** GitHub Pages cannot send headers, so the page carries its Content Security Policy in a `<meta>` tag. It allows only what the site itself serves and WebAssembly (`'wasm-unsafe-eval'`), plus whatever Monaco needs. The tests fail on blocked content, so they show when the policy is too tight.

### 9.4 By hand, before each release

On this computer, with `npm run preview`:

- Chrome, Edge and Firefox, in light and dark mode, at 100 % and 200 % zoom, and with the keyboard alone.
- Lighthouse, in Chrome's developer tools, for performance, accessibility and best practice.
- A long run and a large data file: the page stays responsive, Stop works, and memory in the Task Manager stays steady over twenty runs.
- **A phone or tablet on the same Wi-Fi.** `npm run preview -- --host` prints an address to open there; Windows asks to let Node.js through its firewall. Over a plain `http://` address the browser blocks some features, such as copying to the clipboard. They work on `localhost` and on the real `https://` site. Safari on an iPhone, iPad or Mac is worth one look, since Playwright's WebKit is close to Safari but not the same.
- **The licences page** lists:
  - Flukt;
  - the third-party code inside Flukt: nlohmann/json, Lua, ERFA, NRLMSISE-00, the IGRF and WMM coefficients, NAIF's constants and GeographicLib's geodesics;
  - the app's own libraries: React, Monaco, uPlot and the rest;
  - the hosted data files.

  Each comes with its version, its licence and any citation it asks for (IGRF asks for one).
- **Read the list of files in `dist/`.** It should hold only what is meant to be public: no configurations or data from work, no local paths, no keys.

### 9.5 A trial at the real address

On the Free plan, GitHub Pages publishes only public repositories. On a paid plan, a site from a private repository is still public to anyone who has its address. A private trial on Pages itself is therefore not possible. There are two ways:

- **An unannounced preview** (decided on 2 December 2026). Once WebFlukt's repository is public, deploy it to Pages with a "Preview" label and a `noindex` tag, which keeps search engines out (a build with `VITE_PREVIEW=true`, which the Pages workflow sets while the preview lasts). Test it at its real `https://` address on the computer and on phones. Run the browser tests against that address too, with `BASE_URL` set to `https://cstausland.github.io/webflukt/`. Fix what turns up, then remove the label and the tag (the repository variable `PREVIEW` set to `false`, and the workflow run again) and link to the site. WebFlukt does not wait for Rigg.
- **A private staging site**, if a trial is wanted before anything is public, or with a few invited testers: Cloudflare Pages behind Cloudflare Access, which lets in only named email addresses (free for up to 50 people). It needs a Cloudflare account and is not needed otherwise.

### 9.6 Automated builds

The repository is public, so its runs on GitHub's standard runners cost no minutes. Every push runs `npm run check`, the unit tests and the build in one job, and the browser tests in Chromium, Firefox and WebKit in a job each, side by side, on Linux. Pushes that change only documents run nothing. The tests still run on this computer first. While the repository was private, it shared GitHub Actions' free minutes with Flukt and Rigg, so a push then ran the browser tests in Chromium only.

## 10. Publishing on GitHub Pages

- **The workflow**, `.github/workflows/pages.yml`, builds the site, checks it, runs the unit tests and the browser tests in Chromium, and deploys it with GitHub's own Pages actions (`actions/upload-pages-artifact`, `actions/deploy-pages`). A version tag (`v0.1.0`, which must be the version in `package.json`) or a start by hand runs it; nothing else does, so it could be added before the repository went public. Before the first deployment, the repository's Pages source is set to "GitHub Actions", and its `github-pages` environment allows tags `v*` to deploy (by default it allows only the main branch).
- **The preview switch.** A tag deploys a preview (section 9.5) unless the repository variable `PREVIEW` is `false`; a start by hand has a box for it. The workflow checks that the `noindex` tag is in a preview's page and in no other.
- The address is `https://cstausland.github.io/webflukt/`. A domain of its own can come later, perhaps with Flukt's documentation site.
- Pages serves `.wasm` files with the right type, so the browser compiles the module while it downloads.
- Pages tells browsers to keep files for 10 minutes. Vite gives the app's files names that change with their content, and Flukt's files sit under a folder named after Flukt's version and revision, so a new release never mixes with an old one in a browser's cache.
- A site may hold 1 GB, and a single file in Git must be smaller than 100 MB. The hosted data files of section 6, about 50 MB, stay far below both.
- Going back to an earlier version means running the workflow on that version's tag.

## 11. Out of scope

- A server, accounts, or storing projects anywhere but the user's own browser and files.
- Plugins, which need native libraries.
- Working offline after the first visit (a service worker). Possible later.
- A desktop app. Perhaps later, as the same app in a webview such as Tauri, as Rigg's design note describes.
- Rigg's templates. Perhaps later as forms in WebFlukt, since Rigg's core is to compile to WebAssembly too (question 10).

## 12. Questions for review

1. **Name.** Decided on 27 November 2026: **WebFlukt**, as a working name. The repository, the folder and the package are `webflukt`.
2. **Repository.** Decided on 27 November 2026: a private repository of its own, `cstausland/webflukt`, made public at about the same time as Flukt and Rigg.
3. **Hosting.** Decided on 2 December 2026: GitHub Pages from the public repository, deployed by a workflow on version tags (section 10).
4. **Tools.** Decided on 28 November 2026: TypeScript, Vite, React, Monaco and uPlot (section 3). Svelte and CodeMirror would be lighter, but with less ready support for JSON Schema in the editor.
5. **Flukt's files kept in the repository** (section 8), rather than fetched from Flukt's releases. Decided on 28 November 2026, while Flukt is private; to be looked at again when Flukt publishes releases.
6. **Desktop first** (section 1). Decided on 28 November 2026.
7. **The trial at the real address.** Decided on 2 December 2026: an unannounced preview on Pages (section 9.5) rather than a private staging site.
8. **Data files.** Decided on 30 November 2026: JPL's ephemerides and Moon orientation hosted unmodified, the IERS's `finals2000A.all` hosted and refreshed with each release; CelesTrak's space weather, FES2004 and EOP 20 C04 not hosted, so the user adds them (section 6).
9. **Monte Carlo** in a pool of workers, one run at a time per worker (section 7, item 6), not a threaded build. *Recommended.*
10. **Rigg in WebFlukt.** To be decided later, once Rigg's core exists.
11. **Licence.** Decided on 28 November 2026: MIT, like Flukt and Rigg.

## 13. Plan

**Part 1: the skeleton.**
- The project, with its tests and automated builds.
- Flukt's files in `vendor/flukt/`, with the update script.
- The worker and its typed interface.
- Monaco with the schemas, and the examples.
- Run and Stop, the status and the events.
- One chart of recorded columns.

Flukt needs item 1 of section 7.

**Part 2: variables and charts.**
- The Outputs panel with the app's recorder.
- Several charts, any x axis, units, earlier runs, event lines and downloads.
- Completion of variable names, and errors marked at their place in the editor.

Flukt needs items 2 to 5 of section 7.

**Part 3: projects.** Split in two on 30 November 2026.
- 3a (built): several files per project, kept in the browser; zip files in and out, folders dropped onto the page, share links; the licences page.
- 3b (built): the hosted data files (section 6, question 8), with Flukt's item 7 of section 7.

**Part 4: going public.** With Flukt and Rigg:
- the checks of section 9.4 (done on 2 December 2026);
- the Pages workflow (built);
- the preview at the real address (section 9.5), from version 0.1.0 on 2 December 2026 until 0.2.0, which ended it on 3 December;
- no announcement: the user decided on 3 December 2026 that none is needed. Flukt's README links to the site.

**Later:**
- groups, with a series per member;
- possibly, a helper in Flukt's Python package that makes a WebFlukt share link from a configuration and the files it reads (`share-links.md`). Not planned; Flukt is not to change for it now.
- Monte Carlo across workers (section 7, item 6);
- optimisation, such as the pitch programme of `launch_to_orbit.jsonc`, which Flukt's `examples/optimize_launch_to_orbit.py` optimises with SciPy in about 6,500 flights. Flukt only simulates, but its module has what this needs: `model.simulation(values)` starts a run from other values of the stored variables, without a new setup. One flight of that example takes 3 to 5 ms in a browser, so the whole search would take seconds across several workers. The app would need an optimiser in JavaScript (differential evolution, then Nelder–Mead), the workers of Monte Carlo, and a way to state the problem without code: the stored variables and their bounds, what to maximise, and the limits, such as a periapsis of at least 200 km. How the problem is stated is the question to decide first;
- a view of linear models and their modes;
- a ground track and 3D view of a run, in Klode (section 13.1), once Klode's browser version is online;
- perhaps Rigg's forms.

### 13.1 Show in Klode (agreed with Klode, waiting for its site)

Klode is the user's program for objects on a map and a globe, on the desktop and in the browser. Its browser version is to be on GitHub Pages at `https://cstausland.github.io/klode/`, once its repository is public. A button, Show in Klode, opens the latest run there in a tab of its own, through a link like WebFlukt's share links. Later runs go to the same tab.

Klode was called MapRoom until 19 December 2026. It then moved to a repository of its own, and its names changed with it: `.klode` documents with `"format": "klode"`, `"klode_link"`, and the site at `/klode/`. Klode opens no MapRoom documents. The decisions below were made under the old name, and hold for Klode.

On 15 December 2026 the user decided to plan it with the recommendations below, and to build it only when Klode is online with its browser version. The recommendation had been to build Save as Klode file at once, with the button hidden until Klode's address works. That waits too. The same day the user chose how the two talk: a link, to a Klode tab that later runs reuse, first; live messages to that tab later.

On 16 December 2026 Klode, still called MapRoom then, built its side: its browser version opens such links. The user passed on a message from Klode's session, and Klode's `docs/share-links.md` describes the format (version 1 of its links). Klode's site is not online yet, so WebFlukt still waits. What follows keeps to that page.

- **The link.** `https://cstausland.github.io/klode/#document=<data>`, where `<data>` is made exactly as in WebFlukt's share links (`share-links.md`): JSON in UTF-8, raw DEFLATE, then base64url without `=`. The browser never sends the part after `#` to the server, and the link can be kept and shared. WebFlukt makes links of up to 64,000 characters after `#`; Klode opens links of up to 256,000, whose document unpacks to at most 16 MB. A point of a smooth track takes about 12 to 15 characters, so about 4,000 points fit. A longer run's points are thinned to fit, and the link is measured. Handing the document from tab to tab has no such limit, but gives no link to share, so it is not the first way (see live messages below).
- **The document: a plain Klode document,** as a `.klode` file holds it, with `"version": 2` for heights. Rejected: a flight format of its own, which Klode would have to convert, and KML.
  - A folder holds the run. Its track is a `line` whose points are `[lon, lat, alt]` in metres, with `extrude` for a wall down to the ground, one line per vehicle when stages separate. The events, such as launch, stage separation, apogee and landing, are `point`s with their names, at their heights.
  - Every object has `"altitude_mode": "ellipsoid"`. Flukt's `geo.altitude` counts from the WGS 84 ellipsoid, and Klode counts from mean sea level unless told otherwise.
  - **Fixed ids, starting `webflukt_`:** `webflukt_run`, `webflukt_track`, `webflukt_launch` and so on. Ids are unique in the whole map, so they need a prefix of WebFlukt's own. With fixed ids, a later run meets the earlier one in the receiver's map: Klode asks to replace it, instead of piling runs up, and the same run sent twice adds nothing.
  - **What Klode shows first:** `"klode_link": {"globe": {"visible": true}}`, one more member of the document. It turns the Globe view on. Klode then fits its views to the run, and the basemap stays the receiver's choice.

  ```json
  {"format": "klode", "version": 2,
   "items": [{"type": "folder", "id": "webflukt_run", "name": "WebFlukt run", "children": [
     {"type": "line", "id": "webflukt_track", "name": "Track", "color": "#d35400", "extrude": true,
      "altitude_mode": "ellipsoid", "points": [[16.02, 69.29, 0], [16.10, 69.40, 30000]]},
     {"type": "point", "id": "webflukt_launch", "name": "Launch", "lat": 69.29, "lon": 16.02,
      "altitude_mode": "ellipsoid"}]}],
   "klode_link": {"globe": {"visible": true}}}
  ```
- **The button is a real link,** `<a href="…#document=…" target="klode">`, styled as a button, as Klode's session asked. Its address is made when a run ends. Clicked, it opens Klode in the tab named `klode`. Being a link, it can also be dragged, and Klode's desktop program is to open links dropped on its window. The browser's own menu can copy it, too.
- **One Klode tab, reused.** The browser sends later runs to the tab named `klode`, if it is still open, instead of opening another. Only the part after `#` changes, so the page does not load again and Klode is not downloaded again. Klode reads its address again when it changes (the `hashchange` event). Its map then has the earlier run, so it asks *Add to my map*, *Replace my map* or *Cancel*, once for each run sent.
- **Which runs: the latest only,** not the ticked earlier runs.
- **The app records what it needs.** Latitude, longitude and altitude go in the app's own recorder, as ticked outputs do, so the configuration does not change. A run over a flat Earth has no latitude or longitude, and the Moon example is not on the Earth. For those the button says why it cannot be used.
- **Save as Klode file** comes with the button: a download of the same document, which the desktop Klode opens too.
- **What Klode does,** as built on 16 December 2026:
  - It checks the link as it checks a file from elsewhere, then drops it from the address, also when it cannot be read, so that a reload does not open it again.
  - An empty map gets the run at once. A map with objects asks *Add to my map*, *Replace my map* or *Cancel*. *Replace* can be undone.
  - It keeps the user's map between visits.
  - Nothing is fetched because of a link.
- **Before Klode's site is online,** a Klode browser build served on this computer stands in for it (Klode's page gives `http://127.0.0.1:8765/klode.html`). So Klode's address is a setting of WebFlukt's build. WebFlukt's own tests decode the link and check the document.
- **Later: live messages to that tab.** WebFlukt keeps a handle on the tab it opened and sends it messages (`postMessage`) at any time. Examples: the path as it grows during the run, and a marker on the map and the globe at the time under a chart's cursor. Klode could answer too, for instance with a point picked on the map as a launch site. Klode checks that a message comes from WebFlukt's address. This needs Klode to show objects that move, which is also when the flight can be played over time, and a small format of messages that both keep, described as share links are. It works only with a tab that WebFlukt opened.
- **Rejected ways of talking:**
  - A channel that every tab of the site hears (`BroadcastChannel`): it depends on the two sharing an origin, and every open Klode tab would take the flight.
  - Klode as a panel inside WebFlukt: it is a whole program, with menus and a 17 MB download, and would be cramped in a panel.
  - The desktop Klode's commands over UDP: a browser cannot send UDP, so the desktop Klode gets files only.
- **Good to know:**
  - The two sites share an origin, `cstausland.github.io`, so they share the browser's storage. Clearing one's site data clears the other's too, WebFlukt's projects included, and their stored names must not clash.
  - Klode's browser download is about 17 MB compressed, so its first opening takes a while. The browser keeps it after that.
  - Opening Klode is a link the user follows, not a request that WebFlukt's page makes, so the rule that nothing leaves the site (section 9.3) still holds.
