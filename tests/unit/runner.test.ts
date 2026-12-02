// The engine's runner: errors, stopping, and memory over many runs (design note, section 9.2).

import { beforeAll, expect, test } from "vitest";
import type { MainModule } from "../../vendor/flukt/flukt.js";
import { check, names, run } from "../../src/engine/runner";
import type { Project, RunResult } from "../../src/engine/types";
import { allExampleFiles, exampleProject, hooks, loadFlukt } from "./flukt";

let flukt: MainModule;
let memory: () => number;
beforeAll(async () => {
  ({ flukt, memory } = await loadFlukt());
});

function lastValue(result: RunResult, column: string): number {
  const recording = Object.values(result.recordings)[0]!;
  const data = recording.data[column]!;
  return data[data.length - 1]!;
}

const single = (text: string): Project => ({ main: "main.jsonc", files: { "main.jsonc": text } });

test("check sets an example up and lists its variables, or gives Flukt's message and place", () => {
  const checked = check(flukt, exampleProject("flat_earth_rocket.jsonc"));
  expect(checked.ok).toBe(true);
  const names = checked.ok ? checked.variables.map((v) => v.name) : [];
  expect(names).toContain("geo.altitude");
  expect(names).toContain("launch_elevation");

  const misspelt = check(flukt, single('{"format_version": 1, "setup": {"vehicle": {"mas": 1}}}'));
  expect(misspelt.ok).toBe(false);
  if (!misspelt.ok) {
    expect(misspelt.error).toMatch(/mass/);
    expect(misspelt.place).toEqual({ where: "phase 'main': vehicle", pointer: "/setup/vehicle", exact: true });
  }
  const broken = check(flukt, single('{\n  "format_version": 1,\n  "setup": ]\n}'));
  expect(broken.ok).toBe(false);
  if (!broken.ok) expect(broken.place).toEqual({ where: "configuration", line: 3, column: 12 });
});

test("a configuration that cannot be set up is invalid, with Flukt's message", async () => {
  const project = exampleProject("flat_earth_rocket.jsonc");
  delete project.files["data/small_motor.csv"];
  const result = await run(flukt, { project: project, record: [] }, hooks());
  expect(result.status).toBe("invalid");
  expect(result.message).toMatch(/there is no file 'data\/small_motor\.csv' among the files given/);
  expect(result.place?.pointer).toMatch(/^\/setup\/models\/thrust/);
  expect(result.recordings).toEqual({});
});

test("a variable the configuration lacks in the app's recorder does not stop the run", async () => {
  const project = exampleProject("flat_earth_rocket.jsonc");
  const result = await run(flukt, { project, record: ["time", "no.such"] }, hooks());
  expect(result.status).toBe("finished");
  expect(result.appRecorder).toBeNull();
  expect(Object.keys(result.recordings)).toEqual(["trajectory"]);
  expect(result.unrecorded.map((u) => u.name)).toEqual(["no.such"]);
  // The user's own mistakes are reported against the user's text, with the recorder or without.
  const broken = exampleProject("flat_earth_rocket.jsonc");
  broken.files[broken.main] = broken.files[broken.main]!.replace('"constant"', '"constnt"');
  const invalid = await run(flukt, { project: broken, record: ["time", "geo.altitude"] }, hooks());
  expect(invalid.status).toBe("invalid");
  expect(invalid.message).toMatch(/constnt/);
  expect(invalid.place?.pointer).toMatch(/^\/setup\/models\/gravity/);
});

