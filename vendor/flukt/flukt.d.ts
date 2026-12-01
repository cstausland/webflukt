// TypeScript bindings for emscripten-generated code.  Automatically generated at compile time.
interface WasmModule {
}

type EmbindString = ArrayBuffer|Uint8Array|Uint8ClampedArray|Int8Array|string;
export interface ClassHandle {
  isAliasOf(other: ClassHandle): boolean;
  delete(): void;
  deleteLater(): this;
  isDeleted(): boolean;
  // @ts-ignore - If targeting lower than ESNext, this symbol might not exist.
  [Symbol.dispose](): void;
  clone(): this;
}
export interface ControllerContext extends ClassHandle {
  readonly time: number;
  readonly phase: string;
  get(_0: EmbindString): number | number[];
  set(_0: EmbindString, _1: number | ArrayLike<number>): void;
  log(_0: EmbindString): void;
  stop(_0: EmbindString): void;
}

export interface Simulation extends ClassHandle {
  readonly time: number;
  readonly phase: string;
  readonly status: "running" | "finished" | "failed";
  readonly message: string;
  run(): "running" | "finished" | "failed";
  advanceTo(_0: number): "running" | "finished" | "failed";
  advanceBy(_0: number): "running" | "finished" | "failed";
  step(): "running" | "finished" | "failed";
  initialize(): void;
  get(_0: EmbindString): number;
  getValues(_0: EmbindString): Float64Array;
  set(_0: EmbindString, _1: number | ArrayLike<number>): void;
  variables(): string[];
  variableInfo(): { name: string; shape: "scalar" | "vector" | "quaternion" | "matrix"; origin: "computed" | "defined" | "stored"; unit: string; description: string }[];
  recorderNames(): string[];
  results(_0: EmbindString): { columns: string[]; units: string[]; rows: number; data: Record<string, Float64Array> };
  results(_0: EmbindString, _1: number): { columns: string[]; units: string[]; rows: number; data: Record<string, Float64Array> };
  csv(_0: EmbindString): string;
  recording(_0: EmbindString, _1: EmbindString): string | Uint8Array;
  releases(): string;
  linearize(_0: any): any;
  startSensitivities(_0: string[] | undefined): void;
  save(_0: boolean | undefined): string;
  save(): string;
  sensitivities(): any;
  events(): { time: number; phase: string; text: string }[];
  statistics(): { steps: number; rejectedSteps: number; evaluations: number };
  clone(): this;
}

export interface Group extends ClassHandle {
  readonly time: number;
  readonly status: "running" | "finished" | "failed";
  readonly message: string;
  run(): "running" | "finished" | "failed";
  advanceTo(_0: number): "running" | "finished" | "failed";
  get(_0: EmbindString): number;
  getValues(_0: EmbindString): Float64Array;
  set(_0: EmbindString, _1: number): void;
  members(): string[];
  variables(): string[];
  results(_0: EmbindString, _1: string | undefined): { columns: string[]; units: string[]; rows: number; data: Record<string, Float64Array> };
  results(_0: EmbindString): { columns: string[]; units: string[]; rows: number; data: Record<string, Float64Array> };
  recording(_0: EmbindString): string;
  save(_0: boolean | undefined): string;
  save(): string;
  events(): { time: number; text: string }[];
}

export interface Model extends ClassHandle {
  simulation(): Simulation;
  simulation(_0: Record<string, number> | undefined): Simulation;
  restore(_0: EmbindString): Simulation;
  resolvedConfig(): string;
  provenance(): string;
  variableInfo(): { name: string; shape: "scalar" | "vector" | "quaternion" | "matrix"; origin: "computed" | "defined" | "stored"; unit: string; description: string }[];
}

interface EmbindModule {
  version(): string;
  convert(_0: number, _1: EmbindString, _2: EmbindString): number;
  gitRevision(): string;
  hasErfa(): boolean;
  hasLua(): boolean;
  readVehicle(_0: EmbindString, _1: { files?: Record<string, string | Uint8Array>; baseDir?: string; functions?: Record<string, (inputs: number[]) => number>; controllers?: Record<string, (context: ControllerContext) => number | void> } | undefined): string;
  checkVehicle(_0: EmbindString, _1: { files: Record<string, string | Uint8Array>; baseDir?: string; run?: boolean; functions?: Record<string, (inputs: number[]) => number>; controllers?: Record<string, (context: ControllerContext) => number | void> }): string;
  reference(): { variables: { name: string; shape: "scalar" | "vector" | "quaternion" | "matrix"; origin: "computed" | "defined" | "stored"; unit: string; description: string }[]; models: Record<string, unknown>[]; controllers: Record<string, unknown>[]; methods: string[] };
  schema(_0: "configuration" | "vehicle" | "group"): Record<string, unknown>;
  ControllerContext: {};
  Simulation: {};
  Group: {
    fromText(_0: EmbindString, _1: { files?: Record<string, string | Uint8Array>; baseDir?: string; functions?: Record<string, (inputs: number[]) => number>; controllers?: Record<string, (context: ControllerContext) => number | void> } | undefined): Group;
    fromText(_0: EmbindString): Group;
    fromObject(_0: object, _1: { files?: Record<string, string | Uint8Array>; baseDir?: string; functions?: Record<string, (inputs: number[]) => number>; controllers?: Record<string, (context: ControllerContext) => number | void> } | undefined): Group;
    fromObject(_0: object): Group;
    restore(_0: EmbindString, _1: EmbindString, _2: { files?: Record<string, string | Uint8Array>; baseDir?: string; functions?: Record<string, (inputs: number[]) => number>; controllers?: Record<string, (context: ControllerContext) => number | void> } | undefined): Group;
  };
  Model: {
    fromText(_0: EmbindString, _1: { files?: Record<string, string | Uint8Array>; baseDir?: string; functions?: Record<string, (inputs: number[]) => number>; controllers?: Record<string, (context: ControllerContext) => number | void> } | undefined): Model;
    fromText(_0: EmbindString): Model;
    fromObject(_0: object, _1: { files?: Record<string, string | Uint8Array>; baseDir?: string; functions?: Record<string, (inputs: number[]) => number>; controllers?: Record<string, (context: ControllerContext) => number | void> } | undefined): Model;
    fromObject(_0: object): Model;
  };
}

export type MainModule = WasmModule & EmbindModule;
export default function MainModuleFactory (options?: unknown): Promise<MainModule>;
