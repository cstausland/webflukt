// The hosted data files, fetched from this site the first time a project names one, and kept in
// the browser's cache after that (design note, section 6). Each is checked against its SHA-256.

import type { Project } from "../engine/types";
import type { DataFile, DataNeed } from "./datafiles";

const cacheName = "webflukt-data";

/** The files fetched while the page is open, by name. */
const fetched = new Map<string, Promise<Uint8Array>>();

function addressOf(file: DataFile): string {
  return `${import.meta.env.BASE_URL}data/${file.name}`;
}

/** The cache's key for a copy: its address and SHA-256, so that a new copy is a new entry. */
function keyOf(file: DataFile): string {
  return `${addressOf(file)}?sha256=${file.hosted?.sha256 ?? ""}`;
}

async function sha256(bytes: Uint8Array): Promise<string | null> {
  // crypto.subtle is there only on secure pages (https, or localhost).
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(cacheName);
  } catch {
    // Not kept: a private window, or a page that is not secure.
    return null;
  }
}

/** The bytes of a response, reporting how many have come. */
async function readAll(response: Response, total: number, progress: (received: number) => void): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const out = new Uint8Array(total);
  const reader = response.body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.length > total) throw new Error("the file is larger than its copy should be");
    out.set(value, received);
    received += value.length;
    progress(received);
  }
  if (received !== total) throw new Error(`only ${received} of ${total} bytes came`);
  return out;
}

async function load(file: DataFile, progress: (received: number, total: number) => void): Promise<Uint8Array> {
  const copy = file.hosted;
  if (!copy) throw new Error(`WebFlukt does not host ${file.name}`);
  const cache = await openCache();
  const key = keyOf(file);
  const kept = await cache?.match(key);
  if (kept) {
    const bytes = new Uint8Array(await kept.arrayBuffer());
    const sum = await sha256(bytes);
    if (bytes.length === copy.size && (sum === null || sum === copy.sha256)) {
      progress(copy.size, copy.size);
      return bytes;
    }
    await cache?.delete(key);
  }
  const response = await fetch(addressOf(file));
  if (!response.ok) throw new Error(`the site answered ${response.status} ${response.statusText}`);
  const bytes = await readAll(response, copy.size, (received) => progress(received, copy.size));
  const sum = await sha256(bytes);
  if (sum !== null && sum !== copy.sha256) throw new Error("the file that came is not the copy this version of WebFlukt hosts");
  if (cache) {
    try {
      await cache.put(key, new Response(bytes as BodyInit, { headers: { "Content-Type": "application/octet-stream" } }));
      // Older copies of the same file are no longer needed.
      for (const request of await cache.keys()) {
        const url = new URL(request.url);
        if (url.pathname === new URL(addressOf(file), location.href).pathname && request.url !== new URL(key, location.href).href) {
          await cache.delete(request);
        }
      }
    } catch {
      // Not kept; it is fetched again next time.
    }
  }
  return bytes;
}

/**
 * A hosted data file's bytes: from the page's memory, else the browser's cache, else this site.
 * `progress` reports bytes as they come. A failed fetch is tried again on the next call.
 */
export function fetchDataFile(file: DataFile, progress: (received: number, total: number) => void): Promise<Uint8Array> {
  let pending = fetched.get(file.name);
  if (!pending) {
    pending = load(file, progress);
    fetched.set(file.name, pending);
    pending.catch(() => fetched.delete(file.name));
  }
  return pending;
}

/** The project with the hosted data files it names, as far as they come. Those that failed
 *  before are left out, and so are those that fail now: Flukt then says which file is missing. */
export async function withData(project: Project, needs: DataNeed[], failed: Set<string>): Promise<Project> {
  const hosted = needs.filter((n) => n.file.hosted && !failed.has(n.file.name));
  if (hosted.length === 0) return project;
  const files = { ...project.files };
  await Promise.all(
    hosted.map(async (n) => {
      try {
        files[n.path] = await fetchDataFile(n.file, () => {});
      } catch {
        // Left out.
      }
    }),
  );
  return { main: project.main, files };
}
