// materials/ resolution: item → equipment form-default → project form-default, aliases and equivalents,
// density spec-over-family, diagnostics (docs/KERNEL.md §14, PRD §14, ARCHITECTURE §3 step 2).
import { describe, expect, it } from 'vitest';
import {
  MATERIAL_DIAGNOSTIC_CODES,
  PRIMITIVE_KINDS,
  createMaterialLibrary,
  createMaterialResolver,
  defaultFormForKind,
  effectiveFormDefaults,
  materialGeometryContext,
  primitiveGeometry,
  primitiveMaterialRequest,
  resolveMaterial,
  type MaterialDefaults,
  type MaterialSpec,
  type Primitive,
} from '../../src/index';
import { BUILTIN_SPECS, FAMILIES, PROJECT_DEFAULTS } from '../fixtures/materials';

const lib = createMaterialLibrary({
  families: FAMILIES,
  builtin: BUILTIN_SPECS,
  datasetVersion: '1.0.0',
  source: 'fixture',
});
const defaults: MaterialDefaults = { project: PROJECT_DEFAULTS };

describe('resolution order (ARCHITECTURE §3 step 2)', () => {
  it('no item ref → project form-default', () => {
    const r = resolveMaterial(lib, { form: 'plate' }, defaults);
    expect(r.diagnostics).toEqual([]);
    expect(r.material).toMatchObject({
      specId: 'sa-516-70',
      specName: 'SA-516 Gr.70',
      familyId: 'cs',
      familyName: 'Carbon steel',
      form: 'plate',
      specForm: 'plate',
      via: 'project',
      matchedBy: 'id',
      layer: 'builtin',
      densityKgM3: 7850, // PRD §14 carbon-steel family density (fixture)
      densityFrom: 'family',
    });
  });

  it('equipment form-default overrides the project one for its form only', () => {
    const d: MaterialDefaults = { project: PROJECT_DEFAULTS, equipment: { plate: 'sa-240-316l' } };
    expect(resolveMaterial(lib, { form: 'plate' }, d).material).toMatchObject({
      specId: 'sa-240-316l',
      via: 'equipment',
      densityKgM3: 8000,
    });
    expect(resolveMaterial(lib, { form: 'pipe' }, d).material).toMatchObject({
      specId: 'sa-106-b',
      via: 'project',
    });
  });

  it('an item ref overrides both defaults', () => {
    const d: MaterialDefaults = { project: PROJECT_DEFAULTS, equipment: { plate: 'sa-240-316l' } };
    const r = resolveMaterial(lib, { form: 'plate', ref: 'sb-265-gr2' }, d);
    expect(r.diagnostics).toEqual([]);
    expect(r.material).toMatchObject({ specId: 'sb-265-gr2', via: 'item', densityKgM3: 4510 });
  });

  it('an empty or blank item ref counts as no ref', () => {
    expect(resolveMaterial(lib, { form: 'plate', ref: '   ' }, defaults).material?.via).toBe('project');
  });

  it('effectiveFormDefaults merges equipment over project per form', () => {
    expect(effectiveFormDefaults({ project: PROJECT_DEFAULTS, equipment: { tube: 'sb-338-gr2' } })).toEqual({
      ...PROJECT_DEFAULTS,
      tube: 'sb-338-gr2',
    });
  });
});

