// Material resolution (docs/KERNEL.md §14, PRD §14, ARCHITECTURE §3 step 2): item spec → equipment
// form-default → project form-default; spec ids, names, aliases, family aliases and same-family equivalents;
// density spec-over-family. Problems become Diagnostics, never exceptions.
import type { GeometryContext } from '../geometry/primitives';
import type { Diagnostic, ParamValue, Primitive, PrimitiveKind, Provenance } from '../model/lines';
import type { MaterialForm } from '../model/scalars';
import {
  MATERIAL_LAYERS,
  normalizeMaterialName,
  type LibrarySpec,
  type MaterialLayer,
  type MaterialLibrary,
} from './library';

/** Every diagnostic code `materials/` emits (library build and resolution). */
export const MATERIAL_DIAGNOSTIC_CODES = [
  'material.duplicate-family',
  'material.duplicate-spec',
  'material.family-unknown',
  'material.unknown',
  'material.default-unknown',
  'material.form-mismatch',
  'material.ambiguous',
  'material.equivalent',
  'material.density-missing',
  'material.dataset-row-invalid',
  'material.default-differs',
] as const;
export type MaterialDiagnosticCode = (typeof MATERIAL_DIAGNOSTIC_CODES)[number];

/** The form-defaults in force for one equipment (DATA-MODEL §1–2): project settings and the equipment override. */
export interface MaterialDefaults {
  /** `ProjectSettings.formDefaults`: form → spec id. */
  project: Readonly<Record<MaterialForm, string>>;
  /** `Equipment.formDefaultsOverride`. */
  equipment?: Readonly<Partial<Record<MaterialForm, string>>> | undefined;
}

/** One material lookup. */
export interface MaterialRequest {
  /** The item's own spec: an id, a spec name/alias, or a family name/alias ("SS316L", "CS"). Blank = none. */
  ref?: string | undefined;
  /** Product form the item is made as. Omitted (rate primitives) → the spec's own form and no defaults. */
  form?: MaterialForm | undefined;
  /** Put on the diagnostics: the primitive, element or row asking. */
  sourceId?: string | undefined;
  /** Put on diagnostics about `ref`, e.g. `materialSpecId`. Default-related ones use the settings path. */
  path?: string | undefined;
}

/** How the spec was found. */
export type MaterialMatch = 'id' | 'alias' | 'family' | 'equivalent';

/** A resolved material: what geometry, the BOM basis, the MTO and the rate card need. Density in kg/m³. */
export interface ResolvedMaterial {
  specId: string;
  /** Printed in the basis string (KERNEL §11). */
  specName: string;
  familyId: string;
  /** Absent when the family is not in the library. */
  familyName?: string;
  /** The form asked for (MTO groups family × form); the spec's own form when the request had none. */
  form: MaterialForm;
  /** The spec's own form; differs from `form` only with a `material.form-mismatch` warning. */
  specForm: MaterialForm;
  /** kg/m³; absent → a `material.density-missing` error. */
  densityKgM3?: number;
  densityFrom?: 'spec' | 'family';
  /** Which step of the resolution order supplied the spec. */
  via: 'item' | 'equipment' | 'project';
  matchedBy: MaterialMatch;
  layer: MaterialLayer;
  /** The spec row, then the family row when the density came from it. */
  provenance: Provenance[];
}

export interface MaterialResolution {
  material?: ResolvedMaterial;
  diagnostics: Diagnostic[];
}

// ── lookup ──────────────────────────────────────────────────────────────────────────────────────────

interface Match {
  entry: LibrarySpec;
  matchedBy: MaterialMatch;
  formMismatch: boolean;
  /** Candidates tied after the preference rules (the chosen one first); empty when the choice was clear. */
  ambiguous: LibrarySpec[];
}

const layerRank = (l: MaterialLayer): number => MATERIAL_LAYERS.indexOf(l);

/** Preferred id (the effective form-default) → the only candidate → the highest layer's first (ambiguous if tied). */
function pick(
  cands: readonly LibrarySpec[],
  preferId: string | undefined,
): Pick<Match, 'entry' | 'ambiguous'> {
  const preferred = preferId === undefined ? undefined : cands.find((e) => e.spec.id === preferId);
  if (preferred) return { entry: preferred, ambiguous: [] };
  if (cands.length === 1) return { entry: cands[0]!, ambiguous: [] };
  const top = Math.max(...cands.map((e) => layerRank(e.layer)));
  const tied = cands.filter((e) => layerRank(e.layer) === top);
  return { entry: tied[0]!, ambiguous: tied.length > 1 ? tied : [] };
}

