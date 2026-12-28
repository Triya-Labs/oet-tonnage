// The evaluation pipeline for one equipment (docs/KERNEL.md §16, ARCHITECTURE §3): settings → materials →
// builders → part expansion → primitives → buckets, liquids, test water → allowance → diagnostics. Pure and
// deterministic: the same project, equipment and environment give deep-equal results. Never throws.
import { allowancePct, weightTriples } from '../allowance/index';
import {
  lineDisplacementM3,
  operatingLiquidLines,
  resolveTestWaterDensity,
  testWaterLines,
  type Compartment,
  type CompartmentQuery,
  type Displacer,
  type LiquidContext,
  type LiquidSide,
} from '../buckets/liquids';
import { resolveBuckets } from '../buckets/rules';
import { buildDatasetIndex, type DatasetIndex } from '../datasets/file';
import { createDatasetResolver, type OverrideLayer } from '../datasets/resolve';
import { fmtSig } from '../geometry/format';
import { sumLineMass } from '../geometry/primitives';
import { preliminaryThickness } from '../helper/preliminary';
import { compareStated } from '../helper/stated';
import { materialCatalogFromDataset, withMaterialOverrides } from '../materials/dataset';
import { createMaterialLibrary, type MaterialCatalog, type MaterialLibrary } from '../materials/library';
import { createMaterialResolver } from '../materials/resolve';
import type { Equipment } from '../model/equipment';
import type {
  Diagnostic,
  EquipmentResult,
  EvaluatedLine,
  LineItem,
  LinePosition,
  PartUseResult,
  PrimitiveResult,
  Provenance,
  SupportCheck,
} from '../model/lines';
import type { Binding, Pack, Part, SizeTable } from '../model/parts';
import type { ProjectDoc } from '../model/project';
import type { Bucket, MaterialForm } from '../model/scalars';
import type { DatasetOverride, ProjectSettings } from '../model/settings';
import { bindingsRead, type CompiledPart } from '../parts/compile';
import {
  partLineItem,
  resolvePartInputs,
  type BindingValues,
  type ExpandedPart,
  type ResolvedPartInput,
  type SelectedValues,
} from '../parts/expand';
import { createPartLibrary, findPart, type LibraryPart, type PartLibrary } from '../parts/library';
import { withTypedFormulas } from '../parts/typedFormulas';
import { chooseAttachment } from './attachmentChoice';
import { elementBindings, equipmentBindings, nozzleBindings } from './bindings';
import { withInstanceMaterial } from './instanceMaterial';
import { evaluatePrimitive, localPrimitiveId, type PrimitiveDeps } from './primitive';
import {
  BUILDER_SECTIONS,
  builderMissing,
  unbuiltRows,
  type BuiltItem,
  type Builders,
  type ItemPlacement,
  type PartRef,
} from './builders';
import { centreOfGravity } from './cg';
import { DEFAULT_BUILDERS } from './defaults';
import { placedInstance } from './placement';
import { createPositioner } from './position';
import { bodyLayout } from './layout';
import { resolveSettings } from './settings';
import { chooseSupport, isLoadSizedPart } from './supportChoice';

/** Everything outside the project document that an evaluation reads. Every field is optional. */
export interface EvaluationEnvironment {
  /** Loaded datasets (`createDatasetRegistry(...).load()` or `buildDatasetIndex`). */
  datasets?: DatasetIndex | undefined;
  /** Dataset overrides from installed packs and the user library (the project's come from `scoped`). */
  datasetOverrides?:
    | { pack?: readonly DatasetOverride[] | undefined; library?: readonly DatasetOverride[] | undefined }
    | undefined;
  /**
   * Material families and built-in/library specs (the project's specs come from `scoped.specs`). Omitted →
   * families and built-in specs from the `materials` dataset in `datasets` (`materialCatalogFromDataset`).
   */
  materials?: Omit<MaterialCatalog, 'project'> | undefined;
  /** Built-in and user-library parts (the project's come from `scoped.parts`). */
  parts?: { builtin?: readonly Part[] | undefined; library?: readonly Part[] | undefined } | undefined;
  /** The user's own support sizes for all projects (the project's come from `scoped.sizeTables`), KERNEL §15.8. */
  sizeTables?: readonly SizeTable[] | undefined;
  /** Installed packs; those the project references in `scoped.packs` are used. */
  packs?: readonly Pack[] | undefined;
  /** Builders replacing or adding to `DEFAULT_BUILDERS`, by section. */
  builders?: Builders | undefined;
}

/** Libraries built once per project (KERNEL §16.4); pass to `evaluateEquipment` for each equipment. */
export interface EvaluationContext {
  readonly project: ProjectDoc;
  readonly materials: MaterialLibrary;
  readonly parts: PartLibrary;
  readonly datasetIndex: DatasetIndex;
  readonly datasetLayers: readonly OverrideLayer[];
  readonly builders: Readonly<Builders>;
  /** Project-level problems: library and pack catalogue, dataset override layers. Reported once. */
  readonly diagnostics: readonly Diagnostic[];
}

