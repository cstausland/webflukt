// The Web Worker that runs Flukt, so that the page stays responsive during a run. A run pauses
// between slices, which lets a stop, a check or another request through. The last run's
// simulation is kept, so that its recordings can be written in any of Flukt's formats.

import createFlukt from "../../vendor/flukt/flukt.js";
import type { MainModule, Model, Simulation } from "../../vendor/flukt/flukt.js";
import type { FromWorker, ToWorker } from "./protocol";
import { check, errorMessage, run } from "./runner";
import type { Recording } from "./types";

let flukt: MainModule | null = null;
let output: string[] = [];
let stopping: number | null = null;
let last: { model: Model; sim: Simulation } | null = null;

function post(message: FromWorker, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

const buffers = (recordings: Record<string, Recording>): Transferable[] =>
  Object.values(recordings).flatMap((r) => Object.values(r.data).map((d) => d.buffer as ArrayBuffer));

// A pause that lets the messages waiting for the worker through, without the delay of a timer.
const channel = new MessageChannel();
let resume: (() => void) | null = null;
channel.port1.onmessage = () => {
  const r = resume;
  resume = null;
  r?.();
};
function pause(): Promise<void> {
  return new Promise((r) => {
    resume = r;
    channel.port2.postMessage(null);
  });
}

function forgetLast(): void {
  last?.sim.delete();
  last?.model.delete();
  last = null;
}

async function start(module: WebAssembly.Module): Promise<void> {
  flukt = await createFlukt({
    instantiateWasm(
      imports: WebAssembly.Imports,
      receive: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
    ) {
      void WebAssembly.instantiate(module, imports).then((instance) => receive(instance, module));
      return {};
    },
    print: (text: string) => output.push(text),
    printErr: (text: string) => output.push(text),
  });
  post({
    type: "ready",
    info: { version: flukt.version(), revision: flukt.gitRevision(), builtins: flukt.reference().variables },
  });
}

async function handle(message: ToWorker): Promise<void> {
  if (message.type === "init") {
    await start(message.module);
    return;
  }
  if (message.type === "stop") {
    stopping = message.id;
    return;
  }
  if (!flukt) throw new Error("Flukt has not started");
  const { id } = message;
  switch (message.type) {
    case "check":
      post({ type: "checked", id, result: check(flukt, message.project) });
      return;
    case "conversion": {
      let conversion = null;
      try {
        const offset = flukt.convert(0, message.from, message.to);
        conversion = { scale: flukt.convert(1, message.from, message.to) - offset, offset };
      } catch {
        // Not a unit Flukt knows, or not of the same kind.
      }
      post({ type: "conversion", id, conversion });
      return;
    }
    case "recording": {
      if (!last) throw new Error("there is no run to write a recording of");
      const data = last.sim.recording(message.recorder, message.format);
      post({ type: "recording", id, data }, typeof data === "string" ? [] : [data.buffer as ArrayBuffer]);
      return;
    }
    case "run": {
      forgetLast();
      output = [];
      const result = await run(flukt, message.request, {
        now: () => performance.now(),
        sliceMs: message.sliceMs,
        progress: (progress) => post({ type: "progress", id, progress }, buffers(progress.rows)),
        pause,
        stopRequested: () => stopping === id,
        keep: (model, sim) => {
          last = { model, sim };
        },
      });
      result.output = output;
      output = [];
      // The recordings' arrays move to the page instead of being copied.
      post({ type: "done", id, result }, buffers(result.recordings));
      return;
    }
  }
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  handle(message).catch((e: unknown) => {
    const id = "id" in message ? message.id : null;
    post({ type: "error", id, message: errorMessage(e) });
  });
};
