// materials/ library: layering builtin ← library ← project, listing for the family → spec × form picker,
// name normalisation, and catalogue diagnostics (docs/KERNEL.md §14).
import { describe, expect, it } from 'vitest';
import {
  MATERIAL_LAYERS,
  MaterialFamilySchema,
  createMaterialLibrary,
  familyById,
  listFamilies,
  listSpecs,
  normalizeMaterialName,
  specById,
  type MaterialSpec,
} from '../../src/index';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const lib = createMaterialLibrary({
  families: FAMILIES,
  builtin: BUILTIN_SPECS,
  datasetVersion: '1.0.0',
  source: 'fixture',
});

describe('normalizeMaterialName', () => {
  it.each([
    ['SA-516 Gr.70', 'SA516GR70'],
    ['  sa516 gr 70 ', 'SA516GR70'],
    ['SS 316-L', 'SS316L'],
    ['ss_316.l', 'SS316L'],
    ['SA‐240 – 316L', 'SA240316L'], // U+2010 hyphen and U+2013 en dash are separators too
    ['304/304L', '304/304L'], // a slash is meaningful (dual-certified), kept
    ['ＳＳ３１６Ｌ', 'SS316L'], // full-width characters fold under NFKC
  ])('%s → %s', (input, expected) => {
    expect(normalizeMaterialName(input)).toBe(expected);
  });
});