describe('density: spec over family (PRD §14)', () => {
  it('spec density wins over the family; family without density is fine then', () => {
    const r = resolveMaterial(lib, { form: 'plate', ref: 'sb-575-c276' }, defaults);
    expect(r.diagnostics).toEqual([]);
    expect(r.material).toMatchObject({ densityKgM3: 8890, densityFrom: 'spec', familyName: 'Nickel alloys' });
  });

  it('neither spec nor family density → error, no density', () => {
    const noRho: MaterialSpec = {
      id: 'ni-x',
      name: 'Ni X',
      familyId: 'ni',
      form: 'plate',
      aliases: [],
      scope: 'project',
    };
    const l = createMaterialLibrary({ families: FAMILIES, builtin: BUILTIN_SPECS, project: [noRho] });
    const r = resolveMaterial(
      l,
      { form: 'plate', ref: 'ni-x', sourceId: 'e1', path: 'materialSpecId' },
      defaults,
    );
    expect(r.material?.specId).toBe('ni-x');
    expect(r.material?.densityKgM3).toBeUndefined();
    expect(r.material?.densityFrom).toBeUndefined();
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'material.density-missing',
        sourceId: 'e1',
        path: 'materialSpecId',
      }),
    ]);
  });

  it('unknown family: a spec density still works (warning); without one it is an error', () => {
    const withRho: MaterialSpec = {
      id: 'u1',
      name: 'U1',
      familyId: 'zz',
      form: 'plate',
      density: 7000,
      aliases: [],
      scope: 'project',
    };
    const without: MaterialSpec = {
      id: 'u2',
      name: 'U2',
      familyId: 'zz',
      form: 'plate',
      aliases: [],
      scope: 'project',
    };
    const l = createMaterialLibrary({
      families: FAMILIES,
      builtin: BUILTIN_SPECS,
      project: [withRho, without],
    });
    const a = resolveMaterial(l, { form: 'plate', ref: 'u1' }, defaults);
    expect(a.material).toMatchObject({ densityKgM3: 7000, densityFrom: 'spec' });
    expect(a.material?.familyName).toBeUndefined();
    expect(a.diagnostics.map((d) => [d.severity, d.code])).toEqual([['warning', 'material.family-unknown']]);
    const b = resolveMaterial(l, { form: 'plate', ref: 'u2' }, defaults);
    expect(b.material?.densityKgM3).toBeUndefined();
    expect(b.diagnostics.map((d) => [d.severity, d.code])).toEqual([['error', 'material.density-missing']]);
  });

  it('a project-scoped copy of a built-in spec changes the density and the provenance layer', () => {
    const copy: MaterialSpec = { ...BUILTIN_SPECS[8]!, density: 7980, scope: 'project' };
    const l = createMaterialLibrary({
      families: FAMILIES,
      builtin: BUILTIN_SPECS,
      project: [copy],
      datasetVersion: '1.0.0',
    });
    const r = resolveMaterial(l, { form: 'plate', ref: 'sa-240-316l' }, defaults);
    expect(r.material).toMatchObject({ densityKgM3: 7980, densityFrom: 'spec', layer: 'project' });
    expect(r.material?.provenance).toEqual([{ layer: 'project', rowId: 'sa-240-316l' }]);
  });

  it('family density provenance names the family row', () => {
    const r = resolveMaterial(lib, { form: 'plate', ref: 'sa-240-316l' }, defaults);
    expect(r.material?.provenance).toEqual([
      { layer: 'builtin', rowId: 'sa-240-316l', datasetVersion: '1.0.0', source: 'fixture' },
      { layer: 'builtin', rowId: 'family:ss316', datasetVersion: '1.0.0', source: 'fixture' },
    ]);
  });

  it('a family row carrying its own provenance (an override layer) keeps it', () => {
    const l = createMaterialLibrary({
      families: [
        { id: 'cs', name: 'Carbon steel', density: 7860, provenance: { layer: 'project', rowId: 'cs' } },
      ],
      builtin: [BUILTIN_SPECS[0]!],
    });
    const r = resolveMaterial(l, { form: 'plate' }, defaults);
    expect(r.material?.densityKgM3).toBe(7860);
    expect(r.material?.provenance[1]).toEqual({ layer: 'project', rowId: 'cs' });
  });
});