/** What a snapshot freezes besides the inputs (DATA-MODEL §7), for `snapshots/`. */
export interface EquipmentResolved {
  /** The project settings (the equipment's own overrides are in the snapshot inputs). */
  settings: ProjectSettings;
  /** Every part version expanded, in first-use order. */
  parts: Part[];
  /** Dataset rows served, keyed `<dataset>|<key>` (`DatasetResolver.used()`). */
  datasetRows: Record<string, unknown>;
  /** Dataset name → version of the rows served. */
  datasetVersions: Record<string, string>;
}

export interface EquipmentEvaluation {
  result: EquipmentResult;
  resolved: EquipmentResolved;
}

/** A resolved input whose value the engineer typed in a table of the data book (KERNEL §15.8). */
const isOwn = (i: ResolvedPartInput): boolean => i.source === 'table' && !!(i.table?.own ?? i.table?.pack);

const KG_BINDINGS: readonly Binding[] = ['equipment.emptyKg', 'equipment.operatingKg'];

/**
 * Build the per-project libraries (KERNEL §16.4): material library (`env.materials`, else the `materials`
 * dataset, + `scoped.specs`), part
 * library (built-ins, the packs `scoped.packs` references, the user library, `scoped.parts`) and the dataset
 * override layers (pack, library, `scoped.datasetOverrides`). A referenced pack that is not installed is an
 * `evaluate.pack-missing` warning; one installed at another version is used with `evaluate.pack-version-mismatch`.
 */
export function createEvaluationContext(
  project: ProjectDoc,
  env: EvaluationEnvironment = {},
): EvaluationContext {
  const diagnostics: Diagnostic[] = [];
  // env.materials wins; without it, families and built-in specs come from the `materials` dataset (ADR-0026).
  let catalog = env.materials;
  if (catalog === undefined && env.datasets) {
    const fromDataset = materialCatalogFromDataset(env.datasets);
    diagnostics.push(...fromDataset.diagnostics);
    catalog = fromDataset.catalog;
  }
  const datasetIndex = env.datasets ?? buildDatasetIndex([]).index;
  const datasetLayers: OverrideLayer[] = [];
  if (env.datasetOverrides?.pack?.length)
    datasetLayers.push({ layer: 'pack', overrides: env.datasetOverrides.pack });
  if (env.datasetOverrides?.library?.length)
    datasetLayers.push({ layer: 'library', overrides: env.datasetOverrides.library });
  if (project.scoped.datasetOverrides.length)
    datasetLayers.push({ layer: 'project', overrides: project.scoped.datasetOverrides });
  // Densities and names changed in the data book (`materials` overrides) apply to families and built-in specs (§14.1).
  const known = withMaterialOverrides(
    {
      families: catalog?.families ?? [],
      builtin: catalog?.builtin,
      library: catalog?.library,
      project: project.scoped.specs,
      datasetVersion: catalog?.datasetVersion,
      source: catalog?.source,
    },
    datasetLayers,
  );
  const materials = createMaterialLibrary(known);
  diagnostics.push(...materials.diagnostics);

  const packs: Pack[] = [];
  for (const ref of project.scoped.packs) {
    const pack = (env.packs ?? []).find((p) => p.id === ref.packId);
    if (!pack) {
      diagnostics.push({
        severity: 'warning',
        code: 'evaluate.pack-missing',
        message: `Pack ${ref.name} (${ref.packId} v${ref.version}) is referenced by the project but not installed; its parts and tables are not used.`,
        sourceId: ref.packId,
        path: 'scoped.packs',
      });
      continue;
    }
    if (pack.version !== ref.version) {
      diagnostics.push({
        severity: 'warning',
        code: 'evaluate.pack-version-mismatch',
        message: `Pack ${ref.packId} v${ref.version} is referenced; v${pack.version} is installed and used.`,
        sourceId: ref.packId,
        path: 'scoped.packs',
      });
    }
    packs.push(pack);
  }
  const parts = createPartLibrary({
    builtin: env.parts?.builtin,
    packs,
    library: env.parts?.library,
    project: project.scoped.parts,
    sizes: [
      { layer: 'library', tables: env.sizeTables ?? [] },
      { layer: 'project', tables: project.scoped.sizeTables ?? [] },
    ],
  });
  diagnostics.push(...parts.diagnostics);

  diagnostics.push(...createDatasetResolver(datasetIndex, datasetLayers).diagnostics);

  return {
    project,
    materials,
    parts,
    datasetIndex,
    datasetLayers,
    builders: { ...DEFAULT_BUILDERS, ...(env.builders ?? {}) },
    diagnostics,
  };
}

/** One evaluated line with what the pipeline needs beside it. */
interface LineOutcome {
  line: EvaluatedLine;
  primitives: PrimitiveResult[];
  diagnostics: Diagnostic[];
  /** Σ material volume of density primitives, m³ (for displacement). */
  solidM3?: number;
  /** Density of the first primitive with a resolved material, kg/m³ (displacement of rate primitives). */
  densityKgM3?: number;
}

