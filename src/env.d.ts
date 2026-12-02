// The build's settings that the app reads (vite.config.ts).

interface ImportMetaEnv {
  /** "true" in the unannounced preview at the real address (design note, section 9.5). */
  readonly VITE_PREVIEW?: string;
}