describe('names, aliases and equivalents (PRD §14 "SS316L or CS resolves to the project\'s chosen spec")', () => {
  it('exact id wins without normalisation', () => {
    expect(resolveMaterial(lib, { form: 'plate', ref: 'sa-240-316' }, defaults).material?.matchedBy).toBe(
      'id',
    );
  });

  it('spec name and alias match after normalisation', () => {
    const a = resolveMaterial(lib, { form: 'plate', ref: 'sa516 gr 70' }, defaults);
    expect(a.material).toMatchObject({ specId: 'sa-516-70', matchedBy: 'alias', via: 'item' });
    expect(a.diagnostics).toEqual([]);
    const b = resolveMaterial(lib, { form: 'plate', ref: '316L-PLATE' }, defaults);
    expect(b.material).toMatchObject({ specId: 'sa-240-316l', matchedBy: 'alias' });
    const c = resolveMaterial(lib, { form: 'plate', ref: 'SA-516-70 ' }, defaults); // normalised id
    expect(c.material).toMatchObject({ specId: 'sa-516-70', matchedBy: 'alias' });
  });

  it('family alias "CS" resolves to the effective form-default when it is in that family', () => {
    const r = resolveMaterial(lib, { form: 'plate', ref: 'CS' }, defaults);
    expect(r.diagnostics).toEqual([]);
    expect(r.material).toMatchObject({ specId: 'sa-516-70', matchedBy: 'family', via: 'item' });
    // Equipment picks IS 2062 for plate → "CS" now means IS 2062.
    const d: MaterialDefaults = { project: PROJECT_DEFAULTS, equipment: { plate: 'is-2062' } };
    expect(resolveMaterial(lib, { form: 'plate', ref: 'c.s.' }, d).material?.specId).toBe('is-2062');
  });

  it('family alias picks the single spec of the requested form', () => {
    const r = resolveMaterial(lib, { form: 'pipe', ref: 'SS316L' }, defaults);
    expect(r.diagnostics).toEqual([]);
    expect(r.material).toMatchObject({ specId: 'sa-312-tp316l', matchedBy: 'family', densityKgM3: 8000 });
  });

  it('several candidates of the form, none the default → first in catalogue order, warning', () => {
    const r = resolveMaterial(lib, { form: 'plate', ref: 'SS316', sourceId: 'n1' }, defaults);
    expect(r.material?.specId).toBe('sa-240-316l');
    expect(r.diagnostics).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'material.ambiguous', sourceId: 'n1' }),
    ]);
    expect(r.diagnostics[0]!.message).toContain('sa-240-316');
  });

  it('among ambiguous candidates the highest layer wins without a warning', () => {
    const mine: MaterialSpec = {
      id: 'my-316l',
      name: 'Our 316L plate',
      familyId: 'ss316',
      form: 'plate',
      aliases: [],
      scope: 'library',
    };
    const l = createMaterialLibrary({ families: FAMILIES, builtin: BUILTIN_SPECS, library: [mine] });
    const r = resolveMaterial(l, { form: 'plate', ref: 'SS316' }, defaults);
    expect(r.diagnostics).toEqual([]);
    expect(r.material).toMatchObject({ specId: 'my-316l', layer: 'library' });
  });

  it('a spec alias with no spec of the requested form resolves to a same-family equivalent (info)', () => {
    // "F316L" is an alias of the forging spec only; a pipe asked for F316L gets the 316 family's pipe spec.
    const r = resolveMaterial(lib, { form: 'pipe', ref: 'F316L' }, defaults);
    expect(r.material).toMatchObject({ specId: 'sa-312-tp316l', matchedBy: 'equivalent' });
    expect(r.diagnostics.map((d) => [d.severity, d.code])).toEqual([['info', 'material.equivalent']]);
  });

  it('no spec of the form in the family → nearest match with a form-mismatch warning, density kept', () => {
    const r = resolveMaterial(lib, { form: 'pipe', ref: 'Ti' }, defaults);
    expect(r.material).toMatchObject({
      specId: 'sb-265-gr2',
      form: 'pipe',
      specForm: 'plate',
      densityKgM3: 4510,
    });
    expect(r.diagnostics.map((d) => d.code)).toEqual(['material.form-mismatch', 'material.ambiguous']);
  });

  it('an exact id of another form is used as given, with a form-mismatch warning', () => {
    const r = resolveMaterial(lib, { form: 'pipe', ref: 'sa-516-70' }, defaults);
    expect(r.material).toMatchObject({
      specId: 'sa-516-70',
      matchedBy: 'id',
      form: 'pipe',
      specForm: 'plate',
    });
    expect(r.diagnostics.map((d) => [d.severity, d.code])).toEqual([['warning', 'material.form-mismatch']]);
  });
});

