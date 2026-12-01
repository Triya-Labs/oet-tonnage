// The authoring param lists must match the kernel's primitive formulas (docs/KERNEL.md §1).
import { PRIMITIVE_KINDS, primitiveGeometry, type GeometryContext, type Primitive } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { AUTHORING_KINDS, isLabelParam, isPointParam, kindSpec, paramSpec, startParams } from './kinds';

const CTX: GeometryContext = {
  densityKgM3: 7850,
  resolvePipe: () => ({ od: 60.3, wall: 3.91 }),
  resolveSection: () => ({ kgPerM: 4.5 }),
};

const prim = (kind: Primitive['kind'], params: Primitive['params']): Primitive => ({
  id: 'p',
  kind,
  params,
  qty: 1,
});

describe('kind specs', () => {
  it('cover every kernel primitive kind', () => {
    expect([...AUTHORING_KINDS]).toEqual([...PRIMITIVE_KINDS]);
    for (const kind of PRIMITIVE_KINDS) expect(kindSpec(kind).kind).toBe(kind);
  });

  it.each(PRIMITIVE_KINDS)(
    '%s: the starting params evaluate with no diagnostics and a positive mass',
    (kind) => {
      const g = primitiveGeometry(prim(kind, startParams(kind)), CTX);
      expect(g.diagnostics).toEqual([]);
      expect(g.finishedKg).toBeGreaterThan(0);
    },
  );

  it.each(PRIMITIVE_KINDS)(
    '%s: each required param, when removed, is reported missing on that param',
    (kind) => {
      const spec = kindSpec(kind);
      for (const p of spec.params.filter((x) => x.required)) {
        const params = startParams(kind);
        delete params[p.name];
        const g = primitiveGeometry(prim(kind, params), CTX);
        expect(g.diagnostics.map((d) => d.path)).toContain(`params.${p.name}`);
      }
    },
  );

  it('every starting param is a listed param of its kind', () => {
    for (const kind of PRIMITIVE_KINDS) {
      for (const name of Object.keys(kindSpec(kind).start)) expect(paramSpec(kind, name)).toBeDefined();
    }
  });

  it('labels and point lists are recognised', () => {
    expect(isLabelParam('pipe', 'schedule')).toBe(true);
    expect(isLabelParam('cylinder', 'basis')).toBe(true);
    expect(isLabelParam('plate-rect', 'w')).toBe(false);
    expect(isPointParam('revolve', 'profile')).toBe(true);
    expect(isPointParam('plate-polygon', 'points')).toBe(true);
    expect(isPointParam('extrude', 'L')).toBe(false);
  });

  it('startParams returns a copy', () => {
    const a = startParams('revolve');
    (a['profile'] as [number, number][])[0]![0] = 999;
    expect((startParams('revolve')['profile'] as [number, number][])[0]![0]).toBe(100);
  });
});
