// Elements tab model (ADR-0032): type changes, new rows, column read/write/validation and the kernel's
// computed cells. Positions are the kernel's bodyLayout (tested in core); weights its evaluated lines.
import { bodyLayout, type Element, type EvaluatedLine } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { parseCell, validateCell, formatCell, type Column } from '../components/table/columns';
import {
  ADDABLE_ELEMENT_TYPES,
  NEW_HEAD_FLANGE_MM,
  NEW_SHELL_LENGTH_MM,
  addElement,
  elementColumns,
  elementDiagnostics,
  newShell,
  withType,
  type ElementColumnsOptions,
} from './elements';

const head: Element = {
  id: 'e1',
  type: 'head-ellip',
  diameterBasis: 'ID',
  diameter: 1800,
  thickness: 10,
  straightFlange: 50,
};
const shell: Element = {
  id: 'e2',
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1800,
  thickness: 10,
  length: 6000,
};

function columns(over: Partial<ElementColumnsOptions> = {}) {
  const cols = elementColumns({
    unitSystem: 'metric',
    orientation: 'vertical',
    plateSpecs: [
      {
        id: 'sa-516-70',
        name: 'SA-516 Gr.70',
        familyId: 'cs',
        form: 'plate',
        aliases: ['CS'],
        scope: 'builtin',
      },
      {
        id: 'sa-240-316-316l',
        name: 'SA-240 316/316L',
        familyId: 'ss316',
        form: 'plate',
        aliases: [],
        scope: 'builtin',
      },
    ],
    formDefaultName: 'SA-516 Gr.70',
    layout: bodyLayout({ orientation: 'vertical', elements: [head, shell] }),
    lines: new Map(),
    kernel: new Map(),
    ...over,
  });
  return (id: string) => cols.find((c) => c.id === id) as Column<Element>;
}

describe('element rows', () => {
  it('changing the type drops dimensions the new type does not use and fills what it needs', () => {
    // Head → shell: straight flange goes, a length appears.
    expect(withType(head, 'shell')).toEqual({
      id: 'e1',
      type: 'shell',
      diameterBasis: 'ID',
      diameter: 1800,
      thickness: 10,
      length: NEW_SHELL_LENGTH_MM,
    });
    // Shell → cone: small end = diameter, length kept.
    expect(withType(shell, 'cone')).toMatchObject({ type: 'cone', diameter2: 1800, length: 6000 });
    // Shell → torispherical head: length goes; crown and knuckle stay empty (kernel defaults D and 0.06 D).
    expect(withType(shell, 'head-tori')).toEqual({
      ...head,
      id: 'e2',
      type: 'head-tori',
      straightFlange: undefined,
    });
    expect(withType(shell, 'shell')).toBe(shell);
  });

  it('new rows copy the first shell', () => {
    expect(newShell('n1', [head, shell])).toEqual({ ...shell, id: 'n1', length: NEW_SHELL_LENGTH_MM });
    expect(newShell('n2', [])).toMatchObject({ diameter: 0, thickness: 0 });
  });
});

