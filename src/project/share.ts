// Share links: a small project compressed into the part of the address after "#", which the
// browser never sends to the server (design note, section 5). Larger projects are shared as zip
// files.

import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import { cleanPath } from "./files";
import type { ChartView, ProjectView } from "./project";

/** What a share link holds: the text files, and the charts the app showed. */
export interface Shared {
  name: string;
  main: string;
  files: Record<string, string>;
  view: ProjectView | null;
}

/** The address's hash starts with this, then the project. */
export const linkPrefix = "project=";

/**
 * The longest project a link holds, in characters after "#". Browsers take far longer
 * addresses, but mail and chat programs may cut them short.
 */
export const maxLinkLength = 64_000;

/** The format of the text inside a link; a newer WebFlukt may make other ones. */
const formatVersion = 1;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** The hash of a share link for a project, without the "#". */
export function shareHash(shared: Shared): string {
  const payload = {
    webflukt: formatVersion,
    name: shared.name,
    main: shared.main,
    files: shared.files,
    ...(shared.view ? { charts: shared.view.charts, units: shared.view.units } : {}),
  };
  return linkPrefix + toBase64Url(deflateSync(strToU8(JSON.stringify(payload)), { level: 9 }));
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");

/** The project a share link holds. It came from elsewhere, so every part is checked. */
function readPayload(payload: unknown): Shared {
  if (!isRecord(payload) || typeof payload.webflukt !== "number") throw new Error("the link holds no project");
  if (payload.webflukt > formatVersion) throw new Error("the link was made by a newer WebFlukt");
  const { name, main, files, charts, units } = payload;
  if (typeof name !== "string" || typeof main !== "string" || !isRecord(files)) {
    throw new Error("the link's project is incomplete");
  }
  const clean: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) {
    const p = cleanPath(path);
    if (!p || typeof text !== "string") throw new Error(`the link's file "${path}" cannot be read`);
    clean[p] = text;
  }
  const mainPath = cleanPath(main);
  if (!mainPath || !(mainPath in clean)) throw new Error("the link's project lacks the file it runs");
  let view: ProjectView | null = null;
  if (charts !== undefined || units !== undefined) {
    const chartList: ChartView[] = [];
    if (Array.isArray(charts)) {
      for (const c of charts as unknown[]) {
        if (isRecord(c) && typeof c.x === "string" && isStrings(c.ys)) chartList.push({ x: c.x, ys: c.ys });
      }
    }
    const unitMap: Record<string, string> = {};
    if (isRecord(units)) for (const [k, u] of Object.entries(units)) if (typeof u === "string") unitMap[k] = u;
    view = { charts: chartList, units: unitMap };
  }
  return { name: name.trim().slice(0, 200) || "Shared project", main: mainPath, files: clean, view };
}

/**
 * The project in an address's hash, such as location.hash; null if it holds none. Throws, with a
 * message for the user, if the link is damaged.
 */
export function sharedIn(hash: string): Shared | null {
  const h = hash.replace(/^#/, "");
  if (!h.startsWith(linkPrefix)) return null;
  const data = h.slice(linkPrefix.length);
  if (data.length > 4 * maxLinkLength) throw new Error("the link is longer than WebFlukt makes them");
  let payload: unknown;
  try {
    payload = JSON.parse(strFromU8(inflateSync(fromBase64Url(data))));
  } catch {
    throw new Error("the link is damaged or cut short");
  }
  return readPayload(payload);
}
