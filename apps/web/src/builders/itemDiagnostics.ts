// Kernel diagnostics of a list section by item id and field (ADR-0034). Builders report paths such as
// `internals.2.topElevation` or `platforms.0.presetId`; a tab shows the message on the cell of that field.
// A path that names the item only (or a sub-object such as `.holdDown`, `.part`) lands on `fallback`.
import type { Diagnostic, RoundingTable, UnitSystem } from '@oet/tonnage-core';
import { localizeLabel } from '../app/lineLabel';

export function itemDiagnostics(
  diagnostics: readonly Diagnostic[],
  section: string,
  items: readonly { id: string }[],
  fields: readonly string[],
  fallback: string,
  alias: Readonly<Record<string, string>> = {},
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const re = new RegExp(`^${section}\\.(\\d+)(?:\\.(.*))?$`);
  for (const d of diagnostics) {
    if (d.severity === 'info') continue;
    const m = re.exec(d.path ?? '');
    if (!m) continue;
    const item = items[Number(m[1])];
    if (!item) continue;
    const tail = (m[2] ?? '').split('.')[0] ?? '';
    const field = alias[tail] ?? (fields.includes(tail) ? tail : fallback);
    const byField = out.get(item.id) ?? new Map<string, string>();
    if (!byField.has(field)) byField.set(field, d.message);
    out.set(item.id, byField);
  }
  return out;
}

/** Sum of `finishedKg` over the lines of one source item (`sourceId`), with their labels for the basis tooltip. */
export function linesBySource(
  lines: readonly { sourceId?: string | undefined; finishedKg: number; label: string }[],
  unitSystem: UnitSystem = 'metric',
  rounding?: RoundingTable,
): Map<string, { kg: number; labels: string[] }> {
  const m = new Map<string, { kg: number; labels: string[] }>();
  for (const l of lines) {
    if (!l.sourceId) continue;
    const e = m.get(l.sourceId) ?? { kg: 0, labels: [] };
    e.kg += l.finishedKg;
    e.labels.push(localizeLabel(l.label, unitSystem, rounding));
    m.set(l.sourceId, e);
  }
  return m;
}
