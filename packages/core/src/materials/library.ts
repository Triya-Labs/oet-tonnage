// Material library (docs/KERNEL.md §14, PRD §14): families from the `materials` dataset, specs layered
// builtin ← library ← project, and the indices name/alias lookup needs. Pure; never throws.
import { z } from 'zod/v4';
import type { Diagnostic, Provenance } from '../model/lines';
import type { MaterialForm } from '../model/scalars';
import { LabelSchema, PositiveSchema, RefSchema } from '../model/scalars';
import { ProvenanceSchema } from '../model/lines';
import type { MaterialSpec } from '../model/settings';

/** Spec layers, lowest precedence first (ARCHITECTURE §6 without packs: packs carry parts and tables, not specs). */
export const MATERIAL_LAYERS = ['builtin', 'library', 'project'] as const;
export type MaterialLayer = (typeof MATERIAL_LAYERS)[number];

/**
 * A material family (PRD §14): the MTO and rate-card grouping, and the default density of its specs.
 * Families come from the `materials` dataset (already override-layered by `datasets/`); they are not part of
 * the persisted project schema. `density` in kg/m³; omitted when the family has no single value (nickel
 * alloys), in which case each spec must carry its own.
 */
export const MaterialFamilySchema = z.object({
  id: RefSchema,
  name: LabelSchema,
  /** kg/m³ */
  density: PositiveSchema.optional(),
  /** Datasheet names that mean "this family" ("CS", "SS316L"). */
  aliases: z.array(LabelSchema).optional(),
  /** Where the row came from; defaults to the built-in dataset. */
  provenance: ProvenanceSchema.optional(),
});
export type MaterialFamily = z.infer<typeof MaterialFamilySchema>;

/** What `createMaterialLibrary` is built from. Arrays are in catalogue (display) order. */
export interface MaterialCatalog {
  families: readonly MaterialFamily[];
  /** Specs from the `materials` dataset. */
  builtin?: readonly MaterialSpec[] | undefined;
  /** The user's own specs (browser library). */
  library?: readonly MaterialSpec[] | undefined;
  /** Project-scoped specs (`ProjectDoc.scoped.specs`), e.g. from an imported package. */
  project?: readonly MaterialSpec[] | undefined;
  /** Version of the `materials` dataset the built-ins come from, for provenance. */
  datasetVersion?: string | undefined;
  /** Source note of that dataset, for provenance. */
  source?: string | undefined;
}

/** One effective spec after layering. */
export interface LibrarySpec {
  spec: MaterialSpec;
  /** Layer the effective spec comes from. */
  layer: MaterialLayer;
  /** Lower layers this spec replaced (same id), lowest first; empty when none. */
  replaces: MaterialLayer[];
  provenance: Provenance;
  /** Position in listing order (first appearance of the id across layers). */
  order: number;
}

/** Families and effective specs with lookup indices. Build once per project; treat as immutable. */
export interface MaterialLibrary {
  readonly families: readonly MaterialFamily[];
  /** Effective specs in listing order. */
  readonly specs: readonly LibrarySpec[];
  /** Catalogue problems (duplicates, specs naming an unknown family). */
  readonly diagnostics: readonly Diagnostic[];
  /** @internal */ readonly specIndex: ReadonlyMap<string, LibrarySpec>;
  /** @internal */ readonly familyIndex: ReadonlyMap<string, MaterialFamily>;
  /** @internal normalised name → specs (id, name, aliases), listing order */
  readonly specNames: ReadonlyMap<string, readonly LibrarySpec[]>;
  /** @internal normalised name → family ids (id, name, aliases), catalogue order */
  readonly familyNames: ReadonlyMap<string, readonly string[]>;
  /** Dataset version and source applied to built-in family provenance. */
  readonly builtinProvenance: Pick<Provenance, 'datasetVersion' | 'source'>;
}

const SEPARATORS = /[\s\-_.‐-―−]+/gu;

/**
 * Normalises a material name for matching (KERNEL §14): Unicode NFKC, upper case, and whitespace, hyphens,
 * dashes, underscores and dots removed. `SA-516 Gr.70`, `sa516 gr 70` → `SA516GR70`. Slashes and other
 * characters are kept (`304/304L` stays dual).
 */
export function normalizeMaterialName(name: string): string {
  return name.normalize('NFKC').toUpperCase().replace(SEPARATORS, '');
}

