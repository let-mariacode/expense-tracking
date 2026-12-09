/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" starts the MSW mock service worker. Off by default; see src/mocks. */
  readonly VITE_MOCKS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