/** A position in the line list: a built line, a part to expand later (second pass), or nothing (failed part). */
interface Slot {
  placement: ItemPlacement;
  diagnostics: Diagnostic[];
  outcome?: LineOutcome;
  use?: PartUseResult;
  deferred?: { ref: PartRef; compiled: CompiledPart; entry: LibraryPart; bindings: BindingValues };
}

const provKey = (p: Provenance): string =>
  `${p.source ?? ''}\u0000${p.datasetVersion ?? ''}\u0000${p.rowId ?? ''}\u0000${p.layer ?? ''}`;

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Evaluate one equipment of `ctx.project` (KERNEL §16, ARCHITECTURE §3). `equipment` may be an edited copy not
 * yet in the project (the UI re-evaluates the open equipment on each edit). Weights are for one unit, kg.
 * Problems in user data are Diagnostics on the result; the evaluation always completes.
 */
export function evaluateEquipment(ctx: EvaluationContext, equipment: Equipment): EquipmentEvaluation {
  const project = ctx.project;
  const eqId = equipment.id;
  // 1. settings
  const settings = resolveSettings(project.settings, equipment.settingsOverride);
  // 2. materials, datasets
  const datasets = createDatasetResolver(ctx.datasetIndex, ctx.datasetLayers);
  const resolveMaterial = createMaterialResolver(ctx.materials, {
    project: project.settings.formDefaults,
    equipment: equipment.formDefaultsOverride,
  });
  const primitiveDeps: PrimitiveDeps = { resolveMaterial, resolvers: datasets.geometryResolvers() };
  // Flanges, pipe or fittings left on the project's material beside a plate of another family (KERNEL §14.6).
  const plateFamily = equipment.formDefaultsOverride?.plate
    ? resolveMaterial({ form: 'plate' }).material
    : undefined;
  const leftBehind = new Map<MaterialForm, string>();
  const rules = { project: project.settings.ruleMatrix, equipment: equipment.settingsOverride?.ruleMatrix };

  const body = equipment.body;
  const head: Diagnostic[] = [];
  // 3. builders
  const items: BuiltItem[] = [];
  let compartments: ((q: CompartmentQuery) => Compartment | undefined) | undefined;
  let testSides: readonly LiquidSide[] | undefined;
  let bundleLineIds: readonly string[] | undefined;
  for (const section of BUILDER_SECTIONS) {
    const builder = ctx.builders[section];
    if (!builder) {
      const rows = unbuiltRows(equipment, section);
      if (rows)
        head.push(builderMissing(eqId, section, `${rows}: not evaluated, no ${section} builder yet.`));
      continue;
    }
    try {
      const out = builder({ equipment, settings, datasets });
      head.push(...out.diagnostics);
      items.push(...out.items);
      if (section === 'body') {
        compartments = out.compartments;
        testSides = out.testSides;
        bundleLineIds = out.bundleLineIds;
      }
    } catch (e) {
      head.push({
        severity: 'error',
        code: 'evaluate.builder-failed',
        message: `The ${section} builder failed (${errorText(e)}); its rows are not evaluated.`,
        sourceId: eqId,
        path: section,
      });
    }
  }
  head.push(...maturityDiagnostics(equipment));
  head.push(...sizeDiagnostics(equipment));
  // Why a thickness is still open, and what a filled one leaves out (§20.4). The thicknesses used are the stored ones.
  head.push(...preliminaryThickness(ctx, equipment).diagnostics);

  // 5–7. one line: materials → primitives → line mass → buckets → allowance
  function evaluateLine(
    line: LineItem,
    extraProvenance: readonly Provenance[] = [],
    primitiveProvenance?: Readonly<Record<string, readonly Provenance[]>>,
  ): LineOutcome {
    const diagnostics: Diagnostic[] = [];
    const primitives: PrimitiveResult[] = [];
    const kgs: number[] = [];
    const bases: string[] = [];
    const provenance: Provenance[] = [];
    const seen = new Set<string>();
    const addProv = (p: Provenance): void => {
      const k = provKey(p);
      if (seen.has(k)) return;
      seen.add(k);
      provenance.push({ ...p });
    };
    extraProvenance.forEach(addProv);
    let area: number | undefined;
    let solid: number | undefined;
    let liquid: number | undefined;
    let ordered = false;
    let orderedSum = 0;
    let densityKgM3: number | undefined;
    for (const p of line.primitives) {
      const o = evaluatePrimitive(p, line.id, primitiveDeps, primitiveProvenance?.[p.id] ?? []);
      const g = o.geometry;
      diagnostics.push(...o.diagnostics);
      const m = o.material;
      if (
        plateFamily &&
        m?.via === 'project' &&
        m.familyId !== plateFamily.familyId &&
        (line.source === 'nozzles' || line.source === 'piping') &&
        (m.form === 'forging' || m.form === 'pipe' || m.form === 'fitting')
      )
        leftBehind.set(m.form, m.specName);
      if (densityKgM3 === undefined && o.material?.densityKgM3 !== undefined)
        densityKgM3 = o.material.densityKgM3;
      o.provenance.forEach(addProv);
      bases.push(o.result.basis);
      kgs.push(g.finishedKg);
      if (g.areaM2 !== undefined) area = (area ?? 0) + g.areaM2;
      if (g.solidVolumeM3 !== undefined) solid = (solid ?? 0) + g.solidVolumeM3;
      // A rate `volume` (liquid, packing) adds its net volume; a solid one is material volume (ADR-0022).
      const v = p.params['volumeM3'];
      if (
        p.kind === 'volume' &&
        typeof v === 'number' &&
        g.diagnostics.length === 0 &&
        g.solidVolumeM3 === undefined
      )
        liquid = (liquid ?? 0) + v * p.qty;
      if (g.orderedKg !== undefined) ordered = true;
      orderedSum += g.orderedKg ?? g.finishedKg;
      primitives.push(o.result);
    }
    const sum = sumLineMass(line.id, kgs);
    diagnostics.push(...sum.diagnostics);
    const finishedKg = sum.finishedKg;
    let basis: string;
    if (bases.length === 0) basis = 'no primitives → 0 kg';
    else if (bases.length === 1) basis = bases[0]!;
    else
      basis = `${line.primitives.map((p, i) => `${localPrimitiveId(line.id, p.id)}: ${bases[i]}`).join('; ')} ⇒ ${fmtSig(finishedKg)} kg`;
    const ev: EvaluatedLine = {
      ...line,
      finishedKg,
      basis,
      provenance,
      buckets: resolveBuckets(line, rules),
      allowancePct: allowancePct(
        line.category,
        equipment.maturity,
        project.settings.allowanceMatrix,
        equipment.allowanceOverride,
      ),
    };
    if (ordered) ev.orderedKg = Math.max(0, orderedSum);
    if (area !== undefined) ev.areaM2 = Math.max(0, area);
    if (solid !== undefined || liquid !== undefined) ev.volumeM3 = Math.max(0, (solid ?? 0) + (liquid ?? 0));
    const out: LineOutcome = { line: ev, primitives, diagnostics };
    if (solid !== undefined) out.solidM3 = solid;
    if (densityKgM3 !== undefined) out.densityKgM3 = densityKgM3;
    return out;
  }

  function partUse(
    lineId: string,
    entry: LibraryPart,
    expansion: ExpandedPart,
    check: SupportCheck | undefined,
  ): PartUseResult {
    return {
      lineId,
      partId: expansion.partId,
      partVersion: expansion.partVersion,
      layer: entry.layer,
      inputs: expansion.inputs.map(({ name, label, value, unit, source, auto, table }) => ({
        name,
        ...(label === undefined ? {} : { label }),
        value,
        unit,
        source,
        ...(auto === undefined ? {} : { auto }),
        ...(source === 'table' && table?.own ? { own: table.own } : {}),
      })),
      ...(expansion.sections.length > 0 ? { sections: expansion.sections.map((s) => ({ ...s })) } : {}),
      ...(check ? { check } : {}),
      basis: [...expansion.basis],
    };
  }

  function expandInto(
    slot: Slot,
    ref: PartRef,
    compiled: CompiledPart,
    entry: LibraryPart,
    bindings: BindingValues,
    selected?: SelectedValues,
    check?: SupportCheck,
  ): void {
    const { line, expansion } = partLineItem(compiled, ref.instance, {
      id: ref.id,
      source: ref.source,
      sourceId: ref.sourceId,
      label: ref.label,
      flags: ref.flags,
      bucketOverride: ref.bucketOverride,
      bindings,
      selected,
    });
    // The instance's own material (KERNEL §14.6): each primitive without one gets the spec matching its form.
    const own = ref.instance.materialSpecId;
    if (!withInstanceMaterial(ctx.materials, line.primitives, own))
      slot.diagnostics.push({
        severity: 'warning',
        code: 'material.unknown',
        message: `Material "${own}" is not in the material library; the equipment's materials are used.`,
        sourceId: ref.sourceId,
        path: `${ref.path}.materialSpecId`,
      });
    slot.diagnostics.push(...expansion.diagnostics);
    slot.outcome = evaluateLine(line, expansion.provenance);
    slot.use = partUse(line.id, entry, expansion, check);
    if (selected && !check) slot.use.sizedBy = selected.why;
  }

  /** Sizes of a built-in attachment or internal from the size tables of the data book (KERNEL §5.1). */
  function sizeFromTable(
    slot: Slot,
    ref: PartRef,
    compiled: CompiledPart,
    entry: LibraryPart,
    bindings: BindingValues,
  ): SelectedValues | undefined {
    if (entry.layer !== 'builtin') return undefined;
    const inst = ref.instance;
    const resolved = resolvePartInputs(compiled, inst.inputValues, bindings);
    const choice = chooseAttachment({
      partId: inst.partId,
      base: resolved.scope,
      typed: new Set([...Object.keys(inst.inputValues ?? {}), ...Object.keys(inst.inputFormulas ?? {})]),
      horizontal: 'orientation' in body && body.orientation === 'horizontal',
      datasets,
    });
    if (choice?.beyond)
      slot.diagnostics.push({
        severity: 'warning',
        code: 'attachment.beyond-table',
        message: `${compiled.part.name}: ${choice.beyond}. Its largest size is used; type the sizes of your own design.`,
        sourceId: ref.sourceId,
        path: ref.path,
      });
    return choice?.selected;
  }

  /** The load on one support of `ref` from the first pass, and the sizes it asks for (KERNEL §4.2). */
  function sizeForLoad(
    ref: PartRef,
    compiled: CompiledPart,
    entry: LibraryPart,
    bindings: BindingValues,
    first: EquipmentResult['weights'],
    heightMm: number,
  ): { selected?: SelectedValues; check: SupportCheck } | undefined {
    const inst = ref.instance;
    if (ref.source !== 'supports' || entry.layer !== 'builtin' || !isLoadSizedPart(inst.partId))
      return undefined;
    // A vertical vessel is lying down in the shop test: that water is not on its own supports.
    const cases: readonly SupportCheck['loadCase'][] =
      body.kind !== 'custom' && body.kind !== 'tank' && body.orientation === 'horizontal'
        ? ['empty', 'operating', 'shopHydro', 'siteHydro']
        : ['empty', 'operating', 'siteHydro'];
    const loadCase = cases.reduce((a, b) => (first[b].total > first[a].total ? b : a));
    const resolved = resolvePartInputs(compiled, inst.inputValues, bindings, undefined, {
      sections: inst.sections,
    });
    const sets = equipment.supports
      .filter((s) => s.part.partId === inst.partId)
      .reduce((sum, s) => sum + s.part.qty, 0);
    const section = resolved.sections[0];
    const choice = chooseSupport({
      part: inst.partId,
      base: resolved.scope,
      auto: Object.fromEntries(resolved.inputs.map((i) => [i.name, i.auto ?? i.value])),
      typed: new Set(resolved.inputs.filter((i) => i.source === 'entered' || isOwn(i)).map((i) => i.name)),
      section: section && { value: section.value, typed: section.source === 'entered' || !!section.own },
      totalKg: first[loadCase].total,
      loadCase,
      emptyKg: first.empty.total,
      sets: Math.max(1, sets),
      heightMm,
      datasets,
    });
    if (!choice) return undefined;
    // Sizes from the engineer's own table are kept (KERNEL §15.8); a company table leaves nothing for the load to change.
    const isDriven = (name: string) =>
      compiled.tables.some((t) =>
        t.own?.whole ? t.table.rows.some((r) => name in r.values) : t.pack && t.drives.includes(name),
      );
    const whole = compiled.tables.some((t) => t.pack || t.own?.whole);
    const values = Object.fromEntries(Object.entries(choice.values).filter(([k]) => !isDriven(k)));
    if (whole && Object.keys(values).length === 0) {
      const { count, loadKn, totalKg } = choice.check;
      return { check: { rule: 'company', count, loadKn, totalKg, loadCase } };
    }
    const load = fmtSig(choice.check.loadKn);
    const why =
      inst.partId === 'builtin.skirt-base'
        ? `for ${load} kN on the base ring, weight and wind`
        : `for ${load} kN on each support`;
    return { selected: { values, why }, check: choice.check };
  }

  // 4. expand parts (those bound to the equipment weight wait for the second pass)
  const shell = equipmentBindings(equipment);
  const standing = standingHeight(equipment, settings);
  const usedParts: Part[] = [];
  const usedKeys = new Set<string>();
  const slots: Slot[] = items.map((item) => {
    const placement: ItemPlacement = {};
    if (item.elementId !== undefined) placement.elementId = item.elementId;
    if (item.side !== undefined) placement.side = item.side;
    if (item.levelRangeMm !== undefined) placement.levelRangeMm = item.levelRangeMm;
    if (item.displacementM3 !== undefined) placement.displacementM3 = item.displacementM3;
    if (item.position !== undefined) placement.position = item.position;
    const slot: Slot = { placement, diagnostics: [] };
    if ('line' in item) {
      slot.outcome = evaluateLine(item.line, [], item.provenance);
      return slot;
    }
    const inst = placedInstance(item.part.instance);
    const ref: PartRef = { ...item.part, instance: inst };
    const found = findPart(ctx.parts, inst.partId, inst.partVersion, { sourceId: ref.sourceId });
    for (const d of found.diagnostics)
      if (!(ref.anyVersion && d.code === 'part.version-substituted'))
        slot.diagnostics.push({
          ...d,
          path: `${ref.path}.${d.code === 'part.version-substituted' ? 'partVersion' : 'partId'}`,
        });
    if (!found.ok) return slot;
    const key = `${found.entry.part.id}@${found.entry.part.version}`;
    if (!usedKeys.has(key)) {
      usedKeys.add(key);
      usedParts.push(found.entry.part);
    }
    let element: BindingValues = {};
    if (inst.elementId !== undefined) {
      const eb = elementBindings(equipment.body, inst.elementId);
      if (eb) element = eb;
      else
        slot.diagnostics.push({
          severity: 'warning',
          code: 'evaluate.element-unknown',
          message: `Element ${inst.elementId} is not in the body; element-bound inputs use their defaults.`,
          sourceId: ref.sourceId,
          path: `${ref.path}.elementId`,
        });
    }
    let nozzle: BindingValues = {};
    if (inst.nozzleId !== undefined) {
      const nb = nozzleBindings(equipment, inst.nozzleId);
      if (nb) nozzle = nb;
      else
        slot.diagnostics.push({
          severity: 'warning',
          code: 'evaluate.nozzle-unknown',
          message: `The nozzle this item belongs to is no longer in the nozzle table; choose another one.`,
          sourceId: ref.sourceId,
          path: `${ref.path}.nozzleId`,
        });
    }
    const compiled = withTypedFormulas(found.compiled, inst.inputFormulas, inst.inputFormulaUnit);
    const bindings: BindingValues = { ...shell, ...element, ...nozzle, ...(ref.bindings ?? {}) };
    // Built-in supports are sized for the load on them (KERNEL §4.2), known after the first pass.
    const sized =
      ref.source === 'supports' && found.entry.layer === 'builtin' && isLoadSizedPart(inst.partId);
    if (sized && inst.partId === 'builtin.skirt-base' && standing?.skirtOdMm !== undefined)
      bindings['shell.OD'] = standing.skirtOdMm;
    const read = bindingsRead(compiled, inst.inputValues);
    const waits = KG_BINDINGS.some((b) => read.has(b));
    if (waits || (sized && standing)) slot.deferred = { ref, compiled, entry: found.entry, bindings };
    else
      expandInto(
        slot,
        ref,
        compiled,
        found.entry,
        bindings,
        sizeFromTable(slot, ref, compiled, found.entry, bindings),
      );
    return slot;
  });

  // 6. liquids and test water (displacement from the item lines evaluated so far)
  const tail: LineOutcome[] = [];
  const tailDiagnostics: Diagnostic[] = [];
  const liquidPositions: Record<string, LinePosition> = {};
  if (equipment.liquids.length > 0 && (body.kind === 'custom' || !compartments)) {
    tailDiagnostics.push(volumeMissing(eqId, 'liquids', 'Operating liquids are not computed'));
  }
  if (body.kind !== 'custom') {
    const liquidCtx: LiquidContext = {
      equipmentId: eqId,
      resolveCompartment: compartments ?? (() => undefined),
      displacers: displacers(slots),
      testWaterDensityKgM3: resolveTestWaterDensity(
        equipment.hydrotest,
        project.settings,
        equipment.settingsOverride,
      ),
      testSides,
      defaultSide: testSides?.[0],
      // A silo stores a bulk material: same volumes, "Stored material" lines (ADR-0084).
      storedMaterial: equipment.type === 'silo',
    };
    const parts = [];
    if (compartments) parts.push(operatingLiquidLines(equipment.liquids, liquidCtx));
    if (compartments || equipment.hydrotest.waterWeightOverride !== undefined)
      parts.push(testWaterLines(equipment.hydrotest, liquidCtx));
    else tailDiagnostics.push(volumeMissing(eqId, 'hydrotest', 'Hydrotest water is not computed'));
    for (const r of parts) {
      tailDiagnostics.push(...r.diagnostics);
      Object.assign(liquidPositions, r.positions);
      for (const l of r.lines) tail.push(evaluateLine(l));
    }
  }

  // Second pass: parts bound to equipment.emptyKg / operatingKg get the first pass totals (modelled + allowance).
  if (slots.some((s) => s.deferred)) {
    const first = weightTriples([
      ...slots.flatMap((s) => (s.outcome ? [s.outcome.line] : [])),
      ...tail.map((t) => t.line),
    ]);
    const kg: BindingValues = {
      'equipment.emptyKg': first.empty.total,
      'equipment.operatingKg': first.operating.total,
    };
    for (const s of slots) {
      if (!s.deferred) continue;
      const { ref, compiled, entry, bindings } = s.deferred;
      const all = { ...bindings, ...kg };
      const choice = standing && sizeForLoad(ref, compiled, entry, all, first, standing.heightMm);
      if (choice?.check.rule === 'beyond')
        s.diagnostics.push({
          severity: 'warning',
          code: 'support.beyond-tables',
          message: `${compiled.part.name}: no standard size carries about ${fmtSig(choice.check.loadKn)} kN on ${ref.instance.partId === 'builtin.skirt-base' ? 'the base of this vessel' : 'each support'}. The largest one is used; type the sizes of your own design.`,
          sourceId: ref.sourceId,
          path: ref.path,
        });
      const selected = choice ? choice.selected : sizeFromTable(s, ref, compiled, entry, all);
      expandInto(s, ref, compiled, entry, all, selected, choice?.check);
    }
  }

  // Each displacing line carries the volume it takes out of the liquid (shown in the liquids panel).
  for (const s of slots) {
    const m3 = displacedM3(s);
    if (m3 !== undefined && s.outcome) s.outcome.line.displacedM3 = m3;
  }
  // Line positions and the CG per bucket (KERNEL §16.14, ADR-0111).
  const positioner = createPositioner(equipment, settings);
  if (positioner) {
    for (const s of slots) {
      if (!s.outcome) continue;
      const p = positioner.position(s.outcome.line, s.placement, s.outcome.primitives);
      if (p) s.outcome.line.position = p;
    }
    for (const t of tail) {
      const p = liquidPositions[t.line.id];
      if (p) t.line.position = p;
    }
  }
  if (plateFamily && leftBehind.size > 0) {
    const names: Partial<Record<MaterialForm, string>> = {
      forging: 'flanges',
      pipe: 'pipe',
      fitting: 'fittings',
    };
    const list = [...leftBehind].map(([form, spec]) => `${names[form]} (${spec})`).join(', ');
    head.push({
      severity: 'warning',
      code: 'material.default-differs',
      message: `This equipment is ${plateFamily.specName}, but these are still the project's default material: ${list}. Set them on the Settings tab.`,
      sourceId: eqId,
      path: `formDefaultsOverride.${[...leftBehind.keys()][0]!}`,
    });
  }
  const outcomes = [...slots.flatMap((s) => (s.outcome ? [s.outcome] : [])), ...tail];
  const lines = outcomes.map((o) => o.line);
  const weights = weightTriples(lines);
  head.push(...statedDiagnostics(equipment, weights));
  const diagnostics: Diagnostic[] = [
    ...head,
    ...slots.flatMap((s) => [...s.diagnostics, ...(s.outcome?.diagnostics ?? [])]),
    ...tailDiagnostics,
    ...tail.flatMap((t) => t.diagnostics),
  ];
  const result: EquipmentResult = {
    equipmentId: eqId,
    lines,
    weights,
    diagnostics,
    primitives: outcomes.flatMap((o) => o.primitives),
    parts: slots.flatMap((s) => (s.use ? [s.use] : [])),
  };
  if (bundleLineIds) result.bundle = bundleWeight(lines, bundleLineIds);
  if (positioner) result.cg = centreOfGravity(lines, positioner.frame);
  return {
    result,
    resolved: {
      settings: project.settings,
      parts: usedParts,
      datasetRows: datasets.used(),
      datasetVersions: datasets.usedVersions(),
    },
  };
}