/** Candidates of the form if any, else all of them flagged as a form mismatch. */
function byForm(
  cands: readonly LibrarySpec[],
  form: MaterialForm | undefined,
  preferId: string | undefined,
  matchedBy: MaterialMatch,
): Match {
  const ofForm = form === undefined ? cands : cands.filter((e) => e.spec.form === form);
  if (ofForm.length > 0) return { ...pick(ofForm, preferId), matchedBy, formMismatch: false };
  return { ...pick(cands, preferId), matchedBy, formMismatch: true };
}

function specsOfFamilies(lib: MaterialLibrary, familyIds: readonly string[]): LibrarySpec[] {
  return lib.specs.filter((e) => familyIds.includes(e.spec.familyId));
}

/**
 * Finds the spec `ref` means for `form` (KERNEL §14.2): exact id; else normalised spec id/name/alias, preferring
 * the requested form, falling back to a same-family spec of that form (equivalent); else normalised family
 * id/name/alias, preferring the form. Ties go to `preferId`, then the highest layer, then listing order.
 */
function lookup(
  lib: MaterialLibrary,
  ref: string,
  form: MaterialForm | undefined,
  preferId: string | undefined,
): Match | undefined {
  const exact = lib.specIndex.get(ref);
  if (exact) {
    return {
      entry: exact,
      matchedBy: 'id',
      formMismatch: form !== undefined && exact.spec.form !== form,
      ambiguous: [],
    };
  }
  const n = normalizeMaterialName(ref);
  if (n === '') return undefined;

  const specCands = lib.specNames.get(n);
  if (specCands && specCands.length > 0) {
    if (form !== undefined && !specCands.some((e) => e.spec.form === form)) {
      const familyIds = [...new Set(specCands.map((e) => e.spec.familyId))];
      if (familyIds.length === 1) {
        const equivalents = specsOfFamilies(lib, familyIds).filter((e) => e.spec.form === form);
        if (equivalents.length > 0)
          return { ...pick(equivalents, preferId), matchedBy: 'equivalent', formMismatch: false };
      }
    }
    return byForm(specCands, form, preferId, 'alias');
  }

  const familyIds = lib.familyNames.get(n);
  if (familyIds && familyIds.length > 0) {
    const famSpecs = specsOfFamilies(lib, familyIds);
    if (famSpecs.length > 0) return byForm(famSpecs, form, preferId, 'family');
  }
  return undefined;
}

// ── resolution ──────────────────────────────────────────────────────────────────────────────────────

type Target = 'item' | 'equipment' | 'project';
interface CoreDiagnostic extends Omit<Diagnostic, 'sourceId' | 'path'> {
  target: Target;
}
interface CoreResult {
  material?: ResolvedMaterial;
  diagnostics: CoreDiagnostic[];
}

function build(
  lib: MaterialLibrary,
  ref: string,
  match: Match,
  via: Target,
  form: MaterialForm | undefined,
): CoreResult {
  const { spec, layer, provenance } = match.entry;
  const family = lib.familyIndex.get(spec.familyId);
  const useForm = form ?? spec.form;
  const diagnostics: CoreDiagnostic[] = [];
  const say = (severity: Diagnostic['severity'], code: MaterialDiagnosticCode, message: string): void => {
    diagnostics.push({ severity, code, message, target: via });
  };

  if (match.formMismatch) {
    say(
      'warning',
      'material.form-mismatch',
      `"${ref}" resolves to ${spec.name}, a ${spec.form} spec, used here as ${useForm}.`,
    );
  }
  if (match.ambiguous.length > 0) {
    say(
      'warning',
      'material.ambiguous',
      `"${ref}" matches several ${match.formMismatch ? '' : `${useForm} `}specs (${match.ambiguous.map((e) => e.spec.id).join(', ')}); using ${spec.name}. Pick one, add an alias, or set the ${useForm} form-default.`,
    );
  }
  if (match.matchedBy === 'equivalent') {
    say(
      'info',
      'material.equivalent',
      `"${ref}" has no ${useForm} spec; using ${spec.name}, the ${family?.name ?? spec.familyId} ${useForm} equivalent.`,
    );
  }

  const material: ResolvedMaterial = {
    specId: spec.id,
    specName: spec.name,
    familyId: spec.familyId,
    form: useForm,
    specForm: spec.form,
    via,
    matchedBy: match.matchedBy,
    layer,
    provenance: [provenance],
  };
  if (family) material.familyName = family.name;

  if (spec.density !== undefined) {
    material.densityKgM3 = spec.density;
    material.densityFrom = 'spec';
    if (!family) {
      say(
        'warning',
        'material.family-unknown',
        `The grade ${spec.name} belongs to a material that is not in the materials table; its own density is used.`,
      );
    }
  } else if (family?.density !== undefined) {
    material.densityKgM3 = family.density;
    material.densityFrom = 'family';
    material.provenance.push(
      family.provenance ?? { layer: 'builtin', rowId: `family:${family.id}`, ...lib.builtinProvenance },
    );
  } else {
    say(
      'error',
      'material.density-missing',
      family
        ? `${spec.name} has no density and its family ${family.name} has none either; set the spec density.`
        : `${spec.name} has no density and its family "${spec.familyId}" is not in the library; set the spec density.`,
    );
  }
  return { material, diagnostics };
}