describe('createMaterialLibrary', () => {
  it('keeps catalogue order and reports no diagnostics for a clean catalogue', () => {
    expect(lib.diagnostics).toEqual([]);
    expect(listFamilies(lib).map((f) => f.id)).toEqual(['cs', 'ss316', 'ni', 'ti']);
    expect(lib.specs.map((e) => e.spec.id)).toEqual(BUILTIN_SPECS.map((s) => s.id));
    expect(lib.specs.every((e) => e.layer === 'builtin')).toBe(true);
  });

  it('lists specs by family and by form for the three-click picker', () => {
    expect(listSpecs(lib, { familyId: 'ss316' }).map((e) => e.spec.id)).toEqual([
      'sa-240-316l',
      'sa-240-316',
      'sa-182-f316l',
      'sa-312-tp316l',
    ]);
    expect(listSpecs(lib, { familyId: 'ss316', form: 'plate' }).map((e) => e.spec.id)).toEqual([
      'sa-240-316l',
      'sa-240-316',
    ]);
    expect(listSpecs(lib, { form: 'tube' }).map((e) => e.spec.id)).toEqual(['sa-179', 'sb-338-gr2']);
    expect(listSpecs(lib).length).toBe(BUILTIN_SPECS.length);
  });

  it('looks up specs and families by exact id', () => {
    expect(specById(lib, 'sa-182-f316l')?.spec.name).toBe('SA-182 F316L');
    expect(specById(lib, 'SA-182 F316L')).toBeUndefined(); // names are matched by resolveMaterial, not here
    expect(familyById(lib, 'ti')?.density).toBe(4510);
    expect(familyById(lib, 'nope')).toBeUndefined();
  });

  it('builtin provenance carries the dataset version and source; user layers do not', () => {
    const own: MaterialSpec = {
      id: 'en-10028-p265gh',
      name: 'EN 10028-2 P265GH',
      familyId: 'cs',
      form: 'plate',
      aliases: [],
      scope: 'library',
    };
    const l = createMaterialLibrary({
      families: FAMILIES,
      builtin: BUILTIN_SPECS,
      library: [own],
      datasetVersion: '1.0.0',
      source: 'fixture',
    });
    expect(specById(l, 'sa-516-70')?.provenance).toEqual({
      layer: 'builtin',
      rowId: 'sa-516-70',
      datasetVersion: '1.0.0',
      source: 'fixture',
    });
    expect(specById(l, 'en-10028-p265gh')?.provenance).toEqual({
      layer: 'library',
      rowId: 'en-10028-p265gh',
    });
    // A user spec is appended after the built-ins in listing order.
    expect(l.specs.at(-1)?.spec.id).toBe('en-10028-p265gh');
  });

  it('a higher layer replaces a lower one with the same id, keeping its list position', () => {
    const projectCopy: MaterialSpec = { ...BUILTIN_SPECS[8]!, density: 7980, scope: 'project' }; // sa-240-316l
    const libraryCopy: MaterialSpec = { ...BUILTIN_SPECS[8]!, density: 7990, scope: 'library' };
    const l = createMaterialLibrary({
      families: FAMILIES,
      builtin: BUILTIN_SPECS,
      library: [libraryCopy],
      project: [projectCopy],
    });
    const e = specById(l, 'sa-240-316l')!;
    expect(e.layer).toBe('project');
    expect(e.replaces).toEqual(['builtin', 'library']);
    expect(e.spec.density).toBe(7980);
    expect(l.specs.map((x) => x.spec.id)).toEqual(BUILTIN_SPECS.map((s) => s.id));
    expect(l.diagnostics).toEqual([]);
  });

  it('a duplicate id inside one layer keeps the first and warns', () => {
    const dup: MaterialSpec = { ...BUILTIN_SPECS[0]!, name: 'Second copy' };
    const l = createMaterialLibrary({ families: FAMILIES, builtin: [...BUILTIN_SPECS, dup] });
    expect(specById(l, 'sa-516-70')?.spec.name).toBe('SA-516 Gr.70');
    expect(l.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'material.duplicate-spec',
        sourceId: 'sa-516-70',
      }),
    ]);
  });

  it('a duplicate family id keeps the first and warns', () => {
    const l = createMaterialLibrary({
      families: [...FAMILIES, { id: 'cs', name: 'CS again', density: 1 }],
      builtin: [],
    });
    expect(familyById(l, 'cs')?.density).toBe(7850);
    expect(l.diagnostics.map((d) => d.code)).toEqual(['material.duplicate-family']);
  });

  it('a spec whose family is unknown is kept and warned about', () => {
    const orphan: MaterialSpec = {
      id: 'x-1',
      name: 'X1',
      familyId: 'unobtainium',
      form: 'plate',
      aliases: [],
      scope: 'project',
    };
    const l = createMaterialLibrary({ families: FAMILIES, builtin: BUILTIN_SPECS, project: [orphan] });
    expect(specById(l, 'x-1')).toBeDefined();
    expect(l.diagnostics).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'material.family-unknown', sourceId: 'x-1' }),
    ]);
  });

  it('does not mutate its inputs and builds deterministically', () => {
    const families = structuredClone(FAMILIES);
    const specs = structuredClone(BUILTIN_SPECS);
    const a = createMaterialLibrary({ families, builtin: specs });
    const b = createMaterialLibrary({ families, builtin: specs });
    expect(families).toEqual(FAMILIES);
    expect(specs).toEqual(BUILTIN_SPECS);
    expect(a.specs).toEqual(b.specs);
    expect(a.families).toEqual(b.families);
  });

  it('exposes the layer order', () => {
    expect(MATERIAL_LAYERS).toEqual(['builtin', 'library', 'project']);
  });
});

describe('MaterialFamilySchema', () => {
  it('accepts a family with or without density and aliases', () => {
    expect(MaterialFamilySchema.safeParse({ id: 'cs', name: 'Carbon steel', density: 7850 }).success).toBe(
      true,
    );
    expect(MaterialFamilySchema.safeParse({ id: 'ni', name: 'Nickel alloys', aliases: ['Ni'] }).success).toBe(
      true,
    );
  });
  it.each([
    [{ id: '', name: 'x' }],
    [{ id: 'a', name: '' }],
    [{ id: 'a', name: 'x', density: 0 }],
    [{ id: 'a', name: 'x', density: -7850 }],
    [{ id: 'a', name: 'x', aliases: [''] }],
  ])('rejects %j', (bad) => {
    expect(MaterialFamilySchema.safeParse(bad).success).toBe(false);
  });
});