describe('unknown refs and broken defaults never throw', () => {
  it('unknown item ref → warning, falls back to the form-default', () => {
    const r = resolveMaterial(
      lib,
      { form: 'plate', ref: 'SS999', sourceId: 'e7', path: 'materialSpecId' },
      defaults,
    );
    expect(r.material).toMatchObject({ specId: 'sa-516-70', via: 'project' });
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'material.unknown',
        sourceId: 'e7',
        path: 'materialSpecId',
      }),
    ]);
    expect(r.diagnostics[0]!.message).toContain('SS999');
    expect(r.diagnostics[0]!.message).toContain('SA-516 Gr.70');
  });

  it('unknown equipment default → warning, falls back to the project default', () => {
    const d: MaterialDefaults = { project: PROJECT_DEFAULTS, equipment: { plate: 'gone' } };
    const r = resolveMaterial(lib, { form: 'plate', sourceId: 'e1' }, d);
    expect(r.material).toMatchObject({ specId: 'sa-516-70', via: 'project' });
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'material.default-unknown',
        sourceId: 'e1',
        path: 'formDefaultsOverride.plate',
      }),
    ]);
  });

  it('unknown project default and no item ref → error, no material', () => {
    const r = resolveMaterial(lib, { form: 'casting', sourceId: 'x' }, defaults);
    expect(r.material).toBeUndefined();
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'material.default-unknown',
        path: 'formDefaults.casting',
      }),
    ]);
  });

  it('a broken default is not reported when the item ref resolves', () => {
    const r = resolveMaterial(lib, { form: 'casting', ref: 'sa-105' }, defaults);
    expect(r.material?.specId).toBe('sa-105');
    expect(r.diagnostics.map((d) => d.code)).toEqual(['material.form-mismatch']);
  });

  it('unknown item ref and unknown default → both reported, no material', () => {
    const r = resolveMaterial(lib, { form: 'casting', ref: 'WCB?' }, defaults);
    expect(r.material).toBeUndefined();
    expect(r.diagnostics.map((d) => [d.severity, d.code])).toEqual([
      ['warning', 'material.unknown'],
      ['error', 'material.default-unknown'],
    ]);
  });

  it('every diagnostic code used is listed in MATERIAL_DIAGNOSTIC_CODES', () => {
    expect([...MATERIAL_DIAGNOSTIC_CODES].sort()).toEqual(
      [
        'material.ambiguous',
        'material.default-differs',
        'material.dataset-row-invalid',
        'material.default-unknown',
        'material.density-missing',
        'material.duplicate-family',
        'material.duplicate-spec',
        'material.equivalent',
        'material.family-unknown',
        'material.form-mismatch',
        'material.unknown',
      ].sort(),
    );
  });
});

describe('request without a form (rate primitives carrying a spec for the MTO)', () => {
  it('uses the spec form; no defaults are consulted', () => {
    const r = resolveMaterial(lib, { ref: 'SA-182 F316L' }, defaults);
    expect(r.diagnostics).toEqual([]);
    expect(r.material).toMatchObject({
      specId: 'sa-182-f316l',
      form: 'forging',
      specForm: 'forging',
      via: 'item',
    });
  });
  it('no ref and no form → nothing, silently', () => {
    expect(resolveMaterial(lib, {}, defaults)).toEqual({ diagnostics: [] });
  });
  it('unknown ref and no form → warning, no material', () => {
    const r = resolveMaterial(lib, { ref: 'nope' }, defaults);
    expect(r.material).toBeUndefined();
    expect(r.diagnostics.map((d) => d.code)).toEqual(['material.unknown']);
  });
});