describe('element columns', () => {
  it('type cells take names, aliases and codes, and changing type goes through withType', () => {
    const type = columns()('type');
    expect(parseCell(type, '2:1', head)).toEqual({ ok: true, value: 'head-ellip' });
    expect(parseCell(type, 'Torispherical head', head)).toEqual({ ok: true, value: 'head-tori' });
    expect(parseCell(type, 'shell', head)).toEqual({ ok: true, value: 'shell' });
    expect(type.set!(head, 'shell')).toEqual(withType(head, 'shell'));
  });

  it('optional cells: clearing removes the key; a value on the wrong type is an error', () => {
    const sf = columns()('straightFlange');
    expect(sf.set!(head, null)).not.toHaveProperty('straightFlange');
    expect(validateCell(sf, head, [head])).toBeUndefined();
    const length = columns()('length');
    expect(validateCell(length, { ...head, length: 10 }, [])).toBe(
      'A 2:1 ellipsoidal head has no length; clear it.',
    );
    expect(validateCell(length, { ...shell, length: undefined } as unknown as Element, [])).toBe(
      'A shell needs a length.',
    );
    expect(validateCell(columns()('diameter2'), { ...shell, type: 'cone' as const }, [])).toBe(
      'A cone needs its small-end diameter.',
    );
  });

  it('required cells: clearing writes 0 and shows the error', () => {
    const d = columns()('diameter');
    const cleared = d.set!(shell, null);
    expect(cleared.diameter).toBe(0);
    expect(validateCell(d, cleared, [])).toBe('Must be more than 0.');
    // Typed units go through the kernel's parser: 8 in = 203.2 mm.
    expect(parseCell(d, '8 in', shell)).toEqual({ ok: true, value: 203.2 });
  });

  it('kernel diagnostics on an element field show on that cell', () => {
    const kernel = elementDiagnostics(
      [
        {
          severity: 'error',
          code: 'geometry.invalid',
          message: 'crown radius 800 is smaller than D/2 = 900.',
          path: 'body.elements.0.crownRadius',
        },
        {
          severity: 'warning',
          code: 'element.unsupported',
          message: 'no rule',
          path: 'body.elements.1.type',
        },
        { severity: 'info', code: 'x', message: 'ignored', path: 'body.elements.1.length' },
        { severity: 'error', code: 'geometry.stack-invalid', message: 'stack', path: 'body.elements.1' },
      ],
      [head, shell],
    );
    expect(kernel.get('e1')?.get('crownRadius')).toBe('crown radius 800 is smaller than D/2 = 900.');
    // First message per field wins; a path without a field lands on the type cell.
    expect(kernel.get('e2')?.get('type')).toBe('no rule');
    expect(kernel.get('e2')?.has('length')).toBe(false);
    const col = columns({ kernel })('crownRadius');
    expect(validateCell(col, { ...head, type: 'head-tori', crownRadius: 800 }, [])).toBe(
      'crown radius 800 is smaller than D/2 = 900.',
    );
  });

  it('material: empty shows the usual material; picking a grade sets it, clearing removes it', () => {
    const m = columns()('material');
    expect(formatCell(m, head)).toBe('SA-516 Gr.70 (usual)');
    expect(parseCell(m, 'CS', head)).toEqual({ ok: true, value: 'sa-516-70' });
    const set = m.set!(head, 'sa-240-316-316l');
    expect(set.materialSpecId).toBe('sa-240-316-316l');
    expect(formatCell(m, set)).toBe('SA-240 316/316L');
    expect(m.set!(set, null)).not.toHaveProperty('materialSpecId');
  });

  it('position cells read the kernel layout; weight cells the evaluated line with its basis', () => {
    // Layout (core): 2:1 head ID 1800 t 10 → −460 … 50; shell 50 … 6050.
    const line = { id: 'e2:element', finishedKg: 2678.04, basis: 'cylinder …' } as EvaluatedLine;
    const col = columns({ lines: new Map([['e2', line]]) });
    expect(formatCell(col('from'), head)).toBe('-460');
    expect(formatCell(col('to'), shell)).toBe('6050');
    expect(col('from').basis!(shell)).toBe('Shell: 50 … 6050 mm from the first tangent line');
    expect(formatCell(col('weight'), shell)).toBe('2678');
    expect(col('weight').basis!(shell)).toBe('cylinder …');
    expect(formatCell(col('weight'), head)).toBe('—');
  });
});

describe('addElement (the "Add element" picker, ADR-0098)', () => {
  const stack: Element[] = [
    { ...head, id: 'h1' },
    { ...shell, id: 's1' },
    { ...head, id: 'h2' },
  ];
  const order = (els: readonly Element[]) => els.map((e) => e.type);

  it('puts a cone and a shell between the heads, sized like the nearest shell', () => {
    const cone = addElement(stack, 'cone', 'n1');
    expect(order(cone.elements)).toEqual(['head-ellip', 'shell', 'cone', 'head-ellip']);
    expect(cone.index).toBe(2);
    // Hand check: shell Ø1800 × 10 → cone big end 1800, small end = 1800 (user edits it), length 1000.
    expect(cone.elements[2]).toMatchObject({
      diameter: 1800,
      thickness: 10,
      diameter2: 1800,
      length: NEW_SHELL_LENGTH_MM,
    });
    const again = addElement(cone.elements, 'shell', 'n2');
    expect(order(again.elements)).toEqual(['head-ellip', 'shell', 'cone', 'shell', 'head-ellip']);
  });

  it('puts a skirt first and a head last, and gives a head its straight flange', () => {
    expect(addElement(stack, 'skirt', 'k').index).toBe(0);
    const top = addElement(stack.slice(0, 2), 'head-hemi', 'x');
    expect(top.index).toBe(2);
    expect(top.elements[2]).toMatchObject({ type: 'head-hemi', straightFlange: NEW_HEAD_FLANGE_MM });
    expect(top.elements[2]).not.toHaveProperty('length');
  });

  it('appends to an empty stack or one that does not end in a head, and never offers a sphere shell', () => {
    expect(addElement([], 'shell', 'a')).toMatchObject({ index: 0 });
    expect(addElement([{ ...shell, id: 's' }], 'cone', 'b').index).toBe(1);
    expect(ADDABLE_ELEMENT_TYPES).not.toContain('sphere-shell');
    expect(ADDABLE_ELEMENT_TYPES).toContain('girth-flange');
  });
});