/**
 * Height from the base to the top of a vessel or exchanger, mm, and the outside diameter of its lowest skirt at the
 * base; `undefined` for bodies whose supports are not sized for the load (tanks, custom).
 */
function standingHeight(
  equipment: Equipment,
  settings: ProjectSettings,
): { heightMm: number; skirtOdMm?: number } | undefined {
  const { body } = equipment;
  if (body.kind !== 'vessel' && body.kind !== 'exchanger') return undefined;
  const layout = bodyLayout(body, settings);
  const skirts = layout.elements.filter((e) => e.type === 'skirt' && e.valid);
  const lowest = skirts.reduce<(typeof skirts)[number] | undefined>(
    (a, b) => (a && a.start <= b.start ? a : b),
    undefined,
  );
  const r = lowest?.outline[0]?.r;
  return { heightMm: layout.max - layout.min, ...(r ? { skirtOdMm: 2 * r } : {}) };
}

/**
 * Volume a slot's line displaces, m³ (KERNEL §8.1): only for a line flagged `installedDuringTest`; the builder's
 * `displacementM3` (exchanger tubes, floating tubesheet, §6.6), else the material volume (`lineDisplacementM3`);
 * `undefined` when neither is known. Floored at 0.
 */
function displacedM3(s: Slot): number | undefined {
  const o = s.outcome;
  if (!o || o.line.flags.installedDuringTest !== true) return undefined;
  const m3 =
    s.placement.displacementM3 ??
    lineDisplacementM3({ finishedKg: o.line.finishedKg, solidVolumeM3: o.solidM3 }, o.densityKgM3);
  return m3 === undefined ? undefined : Math.max(0, m3);
}

