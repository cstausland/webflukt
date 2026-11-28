// The engine's runner: errors, stopping, and memory over many runs (design note, section 9.2).

import { beforeAll, expect, test } from "vitest";
import type { MainModule } from "../../vendor/flukt/flukt.js";
import { check, run } from "../../src/engine/runner";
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

test("check sets an example up, and gives Flukt's message for a mistake", () => {
  const project = exampleProject("flat_earth_rocket.jsonc");
  expect(check(flukt, project)).toEqual({ ok: true });

  const misspelt: Project = {
    main: "main.jsonc",
    files: { "main.jsonc": '{"format_version": 1, "setup": {"vehicle": {"mas": 1}}}' },
  };
  const checked = check(flukt, misspelt);
  expect(checked.ok).toBe(false);
  expect(!checked.ok && checked.error).toMatch(/mass/);
});

test("a configuration that cannot be set up is invalid, with Flukt's message", async () => {
  const project = exampleProject("flat_earth_rocket.jsonc");
  delete project.files["data/small_motor.csv"];
  const result = await run(flukt, project, hooks());
  expect(result.status).toBe("invalid");
  expect(result.message).toMatch(/there is no file 'data\/small_motor\.csv' among the files given/);
  expect(result.recordings).toEqual({});
});

test("a run goes in slices, and the slices add up to the whole run", async () => {
  const sliced = await run(flukt, exampleProject("satellite_orbit.jsonc"), hooks({ sliceMs: 1 }));
  const whole = await run(flukt, exampleProject("satellite_orbit.jsonc"), hooks({ sliceMs: 1e9 }));
  expect(sliced.status).toBe("finished");
  expect(whole.status).toBe("finished");
  expect(sliced.time).toBe(whole.time);
  expect(sliced.recordings).toEqual(whole.recordings);
  expect(sliced.statistics).toEqual(whole.statistics);
});

test("Stop ends a run between slices, keeps what it recorded, and the next run is as a fresh one", async () => {
  const project = exampleProject("satellite_orbit.jsonc");
  const fresh = await run(flukt, project, hooks());
  const h = hooks({ sliceMs: 1, stopAfterSlices: 3 });
  const stopped = await run(flukt, project, h);
  expect(stopped.status).toBe("stopped");
  expect(stopped.message).toMatch(/^stopped at /);
  expect(h.slices).toBe(3);
  expect(stopped.time).toBeGreaterThan(0);
  expect(stopped.time).toBeLessThan(fresh.time);
  expect(lastValue(stopped, "time")).toBeLessThanOrEqual(stopped.time);

  const again = await run(flukt, project, hooks());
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
  const result = await run(flukt, project, hooks());
  expect(result.status).toBe("failed");
  expect(result.message).toMatch(/broken after two seconds/);
  expect(result.time).toBeGreaterThan(2);
  expect(result.time).toBeLessThan(10);
  expect(lastValue(result, "time")).toBeGreaterThanOrEqual(2);
});

test("200 runs in one module: its memory stops growing", async () => {
  const project = exampleProject("flat_earth_rocket.jsonc");
  for (let i = 0; i < 20; ++i) await run(flukt, project, hooks());
  const after20 = memory();
  expect(after20).toBeGreaterThan(0);
  for (let i = 20; i < 200; ++i) await run(flukt, project, hooks());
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
