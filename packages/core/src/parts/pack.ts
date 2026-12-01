// Standard pack loader (docs/KERNEL.md §15.6, PRD §12.5): schema, part validation and duplicates.
import type { Diagnostic } from '../model/lines';
import { PackSchema, type Pack } from '../model/parts';
import { partDiagnostics, schemaDiagnostics } from './compile';

export type LoadPackResult =
  { ok: true; pack: Pack; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[] };

/**
 * Load a pack from parsed JSON (a file from `oet-datasets` or the user): validate the schema, then every part
 * (`validatePart`, paths prefixed `parts.<i>.`), then duplicate part id + version and duplicate table names.
 * Refused when any diagnostic is an error, so a broken pack never reaches the library; warnings are returned
 * with the pack. Diagnostics carry `sourceId` = pack id. Never throws. Implements docs/KERNEL.md §15.6.
 */
export function loadPack(input: unknown): LoadPackResult {
  const parsed = PackSchema.safeParse(input);
  if (!parsed.success) {
    const id =
      typeof input === 'object' && input !== null && typeof (input as { id?: unknown }).id === 'string'
        ? (input as { id: string }).id
        : undefined;
    return { ok: false, diagnostics: schemaDiagnostics(parsed.error, 'pack.invalid', id || undefined) };
  }
  const pack = parsed.data;
  const diagnostics: Diagnostic[] = [];
  const parts = new Set<string>();
  pack.parts.forEach((part, i) => {
    diagnostics.push(...partDiagnostics(part, pack.id, `parts.${i}.`));
    const key = `${part.id}@${part.version}`;
    if (parts.has(key)) {
      diagnostics.push({
        severity: 'error',
        code: 'pack.duplicate-part',
        message: `Pack ${pack.id} has part ${part.id} v${part.version} twice.`,
        sourceId: pack.id,
        path: `parts.${i}`,
      });
    }
    parts.add(key);
  });
  const tables = new Set<string>();
  pack.tables.forEach((table, i) => {
    if (tables.has(table.name)) {
      diagnostics.push({
        severity: 'error',
        code: 'pack.duplicate-table',
        message: `Pack ${pack.id} has table "${table.name}" twice.`,
        sourceId: pack.id,
        path: `tables.${i}`,
      });
    }
    tables.add(table.name);
  });
  if (diagnostics.some((d) => d.severity === 'error')) return { ok: false, diagnostics };
  return { ok: true, pack, diagnostics };
}