/** Items flagged `installedDuringTest` as displacers (KERNEL §8.1); items without a volume are left out. */
function displacers(slots: readonly Slot[]): Displacer[] {
  const out: Displacer[] = [];
  for (const s of slots) {
    const o = s.outcome;
    const m3 = displacedM3(s);
    if (!o || m3 === undefined) continue;
    const d: Displacer = {
      lineId: o.line.id,
      displacedM3: m3,
      installedDuringTest: true,
      shopFitted: o.line.flags.shopFitted !== false,
    };
    if (s.placement.elementId !== undefined) d.elementId = s.placement.elementId;
    if (s.placement.side !== undefined) d.side = s.placement.side;
    if (s.placement.levelRangeMm !== undefined) d.levelRangeMm = s.placement.levelRangeMm;
    out.push(d);
  }
  return out;
}

/**
 * Bundle weight of an exchanger (KERNEL §6.6, PRD §9.6), per unit, kg: Σ finishedKg and Σ finishedKg ×
 * allowancePct of the bundle lines (whatever their buckets), total = modelled + allowance; `lineIds` the bundle
 * lines present, in line order.
 */
function bundleWeight(
  lines: readonly EvaluatedLine[],
  ids: readonly string[],
): NonNullable<EquipmentResult['bundle']> {
  const want = new Set(ids);
  let modelled = 0;
  let allowance = 0;
  const lineIds: string[] = [];
  for (const l of lines) {
    if (!want.has(l.id)) continue;
    lineIds.push(l.id);
    modelled += l.finishedKg;
    allowance += l.finishedKg * l.allowancePct;
  }
  return { modelled, allowance, total: modelled + allowance, lineIds };
}

