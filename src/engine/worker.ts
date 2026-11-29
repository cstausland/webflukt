// The Web Worker that runs Flukt, so that the page stays responsive during a run. It answers
// one request at a time; a run pauses between slices, which lets a stop or a check through.

import createFlukt from "../../vendor/flukt/flukt.js";
import type { MainModule } from "../../vendor/flukt/flukt.js";
import type { FromWorker, ToWorker } from "./protocol";
import { check, errorMessage, run } from "./runner";

let flukt: MainModule | null = null;
let output: string[] = [];
let stopping: number | null = null;

function post(message: FromWorker, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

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
  post({ type: "ready", info: { version: flukt.version(), revision: flukt.gitRevision() } });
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
  if (message.type === "check") {
    post({ type: "checked", id: message.id, result: check(flukt, message.project) });
    return;
  }
  const { id } = message;
  output = [];
  const result = await run(flukt, message.project, {
    now: () => performance.now(),
    sliceMs: message.sliceMs,
    progress: (progress) => post({ type: "progress", id, progress }),
    pause,
    stopRequested: () => stopping === id,
  });
  result.output = output;
  output = [];
  // The recordings' arrays move to the page instead of being copied.
  const transfer = Object.values(result.recordings).flatMap((r) => Object.values(r.data).map((d) => d.buffer));
  post({ type: "done", id, result }, transfer);
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  handle(message).catch((e: unknown) => {
    const id = "id" in message ? message.id : null;
    post({ type: "error", id, message: errorMessage(e) });
  });
};
