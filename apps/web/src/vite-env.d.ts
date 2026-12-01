/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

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
