/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

/** apps/web/package.json `version`, set by `define` in vite.config.ts and vitest.config.ts. */
declare const __APP_VERSION__: string;

// File System Access API pickers (Chromium; absent in Firefox and Safari, ADR-0031).
interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: { description?: string; accept: Record<string, string[]> }[];
  excludeAcceptAllOption?: boolean;
  id?: string;
}
interface Window {
  showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
}
