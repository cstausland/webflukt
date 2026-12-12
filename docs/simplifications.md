# Simplifications

Where WebFlukt does less than the design note says, or checks less strictly than it hoped to. For each: what it is, how large its effect is, why it is acceptable, and what would remove it.

## 1. Results compared with native Flukt to five significant figures, not bit for bit

**What.** The design note (section 9.2) asks for the app's results to equal those of the native `flukt run`. The test, `tests/unit/examples.test.ts`, allows each recorded value to differ from native Flukt's by 1e-5 of the largest magnitude in its column. Rows and columns must match exactly.

**How large.** Measured for Flukt 0.1.0 (3e5e3644781d), native build with Clang on Windows, and seven of the ten examples:

| Example | Largest difference, as a fraction of its column's largest magnitude |
|---|---|
| Flat-Earth rocket | none: bit for bit |
| Satellite in low orbit for a day | 1.4e-9 (sunlight fraction) |
| Two-stage launch | 2.5e-7 (apoapsis altitude, 1.4 m) |
| Five-phase rocket | 2.8e-6 (altitude, 8 mm in 2.9 km) |
| Rocket with a pitch autopilot | 3.1e-6 (angle of attack) |
| F-16 circling the North Pole | 5.9e-6 (aileron command) |
| Six-degree-of-freedom rocket | 6.9e-6 (angle of attack, just after launch) |

The step counts differ slightly, for example 486 steps in the browser and 491 natively for the six-degree-of-freedom rocket. The test passes for all ten examples.

**Why.** The two builds do the same arithmetic: both use `-O3`, neither uses fast-math or fused multiply-add, and running in slices equals `run()` bit for bit. The difference comes from the mathematical functions. The browser build uses musl's `sin`, `exp`, `atan2` and the others, and the native build on Windows uses Microsoft's. Both are accurate to about one unit in the last place, but they are not identical. Flukt's adaptive integrators choose each step from an error estimate, so a difference in the last digit leads to a slightly different sequence of steps. Each sequence meets the integrator's tolerance, so both results are equally valid. Native builds with different mathematical libraries, such as Linux's, would be expected to differ from each other in the same way, though that has not been measured here.

**What would remove it.** Flukt using mathematical functions of its own, correctly rounded or at least identical on every platform (such as CORE-MATH, or a copy of one libm built into Flukt). Then the browser and native results could be compared bit for bit. That is work in Flukt.

**Status.** Accepted by the author on 30 November 2026, at least for now.

## 2. Only the latest run's recordings can be downloaded

**What.** The design note (section 4.3) says any recording can be downloaded as JSON, CSV, Parquet or MAT. The Download menu offers the recordings of the latest run only, not those of the earlier runs that the charts can still draw.

**How large.** To download an earlier run, run it again: the same configuration gives the same results.

**Why.** Flukt writes the four formats itself, so the worker keeps the latest run's simulation for them. Keeping every earlier run's simulation in the worker would take memory for something rarely needed.

**What would remove it.** Keeping the simulations of the ticked earlier runs as well, or writing the formats from the recordings the page already holds.

## 3. Files that are not text are kept, but Flukt in the browser does not read them (removed)

**What.** The design note (section 6) says users can add their own data files to a project like any other file. A project keeps any file, and saves it in its zip file. But Flukt's JavaScript module takes the files of a configuration as text only (`files`, path: text), so the app gives Flukt only the files that are UTF-8 text. The editor says so when such a file is shown, and a share link, which holds text only, offers the zip file instead.

**How large.** Flukt's own data files are text, apart from JPL's ephemerides (`.bsp`). Tables, Lua scripts, gravity fields, Earth orientation and space weather files all work. A configuration that names a `.bsp` file in the project fails to set up, as Flukt does not find the file.

**Why.** The ephemerides are the subject of part 3b, which hosts extracts of them. Reading bytes needs an addition to Flukt (section 7, item 7), which part 3b brings with it.

**What would remove it.** Flukt's module accepting files as bytes (`Uint8Array`) beside text, and the app giving it every file.

**Status.** Removed on 30 November 2026, in part 3b: Flukt c89071e takes files as bytes (`Uint8Array`), and the app gives Flukt every file of a project, text or not.

## 4. The Outputs panel lists outputs that the configuration cannot record

**What.** Section 4.2 says the panel lists what a run gives. It lists every variable of Flukt's model (`variableInfo()`), and some of those cannot be recorded in the configuration at hand: a latitude over a flat Earth, east over a round one, a rate that nothing computes, or an engine's values in a phase after it was dropped. Ticking one runs again; the run leaves it out, and the chart says that it cannot be recorded and gives Flukt's reason.

**How large.** In the examples, 14 to 43 of the 109 to 375 outputs listed, about one in four. Each costs one tick and one run to find out.

**Why.** Only Flukt knows what each phase can compute, and it says so when the model is made. Trying each output in turn whenever the configuration is checked would take seconds for the F-16.

**What would remove it.** Flukt's `variableInfo()` saying which outputs every phase can record, or listing only those. That is a change in Flukt.
