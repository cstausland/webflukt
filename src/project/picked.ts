// Files the user gives the page: dropped onto it, or chosen with a file or folder picker.

import { cleanPath, leftOut, limits, type FileEntry } from "./files";

/** A file given to the page, with its path inside what was given, before it is read. */
export interface Picked {
  path: string;
  file: File;
}

/** What was dropped or chosen: the files, and whether a folder was among them. */
export interface PickedFiles {
  files: Picked[];
  folder: boolean;
}

function readDirectory(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject));
}

function fileOf(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** Every file under the dropped entries, leaving out hidden ones without reading them. */
async function walk(entries: FileSystemEntry[], out: Picked[]): Promise<void> {
  for (const entry of entries) {
    const path = entry.fullPath.replace(/^\/+/, "");
    if (leftOut(path)) continue;
    if (entry.isFile) {
      out.push({ path, file: await fileOf(entry as FileSystemFileEntry) });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // A reader gives a directory's entries a batch at a time, until a batch is empty.
      for (;;) {
        const batch = await readDirectory(reader);
        if (batch.length === 0) break;
        await walk(batch, out);
      }
    }
    if (out.length > limits.files) return;
  }
}

/**
 * What was dropped. The browser lets the dropped items be read only during the drop event, so
 * this must be called in its handler, before anything is awaited.
 */
export function droppedFiles(data: DataTransfer): Promise<PickedFiles> {
  const entries: FileSystemEntry[] = [];
  for (const item of data.items) {
    const entry = item.kind === "file" ? item.webkitGetAsEntry() : null;
    if (entry) entries.push(entry);
  }
  const folder = entries.some((e) => e.isDirectory);
  const plain: PickedFiles = { files: [...data.files].map((file) => ({ path: file.name, file })), folder: false };
  // Without entries (an older browser), the plain files.
  if (entries.length === 0) return Promise.resolve(plain);
  const files: Picked[] = [];
  // Where the entries cannot be read but no folder was dropped, the plain files will do. (WebKit
  // cannot read entries of files dropped by a script rather than from the disk.)
  return walk(entries, files).then(
    () => ({ files, folder }),
    (e: unknown) => {
      if (folder) throw e;
      return plain;
    },
  );
}

/** What a file or folder picker gave. A folder picker gives each file's path under the folder. */
export function chosenFiles(list: FileList): PickedFiles {
  const files = [...list].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
  return { files: files.filter((f) => !leftOut(cleanPath(f.path) ?? f.path)), folder: files.some((f) => f.path.includes("/")) };
}

/** The bytes of the picked files, and the paths of those left unread for being beyond the
 *  limits, with why. */
export async function readPicked(files: Picked[]): Promise<{ entries: FileEntry[]; skipped: string[] }> {
  let total = 0;
  const entries: FileEntry[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    const why =
      f.file.size > limits.fileSize ? `larger than ${limits.fileSize / 1024 / 1024} MB`
      : total + f.file.size > limits.total ? `more than ${limits.total / 1024 / 1024} MB in all`
      : entries.length >= limits.files ? `more than ${limits.files} files`
      : null;
    if (why) {
      skipped.push(`${f.path}: ${why}`);
      continue;
    }
    total += f.file.size;
    entries.push({ path: f.path, bytes: new Uint8Array(await f.file.arrayBuffer()) });
  }
  return { entries, skipped };
}
