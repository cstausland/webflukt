// Small settings kept in this browser for the next visit: the open project and the panels' sizes.
// The browser may refuse to keep them, in a private window for example; then they are forgotten.

const prefix = "webflukt.";

export function remember(key: string, value: unknown): void {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    // Not kept.
  }
}

export function recall(key: string): unknown {
  try {
    const text = localStorage.getItem(prefix + key);
    return text === null ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}
