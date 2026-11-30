// Projects kept in the browser, in IndexedDB, so that they are still there after a reload
// (design note, section 5). Where the browser keeps nothing, in some private windows for
// example, they are kept in memory until the page closes.

import type { Files } from "./files";
import { infoOf, type ProjectInfo, type StoredProject } from "./project";

export interface ProjectStore {
  /** Whether projects outlive the page. */
  readonly lasting: boolean;
  list(): Promise<ProjectInfo[]>;
  load(id: string): Promise<StoredProject | null>;
  save(project: StoredProject): Promise<void>;
  remove(id: string): Promise<void>;
}

const databaseName = "webflukt";
/** Each project's description, small enough to list them all at once. */
const infoStore = "projects";
/** Each project's files, read only when it opens. */
const filesStore = "files";

interface FilesRecord {
  id: string;
  files: Files;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB failed"));
  });
}

function finished(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB stopped"));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(infoStore)) db.createObjectStore(infoStore, { keyPath: "id" });
      if (!db.objectStoreNames.contains(filesStore)) db.createObjectStore(filesStore, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB failed"));
    request.onblocked = () => reject(new Error("another tab holds an older version of WebFlukt's projects"));
  });
}

class IndexedStore implements ProjectStore {
  readonly lasting = true;
  private readonly db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.db = db;
  }

  async list(): Promise<ProjectInfo[]> {
    const t = this.db.transaction(infoStore, "readonly");
    return done(t.objectStore(infoStore).getAll() as IDBRequest<ProjectInfo[]>);
  }

  async load(id: string): Promise<StoredProject | null> {
    const t = this.db.transaction([infoStore, filesStore], "readonly");
    const [info, files] = await Promise.all([
      done(t.objectStore(infoStore).get(id) as IDBRequest<ProjectInfo | undefined>),
      done(t.objectStore(filesStore).get(id) as IDBRequest<FilesRecord | undefined>),
    ]);
    return info && files ? { ...info, files: files.files } : null;
  }

  async save(project: StoredProject): Promise<void> {
    const t = this.db.transaction([infoStore, filesStore], "readwrite");
    t.objectStore(infoStore).put(infoOf(project));
    t.objectStore(filesStore).put({ id: project.id, files: project.files } satisfies FilesRecord);
    await finished(t);
  }

  async remove(id: string): Promise<void> {
    const t = this.db.transaction([infoStore, filesStore], "readwrite");
    t.objectStore(infoStore).delete(id);
    t.objectStore(filesStore).delete(id);
    await finished(t);
  }
}

/** Projects in memory only. */
export class MemoryStore implements ProjectStore {
  readonly lasting = false;
  private readonly projects = new Map<string, StoredProject>();

  list(): Promise<ProjectInfo[]> {
    return Promise.resolve([...this.projects.values()].map(infoOf));
  }

  load(id: string): Promise<StoredProject | null> {
    const p = this.projects.get(id);
    return Promise.resolve(p ? { ...p, files: { ...p.files } } : null);
  }

  save(project: StoredProject): Promise<void> {
    this.projects.set(project.id, { ...project, files: { ...project.files } });
    return Promise.resolve();
  }

  remove(id: string): Promise<void> {
    this.projects.delete(id);
    return Promise.resolve();
  }
}

/** The browser's store of projects, or one in memory if the browser keeps none. */
export async function openStore(): Promise<ProjectStore> {
  try {
    const store = new IndexedStore(await openDatabase());
    // Some browsers open the database and fail on the first use.
    await store.list();
    return store;
  } catch {
    return new MemoryStore();
  }
}