function volumeMissing(equipmentId: string, path: string, what: string): Diagnostic {
  return {
    severity: 'warning',
    code: 'evaluate.volume-missing',
    message: `${what}: this body has no inside volume model yet.`,
    sourceId: equipmentId,
    path,
  };
}

/**
 * Maturity warnings (PRD §7: the tool warns, never infers): a vessel, exchanger or tank tagged `detailed` or
 * `vendor-verified` with no nozzles, and a vessel or exchanger with no supports.
 */
function maturityDiagnostics(e: Equipment): Diagnostic[] {
  if (e.maturity !== 'detailed' && e.maturity !== 'vendor-verified') return [];
  if (e.body.kind === 'custom') return [];
  const out: Diagnostic[] = [];
  const warn = (path: string, what: string): void => {
    out.push({
      severity: 'warning',
      code: 'maturity.mismatch',
      message: `Maturity is ${e.maturity} but no ${what} are modelled.`,
      sourceId: e.id,
      path,
    });
  };
  // A hairpin's connections are the flanges on its piping runs (ADR-0087), not nozzle rows.
  if (e.nozzles.length === 0 && e.type !== 'hairpin') warn('nozzles', 'nozzles');
  if (e.body.kind !== 'tank' && e.supports.length === 0) warn('supports', 'supports');
  return out;
}

