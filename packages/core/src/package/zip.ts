// Deterministic zip read/write for `.tonnage.zip` packages (docs/KERNEL.md §18.1, ADR-0019), over fflate.
import { unzipSync, zipSync, type Zippable } from 'fflate';

/** Package files: path inside the zip → bytes. */
export type PackageFileMap = Record<string, Uint8Array>;

/**
 * Fixed entry timestamp: 1980-01-01 00:00 local. fflate writes the DOS date from the Date's local fields, so a
 * Date built from local fields gives the same bytes in every time zone (an epoch number would not).
 */
const ZIP_EPOCH = (): Date => new Date(1980, 0, 1, 0, 0, 0);

/**
 * Zip `files` deterministically (KERNEL §18.1): entries sorted by path, fixed timestamp, deflate level 6. The
 * same files give the same bytes on every machine. Pure; never throws for valid paths.
 */
export function writeZip(files: PackageFileMap): Uint8Array {
  const zippable: Zippable = {};
  const mtime = ZIP_EPOCH();
  for (const path of Object.keys(files).sort()) {
    zippable[path] = [files[path]!, { level: 6, mtime }];
  }
  return zipSync(zippable, { mtime });
}

/** A path is safe when it is relative, uses `/`, and has no empty, `.` or `..` segment. */
export function isSafePackagePath(path: string): boolean {
  if (path.length === 0 || path.startsWith('/') || path.includes('\\') || path.includes('\u0000'))
    return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

export type ReadZipResult =
  | { ok: true; files: PackageFileMap; skipped: string[] }
  | { ok: false; reason: 'not-a-zip' | 'too-large'; message: string };

/**
 * Unzip a package (KERNEL §18.3). Directory entries and unsafe paths (absolute, `..`, backslashes) are skipped
 * and listed in `skipped`. Refuses archives whose declared uncompressed size exceeds `maxBytes` (default
 * 256 MiB) before inflating them. Never throws.
 */
export function readZip(bytes: Uint8Array, maxBytes = 256 * 1024 * 1024): ReadZipResult {
  const skipped: string[] = [];
  let total = 0;
  let tooLarge = false;
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith('/')) return false;
        if (!isSafePackagePath(f.name)) {
          skipped.push(f.name);
          return false;
        }
        total += f.originalSize;
        if (total > maxBytes) {
          tooLarge = true;
          return false;
        }
        return true;
      },
    });
  } catch (e) {
    return { ok: false, reason: 'not-a-zip', message: e instanceof Error ? e.message : String(e) };
  }
  if (tooLarge) {
    return {
      ok: false,
      reason: 'too-large',
      message: `The package expands to more than ${maxBytes} bytes.`,
    };
  }
  const files: PackageFileMap = {};
  for (const path of Object.keys(raw).sort()) files[path] = raw[path]!;
  return { ok: true, files, skipped: skipped.sort() };
}