interface DefaultResult {
  found?: { match: Match; via: 'equipment' | 'project'; ref: string };
  diagnostics: CoreDiagnostic[];
}

function resolveDefault(lib: MaterialLibrary, form: MaterialForm, defaults: MaterialDefaults): DefaultResult {
  const diagnostics: CoreDiagnostic[] = [];
  const eqRef = defaults.equipment?.[form]?.trim();
  if (eqRef) {
    const match = lookup(lib, eqRef, form, undefined);
    if (match) return { found: { match, via: 'equipment', ref: eqRef }, diagnostics };
    diagnostics.push({
      severity: 'warning',
      code: 'material.default-unknown',
      message: `The usual ${form} material of this equipment is not in the materials table; that of the project is used.`,
      target: 'equipment',
    });
  }
  const pRef = defaults.project[form].trim();
  const match = pRef ? lookup(lib, pRef, form, undefined) : undefined;
  if (match) return { found: { match, via: 'project', ref: pRef }, diagnostics };
  diagnostics.push({
    severity: 'error',
    code: 'material.default-unknown',
    message: `The usual ${form} material of the project is not in the materials table; pick one under Usual materials on the Settings tab.`,
    target: 'project',
  });
  return { diagnostics };
}

/** `Material "SA-516 Gr.70"` for a name; an id is not shown (ADR-0146). */
export const namedMaterial = (ref: string | undefined): string =>
  ref !== undefined && /[A-Z ]/.test(ref) ? `Material "${ref}"` : 'The material picked here';

/** Resolution without request-specific sourceId/path; cacheable by (form, ref). */
function resolveCore(
  lib: MaterialLibrary,
  ref: string | undefined,
  form: MaterialForm | undefined,
  defaults: MaterialDefaults,
): CoreResult {
  if (form === undefined) {
    if (ref === undefined) return { diagnostics: [] };
    const match = lookup(lib, ref, undefined, undefined);
    if (match) return build(lib, ref, match, 'item', undefined);
    return {
      diagnostics: [
        {
          severity: 'warning',
          code: 'material.unknown',
          message: `${namedMaterial(ref)} is not in the materials table.`,
          target: 'item',
        },
      ],
    };
  }

  const def = resolveDefault(lib, form, defaults);
  let lead: CoreDiagnostic[] = [];
  if (ref !== undefined) {
    const match = lookup(lib, ref, form, def.found?.match.entry.spec.id);
    if (match) return build(lib, ref, match, 'item', form);
    lead = [
      {
        severity: 'warning',
        code: 'material.unknown',
        message: def.found
          ? `${namedMaterial(ref)} is not in the materials table; the usual ${form} material, ${def.found.match.entry.spec.name}, is used.`
          : `${namedMaterial(ref)} is not in the materials table, and there is no usual ${form} material either.`,
        target: 'item',
      },
    ];
  }
  if (!def.found) return { diagnostics: [...lead, ...def.diagnostics] };
  const r = build(lib, def.found.ref, def.found.match, def.found.via, form);
  return { ...r, diagnostics: [...lead, ...def.diagnostics, ...r.diagnostics] };
}

function finish(core: CoreResult, req: MaterialRequest, form: MaterialForm | undefined): MaterialResolution {
  const diagnostics = core.diagnostics.map(({ target, ...d }): Diagnostic => {
    const out: Diagnostic = { ...d };
    if (req.sourceId !== undefined) out.sourceId = req.sourceId;
    const path =
      target === 'item'
        ? req.path
        : target === 'equipment'
          ? `formDefaultsOverride.${form}`
          : `formDefaults.${form}`;
    if (path !== undefined) out.path = path;
    return out;
  });
  if (!core.material) return { diagnostics };
  return {
    material: { ...core.material, provenance: core.material.provenance.map((p) => ({ ...p })) },
    diagnostics,
  };
}