test("outputs the model lists but this configuration cannot record are left out, with Flukt's reason", async () => {
  // A latitude over a flat Earth: Flukt says so when the model is made.
  const flat = await run(flukt, { project: exampleProject("flat_earth_rocket.jsonc"), record: ["time", "geo.altitude", "geo.latitude", "body.lvlh_pitch"] }, hooks());
  expect(flat.status).toBe("finished");
  expect(flat.appRecorder).not.toBeNull();
  expect(flat.recordings[flat.appRecorder!]!.columns).toEqual(["time", "geo.altitude"]);
  expect(flat.unrecorded.map((u) => u.name).sort()).toEqual(["body.lvlh_pitch", "geo.latitude"]);
  expect(flat.unrecorded.find((u) => u.name === "geo.latitude")!.reason).toMatch(/flat Earth has no latitude/);
  // East over a round Earth, in a phase from the vehicle file: Flukt places the error there.
  const round = await run(flukt, { project: exampleProject("six_dof_rocket.jsonc"), record: ["time", "aero.mach", "geo.east"] }, hooks());
  expect(round.status).toBe("finished");
  expect(round.recordings[round.appRecorder!]!.columns).toEqual(["time", "aero.mach"]);
  expect(round.unrecorded.map((u) => u.name)).toEqual(["geo.east"]);
  expect(round.unrecorded[0]!.reason).toMatch(/^phase 'rail': geo\.east is needed/);
  // A vector whose components Flukt names, such as aero.angular_acceleration.x.
  const vector = await run(flukt, { project: exampleProject("flat_earth_rocket.jsonc"), record: ["time", "aero.angular_acceleration"] }, hooks());
  expect(vector.status).toBe("finished");
  expect(vector.appRecorder).toBeNull();
  expect(vector.unrecorded.map((u) => u.name)).toEqual(["aero.angular_acceleration"]);
  // The configuration's own mistake is still reported as its own, whatever else is ticked.
  const broken = exampleProject("flat_earth_rocket.jsonc");
  broken.files[broken.main] = broken.files[broken.main]!.replace('"constant"', '"constnt"');
  const invalid = await run(flukt, { project: broken, record: ["time", "geo.latitude"] }, hooks());
  expect(invalid.status).toBe("invalid");
  expect(invalid.message).toMatch(/constnt/);
});

test("a message names a variable, or one of its components, but not a longer name", () => {
  const message = "phase 'main': aero.angular_acceleration.x is needed by an output or condition, but nothing computes it";
  expect(names(message, "aero.angular_acceleration")).toBe(true);
  expect(names(message, "aero.angular")).toBe(false);
  expect(names(message, "angular_acceleration")).toBe(false);
  expect(names("geo.east_rate is needed", "geo.east")).toBe(false);
  expect(names("geo.east is needed", "geo.east")).toBe(true);
});

test("the rows of each slice add up to the recordings", async () => {
  const h = hooks({ sliceMs: 0.2 });
  const result = await run(flukt, { project: exampleProject("six_dof_rocket.jsonc"), record: ["time", "aero.mach"] }, h);
  expect(h.progresses.length).toBeGreaterThan(3);
  for (const [name, recording] of Object.entries(result.recordings)) {
    for (const column of recording.columns) {
      const joined = h.progresses.flatMap((p) => Array.from(p.rows[name]?.data[column] ?? []));
      expect(joined, `${name}.${column}`).toEqual(Array.from(recording.data[column]!));
    }
  }
});

test("a kept simulation writes its recordings in Flukt's formats", async () => {
  let kept: { sim: { recording: (n: string, f: string) => string | Uint8Array; delete(): void }; model: { delete(): void } } | null = null;
  const h = { ...hooks(), keep: (model: (typeof kept & object)["model"], sim: (typeof kept & object)["sim"]) => (kept = { model, sim }) };
  const result = await run(flukt, { project: exampleProject("flat_earth_rocket.jsonc"), record: ["time", "geo.speed"] }, h);
  expect(kept).not.toBeNull();
  const json = JSON.parse(kept!.sim.recording("webflukt", "json") as string) as { data: Record<string, number[]> };
  expect(json.data["geo.speed"]).toEqual(Array.from(result.recordings.webflukt!.data["geo.speed"]!));
  expect(kept!.sim.recording("webflukt", "parquet")).toBeInstanceOf(Uint8Array);
  kept!.sim.delete();
  kept!.model.delete();
});

