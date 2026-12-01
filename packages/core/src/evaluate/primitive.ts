// One primitive of a line through steps 5–6 of the pipeline (docs/KERNEL.md §16, ARCHITECTURE §3): resolve its
// material, evaluate its geometry, attach provenance to the basis. Shared by evaluateEquipment and evaluatePart
// so the part authoring harness weighs exactly as the equipment does (ADR-0050). Pure; never throws.
import { describeProvenance } from '../datasets/resolve';
import { primitiveGeometry, type GeometryContext, type PrimitiveGeometry } from '../geometry/primitives';
import {
  materialGeometryContext,
  primitiveMaterialRequest,
  type MaterialResolution,
  type MaterialRequest,
  type ResolvedMaterial,
} from '../materials/resolve';
import type { Diagnostic, Primitive, PrimitiveResult, Provenance } from '../model/lines';

/** What a primitive needs from the evaluation: the material resolver and the dataset row resolvers. */
export interface PrimitiveDeps {
  resolveMaterial: (request: MaterialRequest) => MaterialResolution;
  resolvers: Pick<GeometryContext, 'resolvePipe' | 'resolveSection'>;
}

export interface PrimitiveOutcome {
  result: PrimitiveResult;
  geometry: PrimitiveGeometry;
  material?: ResolvedMaterial;
  /** Dataset provenance of the geometry, then the caller's extra provenance for this primitive. */
  provenance: Provenance[];
  /** Material resolution, then geometry diagnostics. */
  diagnostics: Diagnostic[];
}

/**
 * Evaluate one numeric primitive of line `lineId` (KERNEL §1, §14.3): masses kg, areas m², volumes m³, lengths m,
 * all × qty. The basis is the geometry basis, followed by `[provenance; …]` when any row was used.
 */
export function evaluatePrimitive(
  p: Primitive,
  lineId: string,
  deps: PrimitiveDeps,
  extraProvenance: readonly Provenance[] = [],
): PrimitiveOutcome {
  const diagnostics: Diagnostic[] = [];
  const req: MaterialRequest = primitiveMaterialRequest(p);
  let mat: MaterialResolution | undefined;
  if (req.form !== undefined || req.ref !== undefined) {
    mat = deps.resolveMaterial(req);
    diagnostics.push(...mat.diagnostics);
  }
  const m = mat?.material;
  const g = primitiveGeometry(p, { ...materialGeometryContext(m), ...deps.resolvers });
  diagnostics.push(...g.diagnostics);
  const provenance = [...g.provenance, ...extraProvenance];
  const basis = provenance.length
    ? `${g.basis} [${provenance.map(describeProvenance).join('; ')}]`
    : g.basis;
  const result: PrimitiveResult = {
    lineId,
    id: p.id,
    kind: p.kind,
    qty: p.qty,
    finishedKg: g.finishedKg,
    basis,
  };
  if (g.areaM2 !== undefined) result.areaM2 = g.areaM2;
  if (g.solidVolumeM3 !== undefined) result.solidVolumeM3 = g.solidVolumeM3;
  if (g.lengthM !== undefined) result.lengthM = g.lengthM;
  if (g.kgPerM !== undefined) result.kgPerM = g.kgPerM;
  if (g.orderedKg !== undefined) result.orderedKg = g.orderedKg;
  if (m) result.material = { specId: m.specId, specName: m.specName, familyId: m.familyId, form: m.form };
  const out: PrimitiveOutcome = { result, geometry: g, provenance, diagnostics };
  if (m) out.material = m;
  return out;
}

/** Local name of a derived primitive id for the line basis: `<lineId>:web` → `web`. */
export function localPrimitiveId(lineId: string, primitiveId: string): string {
  return primitiveId.startsWith(`${lineId}:`) ? primitiveId.slice(lineId.length + 1) : primitiveId;
}