/** A tank or tube length entered without its size (vessels and heads report theirs from their geometry). */
function sizeDiagnostics(e: Equipment): Diagnostic[] {
  const missing = (path: string, what: string): Diagnostic => ({
    severity: 'error',
    code: 'evaluate.size-missing',
    message: `Enter the ${what}; without it the weight is not complete.`,
    sourceId: e.id,
    path,
  });
  const { body } = e;
  if (body.kind === 'tank')
    return [
      ...(body.diameter > 0 ? [] : [missing('body.diameter', 'tank diameter')]),
      ...(body.courses.some((c) => c.height > 0)
        ? []
        : [missing('body.courses', 'shell height of the tank')]),
    ];
  if (body.kind === 'exchanger' && !(body.tubes.length > 0))
    return [missing('body.tubes.length', 'tube length')];
  return [];
}

const BUCKET_WORDS: Readonly<Record<Bucket, string>> = {
  fabrication: 'fabricated',
  empty: 'empty',
  operating: 'operating',
  shopHydro: 'shop hydrotest',
  siteHydro: 'site hydrotest',
};

/** A datasheet or bid weight far from ours (KERNEL §20.5): one of the two has missed something. */
function statedDiagnostics(e: Equipment, weights: EquipmentResult['weights']): Diagnostic[] {
  const stated = e.statedWeights;
  if (!stated) return [];
  const basis = stated.basis ?? 'fabrication';
  const ours = weights[basis].total;
  const out: Diagnostic[] = [];
  for (const [key, who] of [
    ['datasheetKg', 'datasheet'],
    ['bidKg', "vendor's bid"],
  ] as const) {
    const kg = stated[key];
    const c = kg === undefined ? undefined : compareStated(kg, ours);
    if (!c?.large) continue;
    const pct = Math.round(Math.abs(c.difference) * 100);
    out.push({
      severity: 'warning',
      code: 'stated.difference',
      message: `The ${BUCKET_WORDS[basis]} weight in the ${who} is ${pct} % ${c.difference < 0 ? 'below' : 'above'} ours. Check what one of them leaves out.`,
      sourceId: e.id,
      path: `statedWeights.${key}`,
    });
  }
  return out;
}

/** Zero weights in every bucket. */
export function zeroWeights(): EquipmentResult['weights'] {
  const z = (): { modelled: number; allowance: number; total: number } => ({
    modelled: 0,
    allowance: 0,
    total: 0,
  });
  return { fabrication: z(), empty: z(), operating: z(), shopHydro: z(), siteHydro: z() } satisfies Record<
    Bucket,
    unknown
  >;
}