test("a run goes in slices, and the slices add up to the whole run", async () => {
  const sliced = await run(flukt, { project: exampleProject("satellite_orbit.jsonc"), record: [] }, hooks({ sliceMs: 1 }));
  const whole = await run(flukt, { project: exampleProject("satellite_orbit.jsonc"), record: [] }, hooks({ sliceMs: 1e9 }));
  expect(sliced.status).toBe("finished");
  expect(whole.status).toBe("finished");
  expect(sliced.time).toBe(whole.time);
  expect(sliced.recordings).toEqual(whole.recordings);
  expect(sliced.statistics).toEqual(whole.statistics);
});

test("Stop ends a run between slices, keeps what it recorded, and the next run is as a fresh one", async () => {
  const project = exampleProject("satellite_orbit.jsonc");
  const fresh = await run(flukt, { project: project, record: [] }, hooks());
  const h = hooks({ sliceMs: 1, stopAfterSlices: 3 });
  const stopped = await run(flukt, { project: project, record: [] }, h);
  expect(stopped.status).toBe("stopped");
  expect(stopped.message).toMatch(/^stopped at /);
  expect(h.slices).toBe(3);
  expect(stopped.time).toBeGreaterThan(0);
  expect(stopped.time).toBeLessThan(fresh.time);
  expect(lastValue(stopped, "time")).toBeLessThanOrEqual(stopped.time);

  const again = await run(flukt, { project: project, record: [] }, hooks());
  expect(again.recordings).toEqual(fresh.recordings);
});

test("an error during the run fails it, with Flukt's message and what was recorded before", async () => {
  const project: Project = {
    main: "main.jsonc",
    files: {
      "main.jsonc": JSON.stringify({
        format_version: 1,
        run: { central_body: "flat_earth", lua: { scripts: { s: "s.lua" } } },
        setup: {
          vehicle: { mass: 1 },
          initial_state: { position: { local: { altitude: 1000 } } },
          models: { gravity: { type: "constant" } },
          stop: "time > 10",
          lua_after_step: "check",
          record: { track: { variables: ["time", "geo.altitude"], every: 0.5 } },
        },
      }),
      "s.lua": 'function check() if flukt.time() > 2 then error("broken after two seconds") end end',
    },
  };
  const result = await run(flukt, { project: project, record: [] }, hooks());
  expect(result.status).toBe("failed");
  expect(result.message).toMatch(/broken after two seconds/);
  expect(result.time).toBeGreaterThan(2);
  expect(result.time).toBeLessThan(10);
  expect(lastValue(result, "time")).toBeGreaterThanOrEqual(2);
});

test("200 runs in one module: its memory stops growing", async () => {
  const project = exampleProject("flat_earth_rocket.jsonc");
  for (let i = 0; i < 20; ++i) await run(flukt, { project: project, record: [] }, hooks());
  const after20 = memory();
  expect(after20).toBeGreaterThan(0);
  for (let i = 20; i < 200; ++i) await run(flukt, { project: project, record: [] }, hooks());
  expect(memory()).toBe(after20);
});

test("the vehicle check cases pass in the module", () => {
  const files = allExampleFiles();
  const vehicles = Object.keys(files).filter((p) => /^vehicles\/[^/]+\/vehicle\.jsonc$/.test(p));
  const checked = vehicles.filter((v) => Object.keys(files).some((p) => p.startsWith(v.replace("vehicle.jsonc", "checks/"))));
  expect(checked.sort()).toEqual([
    "vehicles/example_launcher/vehicle.jsonc",
    "vehicles/example_rocket/vehicle.jsonc",
    "vehicles/f16/vehicle.jsonc",
  ]);
  for (const vehicle of checked) {
    const report = JSON.parse(flukt.checkVehicle(vehicle, { files, run: true })) as { passed: boolean };
    expect(report.passed, `${vehicle}: ${JSON.stringify(report).slice(0, 2000)}`).toBe(true);
  }
});
