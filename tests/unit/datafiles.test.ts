// Flukt's data files (design note, section 6): which a project names, the hosted copies against
// the catalogue, and Flukt running with them given as bytes.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { MainModule } from "../../vendor/flukt/flukt.js";
import { run } from "../../src/engine/runner";
import { dataFiles, dataNeeds } from "../../src/project/datafiles";
import { hooks, loadFlukt, root } from "./flukt";

let flukt: MainModule;
beforeAll(async () => {
  ({ flukt } = await loadFlukt());
});

const hostedFolder = join(root, "public", "data");
const bytesOf = (name: string) => new Uint8Array(readFileSync(join(hostedFolder, name)));

test("the data files a project names and lacks, where Flukt looks for them", () => {
  const needs = dataNeeds({
    "main.jsonc": '{ "run": { "ephemerides": "de440s.bsp" }, // "SW-All.csv" in a comment\n "x": { "de440.bsp": 1 } }',
    "sub/part.jsonc": '{ "setup": { "models": { "air": { "space_weather": "SW-All.csv" } } } }',
    "sub/table.csv": "de440s.bsp",
    "other.jsonc": '{ "data": "finals2000A.all" }',
    "finals2000A.all": "already in the project",
  });
  expect(needs.map((n) => [n.path, n.file.key, n.file.hosted !== null])).toEqual([
    ["de440s.bsp", "de440s", true],
    ["sub/SW-All.csv", "space_weather", false],
  ]);
  expect(dataNeeds({ "main.jsonc": '{ "format_version": 1 }' })).toEqual([]);
});

test("the hosted copies are the files the catalogue describes, and nothing else", () => {
  const hosted = dataFiles.filter((f) => f.hosted);
  expect(hosted.map((f) => f.key).sort()).toEqual(["de440s", "eop", "moon"]);
  expect(readdirSync(hostedFolder).sort()).toEqual(hosted.map((f) => f.name).sort());
  for (const f of hosted) {
    const bytes = readFileSync(join(hostedFolder, f.name));
    expect(bytes.length, f.name).toBe(f.hosted!.size);
    expect(createHash("sha256").update(bytes).digest("hex"), f.name).toBe(f.hosted!.sha256);
    expect(f.url.endsWith(`/${f.name}`), f.name).toBe(true);
  }
  // The files WebFlukt does not host say where to get them.
  for (const f of dataFiles.filter((d) => !d.hosted)) expect(f.url, f.name).toMatch(/^https:\/\//);
});

test("Flukt flies around the Earth with the hosted ephemerides and Earth orientation, given as bytes", async () => {
  const config = {
    format_version: 1,
    run: {
      central_body: "earth",
      integration_frame: "earth_inertial",
      epoch: "2026-06-01T00:00:00Z",
      ephemerides: "de440s.bsp",
      earth_orientation: { mode: "full", data: "finals2000A.all" },
    },
    setup: {
      models: { gravity: { type: "j2" }, sun: { type: "third_body", body: "sun" }, moon: { type: "third_body", body: "moon" } },
      vehicle: { mass: 100 },
      initial_state: {
        position: { cartesian: [7e6, 0, 0], frame: "inertial" },
        velocity: { cartesian: [0, 7546, 0], frame: "inertial" },
      },
      stop: "time >= 3600",
      record: { r: { variables: ["time", "sun.position.x", "geo.latitude"] } },
    },
  };
  const project = {
    main: "main.jsonc",
    files: { "main.jsonc": JSON.stringify(config), "de440s.bsp": bytesOf("de440s.bsp"), "finals2000A.all": bytesOf("finals2000A.all") },
  };
  const withFiles = await run(flukt, { project, record: [] }, hooks());
  expect(withFiles.status, withFiles.message).toBe("finished");
  // Without the files, Flukt's analytic Sun is 2 to 5 km from DE440's.
  const analytic = { ...config, run: { central_body: "earth", integration_frame: "earth_inertial", epoch: "2026-06-01T00:00:00Z" } };
  const without = await run(flukt, { project: { main: "main.jsonc", files: { "main.jsonc": JSON.stringify(analytic) } }, record: [] }, hooks());
  const sunX = (r: typeof without) => r.recordings.r!.data["sun.position.x"]!.at(-1)!;
  expect(Math.abs(sunX(withFiles) - sunX(without))).toBeGreaterThan(100);
  expect(Math.abs(sunX(withFiles) - sunX(without))).toBeLessThan(10_000);
});

test("Flukt turns the Moon with the hosted orientation file, given as bytes", async () => {
  const config = {
    format_version: 1,
    run: {
      central_body: "moon",
      integration_frame: "moon_inertial",
      epoch: "2027-06-01T12:00:00Z",
      ephemerides: "de440s.bsp",
      orientation: { mode: "full", file: "moon_pa_de440_200625.bpc", frame: "mean_earth" },
    },
    setup: {
      models: { gravity: { type: "point_mass" }, earth: { type: "third_body", body: "earth" } },
      vehicle: { mass: 100 },
      initial_state: {
        position: { cartesian: [1.837e6, 0, 0], frame: "inertial" },
        velocity: { cartesian: [0, 1633, 0], frame: "inertial" },
      },
      stop: "time >= 3600",
      record: { r: { variables: ["time", "geo.longitude"] } },
    },
  };
  const project = {
    main: "main.jsonc",
    files: {
      "main.jsonc": JSON.stringify(config),
      "de440s.bsp": bytesOf("de440s.bsp"),
      "moon_pa_de440_200625.bpc": bytesOf("moon_pa_de440_200625.bpc"),
    },
  };
  const result = await run(flukt, { project, record: [] }, hooks());
  expect(result.status, result.message).toBe("finished");
});
