// Flukt's vendored module and examples, loaded in Node.js for the tests.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import createFlukt from "../../vendor/flukt/flukt.js";
import type { MainModule } from "../../vendor/flukt/flukt.js";
import type { RunHooks } from "../../src/engine/runner";
import type { Progress, Project } from "../../src/engine/types";

export const root = resolve(import.meta.dirname, "..", "..");
export const vendor = join(root, "vendor", "flukt");

export interface Manifest {
  flukt: { version: string; revision: string };
  emscripten: string;
  examples: Record<string, string[]>;
  files: Record<string, string>;
}

export const manifest = JSON.parse(readFileSync(join(vendor, "flukt.json"), "utf8")) as Manifest;

/** The module, with its WebAssembly memory for watching its size. */
export async function loadFlukt(): Promise<{ flukt: MainModule; memory: () => number }> {
  const binary = readFileSync(join(vendor, "flukt.wasm"));
  let memory: WebAssembly.Memory | undefined;
  const flukt = await createFlukt({
    instantiateWasm(
      imports: WebAssembly.Imports,
      receive: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
    ) {
      void WebAssembly.instantiate(binary, imports).then(({ instance, module }) => {
        memory = Object.values(instance.exports).find((e) => e instanceof WebAssembly.Memory);
        receive(instance, module);
      });
      return {};
    },
  });
  return { flukt, memory: () => memory?.buffer.byteLength ?? 0 };
}

/** An example with the files it reads, as the app opens it. */
export function exampleProject(file: string): Project & { files: Record<string, string> } {
  const paths = manifest.examples[file];
  if (!paths) throw new Error(`${file} is not a vendored example`);
  const files: Record<string, string> = {};
  for (const p of paths) files[p] = readFileSync(join(vendor, "examples", p), "utf8");
  return { main: file, files };
}

/** Every vendored example file, for the vehicle check cases. */
export function allExampleFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const path of Object.keys(manifest.files)) {
    if (path.startsWith("examples/")) {
      const p = path.slice("examples/".length);
      files[p] = readFileSync(join(vendor, "examples", p), "utf8");
    }
  }
  return files;
}

/** Hooks for a run without pauses, as long as `stopAfter` slices allow, that keep the progress. */
export function hooks(options: { sliceMs?: number; stopAfterSlices?: number } = {}): RunHooks & {
  slices: number;
  progresses: Progress[];
} {
  const h = {
    slices: 0,
    progresses: [] as Progress[],
    now: () => performance.now(),
    sliceMs: options.sliceMs ?? 50,
    progress(p: Progress) {
      ++h.slices;
      h.progresses.push(p);
    },
    pause: () => Promise.resolve(),
    stopRequested: () => options.stopAfterSlices !== undefined && h.slices >= options.stopAfterSlices,
  };
  return h;
}
