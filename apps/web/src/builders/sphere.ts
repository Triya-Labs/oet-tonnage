// Sphere columns and bracing on the Supports tab (ADR-0083): edits to `VesselBody.sphere` as pure functions, and the
// kernel lines and diagnostics the panel shows. Inputs only: the kernel weighs (KERNEL §4.1).
import {
  sphereDefaultSupports,
  sphereLineId,
  sphereShellOf,
  type Diagnostic,
  type Equipment,
  type EvaluatedLine,
  type SphereSupports,
} from '@oet/tonnage-core';

/** The fields the panel edits. Lengths mm; `undefined` clears an optional field. */
export type SphereSupportField =
  | 'equatorHeight'
  | 'columns.count'
  | 'columns.sectionId'
  | 'columns.length'
  | 'bracing.sectionId'
  | 'bracing.bays'
  | 'bracing.height'
  | 'bracing.length';

/**
 * `sphere` with one field set. `bracing.sectionId` blank removes the bracing; a bracing field other than the section
 * on a sphere without bracing is ignored (there is nothing to size). Optional fields take `undefined` to clear.
 */
export function setSphereField(
  sphere: SphereSupports,
  field: SphereSupportField,
  value: number | string | undefined,
): SphereSupports {
  const num = typeof value === 'number' ? value : undefined;
  const text = typeof value === 'string' ? value.trim() : '';
  switch (field) {
    case 'equatorHeight':
      return num === undefined ? sphere : { ...sphere, equatorHeight: num };
    case 'columns.count':
      return num === undefined ? sphere : { ...sphere, columns: { ...sphere.columns, count: num } };
    case 'columns.sectionId':
      return text === '' ? sphere : { ...sphere, columns: { ...sphere.columns, sectionId: text } };
    case 'columns.length': {
      const { length: _drop, ...rest } = sphere.columns;
      return { ...sphere, columns: num === undefined ? rest : { ...rest, length: num } };
    }
    case 'bracing.sectionId': {
      if (text === '') {
        const { bracing: _drop, ...rest } = sphere;
        return rest;
      }
      return { ...sphere, bracing: { ...sphere.bracing, sectionId: text } };
    }
    case 'bracing.bays':
    case 'bracing.height':
    case 'bracing.length': {
      if (!sphere.bracing) return sphere;
      const key = field.slice('bracing.'.length) as 'bays' | 'height' | 'length';
      const { [key]: _drop, ...rest } = sphere.bracing;
      return { ...sphere, bracing: num === undefined ? rest : { ...rest, [key]: num } };
    }
  }
}

/**
 * Columns and bracing for a body that has a sphere shell and no `sphere` yet: the kernel's template defaults for its
 * OD (ADR-0083) with the template's sections. `undefined` when the body has no usable sphere shell.
 */
export function defaultSphereSupports(
  equipment: Equipment,
  sections: { column: string; bracing: string } = { column: 'ISHB 450', bracing: 'ISA 100X100X10' },
): SphereSupports | undefined {
  const body = equipment.body;
  if (body.kind !== 'vessel') return undefined;
  const shell = sphereShellOf(body.elements)?.element;
  if (!shell) return undefined;
  const od = shell.diameterBasis === 'OD' ? shell.diameter : shell.diameter + 2 * shell.thickness;
  const d = sphereDefaultSupports(od);
  if (!d) return undefined;
  return {
    equatorHeight: d.equatorHeightMm,
    columns: { sectionId: sections.column, count: d.columnCount },
    bracing: { sectionId: sections.bracing },
  };
}

/** Whether the Supports tab shows the sphere panel: a vessel body with a sphere shell or sphere columns. */
export function hasSpherePanel(equipment: Equipment): boolean {
  const body = equipment.body;
  return body.kind === 'vessel' && (body.sphere !== undefined || sphereShellOf(body.elements) !== undefined);
}

/** The kernel's columns and bracing lines of an equipment (KERNEL §4.1). */
export function sphereLines(
  equipmentId: string,
  lines: readonly EvaluatedLine[],
): { columns?: EvaluatedLine; bracing?: EvaluatedLine } {
  const find = (part: 'columns' | 'bracing') => lines.find((l) => l.id === sphereLineId(equipmentId, part));
  const columns = find('columns');
  const bracing = find('bracing');
  return { ...(columns && { columns }), ...(bracing && { bracing }) };
}

/** Kernel diagnostics about the sphere supports (`sphere.*` codes, or a path under `body.sphere`). */
export function sphereDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return diagnostics.filter((d) => d.code.startsWith('sphere.') || (d.path ?? '').startsWith('body.sphere'));
}
