import { useSyncExternalStore } from "react";

const query = window.matchMedia("(prefers-color-scheme: dark)");

/** Whether the system asks for dark colours, following changes. */
export function useDarkMode(): boolean {
  return useSyncExternalStore(
    (notify) => {
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => query.matches,
  );
}

function onResize(notify: () => void): () => void {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
}

/** The width of the browser's window, following changes. */
export function useViewportWidth(): number {
  return useSyncExternalStore(onResize, () => window.innerWidth);
}

/** The height of the browser's window, following changes. */
export function useViewportHeight(): number {
  return useSyncExternalStore(onResize, () => window.innerHeight);
}

/** The value of a colour defined in app.css. */
export function cssColour(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