function pushName<T>(map: Map<string, T[]>, name: string, value: T): void {
  const key = normalizeMaterialName(name);
  if (key === '') return;
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

/**
 * Builds the material library (KERNEL §14): families by id (first wins), specs layered builtin ← library ←
 * project by id (a higher layer replaces a lower one and keeps its listing position; a duplicate inside one
 * layer keeps the first), and name indices over spec id/name/aliases and family id/name/aliases. Problems are
 * warnings in `diagnostics`; nothing throws and inputs are not mutated.
 */
export function createMaterialLibrary(catalog: MaterialCatalog): MaterialLibrary {
  const diagnostics: Diagnostic[] = [];
  const builtinProvenance: Pick<Provenance, 'datasetVersion' | 'source'> = {};
  if (catalog.datasetVersion !== undefined) builtinProvenance.datasetVersion = catalog.datasetVersion;
  if (catalog.source !== undefined) builtinProvenance.source = catalog.source;

  const familyIndex = new Map<string, MaterialFamily>();
  const families: MaterialFamily[] = [];
  for (const f of catalog.families) {
    if (familyIndex.has(f.id)) {
      diagnostics.push({
        severity: 'warning',
        code: 'material.duplicate-family',
        message: `Material family "${f.id}" appears more than once; the first row is used.`,
        sourceId: f.id,
      });
      continue;
    }
    familyIndex.set(f.id, f);
    families.push(f);
  }

  const specIndex = new Map<string, LibrarySpec>();
  let order = 0;
  for (const layer of MATERIAL_LAYERS) {
    const seen = new Set<string>();
    for (const spec of catalog[layer] ?? []) {
      if (seen.has(spec.id)) {
        diagnostics.push({
          severity: 'warning',
          code: 'material.duplicate-spec',
          message: `Material spec "${spec.id}" appears more than once in the ${layer} layer; the first is used.`,
          sourceId: spec.id,
        });
        continue;
      }
      seen.add(spec.id);
      const provenance: Provenance =
        layer === 'builtin' ? { layer, rowId: spec.id, ...builtinProvenance } : { layer, rowId: spec.id };
      const below = specIndex.get(spec.id);
      specIndex.set(spec.id, {
        spec,
        layer,
        replaces: below ? [...below.replaces, below.layer] : [],
        provenance,
        order: below ? below.order : order++,
      });
    }
  }
  const specs = [...specIndex.values()].sort((a, b) => a.order - b.order);

  const specNames = new Map<string, LibrarySpec[]>();
  for (const e of specs) {
    if (!familyIndex.has(e.spec.familyId)) {
      diagnostics.push({
        severity: 'warning',
        code: 'material.family-unknown',
        message: `Material spec "${e.spec.name}" names family "${e.spec.familyId}", which is not in the library.`,
        sourceId: e.spec.id,
      });
    }
    for (const n of [e.spec.id, e.spec.name, ...e.spec.aliases]) pushName(specNames, n, e);
  }
  const familyNames = new Map<string, string[]>();
  for (const f of families)
    for (const n of [f.id, f.name, ...(f.aliases ?? [])]) pushName(familyNames, n, f.id);

  return { families, specs, diagnostics, specIndex, familyIndex, specNames, familyNames, builtinProvenance };
}

/** The effective spec with exactly this id, or `undefined` (KERNEL §14). Names and aliases: `resolveMaterial`. */
export function specById(library: MaterialLibrary, id: string): LibrarySpec | undefined {
  return library.specIndex.get(id);
}

/** The family with exactly this id, or `undefined` (KERNEL §14). */
export function familyById(library: MaterialLibrary, id: string): MaterialFamily | undefined {
  return library.familyIndex.get(id);
}

/** Families in catalogue order: the first click of the family → spec × form picker (PRD §14). */
export function listFamilies(library: MaterialLibrary): readonly MaterialFamily[] {
  return library.families;
}

/** Effective specs in listing order, optionally filtered by family and/or form (PRD §14 picker). */
export function listSpecs(
  library: MaterialLibrary,
  filter: { familyId?: string | undefined; form?: MaterialForm | undefined } = {},
): LibrarySpec[] {
  return library.specs.filter(
    (e) =>
      (filter.familyId === undefined || e.spec.familyId === filter.familyId) &&
      (filter.form === undefined || e.spec.form === filter.form),
  );
}
