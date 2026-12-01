// Library file export and import (PRD §12.4 "user library (global, exportable)", ADR-0049).
import { APP_VERSION } from '../app/version';
import { downloadBytes } from '../package/download';
import { library, useLibraryStore, type MergeReport } from '../store/library';
import { buildLibraryFile, readLibraryFile } from './model';

/** `tonnage-library-2026-12-01.json` */
export function libraryFileName(now: number): string {
  return `tonnage-library-${new Date(now).toISOString().slice(0, 10)}.json`;
}

/** The current library as the bytes of a library file. */
export function libraryFileBytes(now: number): Uint8Array {
  const file = buildLibraryFile(useLibraryStore.getState(), new Date(now).toISOString(), APP_VERSION);
  return new TextEncoder().encode(`${JSON.stringify(file, null, 2)}\n`);
}

export function downloadLibrary(now = Date.now()): void {
  downloadBytes(libraryFileBytes(now), libraryFileName(now), 'application/json');
}

export type ImportOutcome =
  { ok: true; report: MergeReport; problems: string[] } | { ok: false; message: string };

/** Reads a library file and merges it into the running library (same identity, other content → replaced). */
export async function importLibraryText(text: string): Promise<ImportOutcome> {
  const lib = library();
  if (!lib) return { ok: false, message: 'the library is not running' };
  const read = readLibraryFile(text);
  if (!read.ok) return read;
  try {
    return { ok: true, report: await lib.merge(read.contents), problems: read.problems };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