const cleanRef = (ref: string | undefined): string | undefined => {
  const t = ref?.trim();
  return t ? t : undefined;
};

/**
 * Resolves one material (KERNEL §14, ARCHITECTURE §3 step 2). Order: the item's `ref` → the equipment
 * form-default → the project form-default. An unknown item ref warns and falls back to the default; an
 * unknown equipment default warns and falls back to the project's; an unknown project default is an error
 * and leaves no material (geometry then reports the missing density). Density in kg/m³: spec, else family.
 */
export function resolveMaterial(
  library: MaterialLibrary,
  request: MaterialRequest,
  defaults: MaterialDefaults,
): MaterialResolution {
  return finish(resolveCore(library, cleanRef(request.ref), request.form, defaults), request, request.form);
}

/**
 * `resolveMaterial` bound to one equipment's library and defaults, memoised by (form, ref) so a 300-line
 * equipment resolves each distinct material once (KERNEL §12). Results are fresh copies per call.
 */
export function createMaterialResolver(
  library: MaterialLibrary,
  defaults: MaterialDefaults,
): (request: MaterialRequest) => MaterialResolution {
  const cache = new Map<string, CoreResult>();
  return (request) => {
    const ref = cleanRef(request.ref);
    const key = `${request.form ?? ''}\u0000${ref ?? ''}`;
    let core = cache.get(key);
    if (core === undefined) {
      core = resolveCore(library, ref, request.form, defaults);
      cache.set(key, core);
    }
    return finish(core, request, request.form);
  };
}

/** Form-defaults in force for an equipment: its override per form over the project's (DATA-MODEL §2). */
export function effectiveFormDefaults(defaults: MaterialDefaults): Record<MaterialForm, string> {
  const out: Record<MaterialForm, string> = { ...defaults.project };
  for (const [form, ref] of Object.entries(defaults.equipment ?? {}) as [
    MaterialForm,
    string | undefined,
  ][]) {
    if (ref !== undefined) out[form] = ref;
  }
  return out;
}

// ── primitives ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Product form a primitive is made as when neither it nor its builder says (KERNEL §14.4): plates, shells,
 * cones, heads, spiral blades → plate; `pipe` and coils (`torus`) → pipe; `tube` → tube; `section` and `bar` →
 * section; solid `revolve`/`extrude` (no `t`) and a solid `volume` (no `kgPerM3`, ADR-0022) → forging, thin-walled ones →
 * plate; rate kinds (`fixed`, `area`, `volume` with `kgPerM3`) need no density → `undefined`.
 */
export function defaultFormForKind(
  kind: PrimitiveKind,
  params: Readonly<Record<string, ParamValue>>,
): MaterialForm | undefined {
  switch (kind) {
    case 'plate-rect':
    case 'plate-circle':
    case 'plate-polygon':
    case 'annulus':
    case 'cylinder':
    case 'cone':
    case 'sphere-zone':
    case 'head':
    case 'helicoid':
    case 'bar': // bars and built-up tees and boxes: stainless on a stainless vessel, like the plate
      return 'plate';
    case 'revolve':
    case 'extrude':
      return params['t'] === undefined ? 'forging' : 'plate';
    case 'pipe':
    case 'torus':
      return 'pipe';
    case 'tube':
      return 'tube';
    case 'section':
      return 'section';
    case 'volume':
      return params['kgPerM3'] === undefined ? 'forging' : undefined;
    case 'fixed':
    case 'area':
      return undefined;
  }
}

/** The material request for a primitive: its `materialSpecId` and `form` (else `defaultFormForKind`). */
export function primitiveMaterialRequest(primitive: Primitive): MaterialRequest {
  const req: MaterialRequest = { sourceId: primitive.id, path: 'materialSpecId' };
  if (primitive.materialSpecId !== undefined) req.ref = primitive.materialSpecId;
  const form = primitive.form ?? defaultFormForKind(primitive.kind, primitive.params);
  if (form !== undefined) req.form = form;
  return req;
}

/** The part of `GeometryContext` a material supplies: density (kg/m³) and the basis label (KERNEL §1.1, §11). */
export function materialGeometryContext(
  material: ResolvedMaterial | undefined,
): Pick<GeometryContext, 'densityKgM3' | 'specLabel'> {
  return { densityKgM3: material?.densityKgM3, specLabel: material?.specName };
}
