import type { DataNeed } from "../project/datafiles";

/** Where a hosted data file is: coming, here, or failed. */
export type DataState =
  | { state: "loading"; received: number; total: number }
  | { state: "ready" }
  | { state: "failed"; error: string };

interface Props {
  needs: DataNeed[];
  states: Record<string, DataState | undefined>;
}

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

/** The data files the project's configurations name: the hosted ones with their copy's date and
 *  how far they have come, and where to get the others (design note, section 6). */
export function DataFilesBar({ needs, states }: Props) {
  if (needs.length === 0) return null;
  return (
    <ul className="data-files" aria-label="Data files" data-testid="data-files">
      {needs.map(({ file, path }) => {
        const s = states[file.name];
        const title = `${file.description}. ${file.hosted ? `${file.hosted.publisher}. ${file.hosted.terms}` : ""}`;
        return (
          <li key={path} title={title}>
            <span className="name">{path}</span>{" "}
            {file.hosted ? (
              s?.state === "ready" ? (
                <span className="ok">
                  ✓ WebFlukt's copy of {file.hosted.copied}
                </span>
              ) : s?.state === "failed" ? (
                <span className="bad">could not be fetched: {s.error}</span>
              ) : (
                <span className="muted">
                  fetching WebFlukt's copy{s?.state === "loading" ? `: ${megabytes(s.received)} of ${megabytes(s.total)}` : "…"}
                </span>
              )
            ) : (
              <span className="bad">
                is not in the project, and WebFlukt does not host it. Get it from{" "}
                <a href={file.url} target="_blank" rel="noopener noreferrer">
                  {new URL(file.url).hostname}
                </a>{" "}
                and drop it onto the page.
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