describe('primitives', () => {
  it('defaultFormForKind covers every primitive kind', () => {
    const expected = {
      'plate-rect': 'plate',
      'plate-circle': 'plate',
      'plate-polygon': 'plate',
      annulus: 'plate',
      cylinder: 'plate',
      cone: 'plate',
      'sphere-zone': 'plate',
      torus: 'pipe',
      revolve: 'forging', // solid without t
      extrude: 'forging',
      pipe: 'pipe',
      tube: 'tube',
      section: 'section',
      fixed: undefined,
      area: undefined,
      volume: 'forging', // solid without kgPerM3 (ADR-0022)
      bar: 'section',
      head: 'plate',
      helicoid: 'plate',
    } as const;
    for (const kind of PRIMITIVE_KINDS) expect(defaultFormForKind(kind, {}), kind).toBe(expected[kind]);
    expect(defaultFormForKind('revolve', { t: 6 })).toBe('plate');
    expect(defaultFormForKind('extrude', { t: 6 })).toBe('plate');
    expect(defaultFormForKind('volume', { volumeM3: 1, kgPerM3: 450 })).toBeUndefined(); // rate: no density
  });

  it('primitiveMaterialRequest: explicit form and spec win; source and path point at the primitive', () => {
    const p: Primitive = {
      id: 'p1',
      kind: 'cylinder',
      params: {},
      qty: 1,
      materialSpecId: 'F316L',
      form: 'forging',
    };
    expect(primitiveMaterialRequest(p)).toEqual({
      ref: 'F316L',
      form: 'forging',
      sourceId: 'p1',
      path: 'materialSpecId',
    });
    const q: Primitive = { id: 'p2', kind: 'area', params: {}, qty: 1 };
    expect(primitiveMaterialRequest(q)).toEqual({ sourceId: 'p2', path: 'materialSpecId' });
  });

  it('end to end: plate-rect 1000 × 2000 × 10 in "SS316L" → 160 kg (hand calc)', () => {
    // A = 1.000 m × 2.000 m = 2.000 m²; V = 2.000 × 0.010 = 0.020 m³; ρ = 8000 (316 family) → 0.020 × 8000 = 160 kg
    const p: Primitive = {
      id: 'p',
      kind: 'plate-rect',
      params: { w: 1000, h: 2000, t: 10 },
      qty: 1,
      materialSpecId: 'SS316L',
    };
    const m = resolveMaterial(lib, primitiveMaterialRequest(p), defaults);
    expect(m.material?.specId).toBe('sa-240-316l'); // family alias; 316L plate listed first (ambiguity warned)
    const g = primitiveGeometry(p, materialGeometryContext(m.material));
    expect(g.diagnostics).toEqual([]);
    expect(g.finishedKg).toBeCloseTo(160, 9);
    expect(g.basis).toContain('SA-240 316L, ρ 8000');
  });

  it('end to end: same plate in C-276 → 177.8 kg (spec density 8890)', () => {
    // 0.020 m³ × 8890 kg/m³ = 177.8 kg
    const p: Primitive = {
      id: 'p',
      kind: 'plate-rect',
      params: { w: 1000, h: 2000, t: 10 },
      qty: 1,
      materialSpecId: 'Hastelloy C-276',
    };
    const m = resolveMaterial(lib, primitiveMaterialRequest(p), defaults);
    const g = primitiveGeometry(p, materialGeometryContext(m.material));
    expect(g.finishedKg).toBeCloseTo(177.8, 9);
  });

  it('materialGeometryContext of nothing leaves density unset so geometry reports it', () => {
    expect(materialGeometryContext(undefined)).toEqual({ densityKgM3: undefined, specLabel: undefined });
  });
});

describe('createMaterialResolver (memoised per equipment)', () => {
  const d: MaterialDefaults = { project: PROJECT_DEFAULTS, equipment: { plate: 'sa-240-316l' } };
  const requests = [
    { form: 'plate' as const, sourceId: 'a' },
    { form: 'plate' as const, ref: 'SS316', sourceId: 'b', path: 'materialSpecId' },
    { form: 'pipe' as const, ref: 'F316L', sourceId: 'c' },
    { form: 'casting' as const, sourceId: 'd' },
    { ref: 'nope', sourceId: 'e' },
    { form: 'plate' as const, ref: 'SS316', sourceId: 'f', path: 'params.x' },
  ];

  it("gives the same answers as resolveMaterial, with each request's sourceId and path", () => {
    const resolve = createMaterialResolver(lib, d);
    for (const req of requests) expect(resolve(req)).toEqual(resolveMaterial(lib, req, d));
    // Second pass hits the cache and is still per-request.
    for (const req of requests) expect(resolve(req)).toEqual(resolveMaterial(lib, req, d));
  });

  it('returned results are independent copies (mutating one does not leak into the cache)', () => {
    const resolve = createMaterialResolver(lib, d);
    const first = resolve({ form: 'plate', sourceId: 'a' });
    first.material!.provenance.push({ rowId: 'junk' });
    first.diagnostics.push({ severity: 'info', code: 'x', message: 'x' });
    const again = resolve({ form: 'plate', sourceId: 'a' });
    expect(again).toEqual(resolveMaterial(lib, { form: 'plate', sourceId: 'a' }, d));
  });

  it('is deterministic', () => {
    for (const req of requests) expect(resolveMaterial(lib, req, d)).toEqual(resolveMaterial(lib, req, d));
  });
});
