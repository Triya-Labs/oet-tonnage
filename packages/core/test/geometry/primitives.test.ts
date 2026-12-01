// Per-kind fixtures for every KERNEL §1 primitive (docs/TESTING.md §3). Expected values are derived by hand
// in test/fixtures/primitives/*.ts; this file only runs them.
import { describe, expect, it } from 'vitest';
import { PRIMITIVE_KINDS, primitiveGeometry, type GeometryContext, type Primitive } from '../../src/index';
import { PRIMITIVE_FIXTURES, type PrimitiveFixture } from '../fixtures/primitives/index';

/** Relative tolerance: fixtures are exact closed forms or carry ≥ 11 significant digits. */
function expectClose(actual: number | undefined, expected: number, label: string): void {
  expect(actual, label).toBeTypeOf('number');
  const scale = Math.max(1, Math.abs(expected));
  expect(Math.abs((actual as number) - expected) / scale, `${label}: ${actual} vs ${expected}`).toBeLessThan(
    1e-9,
  );
}

function toPrimitive(f: PrimitiveFixture, i: number): Primitive {
  return { id: `${f.kind}-${i}`, kind: f.kind, params: f.params, qty: f.qty ?? 1 };
}

function toContext(f: PrimitiveFixture): GeometryContext {
  return {
    densityKgM3: f.density,
    resolvePipe: f.pipeRow ? () => ({ ...f.pipeRow!, provenance: { rowId: 'stub' } }) : undefined,
    resolveSection: f.sectionRow ? () => ({ ...f.sectionRow!, provenance: { rowId: 'stub' } }) : undefined,
  };
}

describe('primitive fixtures cover every kind', () => {
  it.each(PRIMITIVE_KINDS)('%s has at least one fixture', (kind) => {
    expect(PRIMITIVE_FIXTURES[kind].length).toBeGreaterThan(0);
  });
});

for (const kind of PRIMITIVE_KINDS) {
  describe(`primitive ${kind}`, () => {
    PRIMITIVE_FIXTURES[kind].forEach((f, i) => {
      it(f.name, () => {
        const r = primitiveGeometry(toPrimitive(f, i), toContext(f));
        expect(r.diagnostics).toEqual([]);
        expect(r.kind).toBe(kind);
        expect(r.primitiveId).toBe(`${kind}-${i}`);
        expect(r.qty).toBe(f.qty ?? 1);
        expectClose(r.finishedKg, f.expected.finishedKg, 'finishedKg');
        expectClose(r.unitKg * r.qty, r.finishedKg, 'unitKg × qty');
        if (f.expected.areaM2 !== undefined) expectClose(r.areaM2, f.expected.areaM2, 'areaM2');
        if (f.expected.solidVolumeM3 !== undefined)
          expectClose(r.solidVolumeM3, f.expected.solidVolumeM3, 'solidVolumeM3');
        if (f.expected.lengthM !== undefined) expectClose(r.lengthM, f.expected.lengthM, 'lengthM');
        if (f.expected.kgPerM !== undefined) expectClose(r.kgPerM, f.expected.kgPerM, 'kgPerM');
        if (f.expected.orderedKg !== undefined) expectClose(r.orderedKg, f.expected.orderedKg, 'orderedKg');
        else expect(r.orderedKg).toBeUndefined();
        if (f.expected.basis !== undefined) expect(r.basis).toBe(f.expected.basis);
        else expect(r.basis.startsWith(`${kind} `)).toBe(true);
      });
    });
  });
}

describe('primitiveGeometry is deterministic and pure', () => {
  it('evaluates every fixture twice to deep-equal results without mutating the input', () => {
    for (const kind of PRIMITIVE_KINDS) {
      PRIMITIVE_FIXTURES[kind].forEach((f, i) => {
        const p = toPrimitive(f, i);
        const before = JSON.stringify(p);
        const a = primitiveGeometry(p, toContext(f));
        const b = primitiveGeometry(p, toContext(f));
        expect(b).toEqual(a);
        expect(JSON.stringify(p)).toBe(before);
      });
    }
  });

  it('passes dataset provenance through for pipe and section', () => {
    const f = PRIMITIVE_FIXTURES.pipe[0]!;
    expect(primitiveGeometry(toPrimitive(f, 0), toContext(f)).provenance).toEqual([{ rowId: 'stub' }]);
    const s = PRIMITIVE_FIXTURES.section[0]!;
    expect(primitiveGeometry(toPrimitive(s, 0), toContext(s)).provenance).toEqual([{ rowId: 'stub' }]);
  });

  it('hands nps and schedule to the pipe resolver as given', () => {
    const calls: unknown[] = [];
    primitiveGeometry(
      { id: 'p', kind: 'pipe', params: { nps: '1-1/2', schedule: 80, L: 1000 }, qty: 1 },
      {
        densityKgM3: 7850,
        resolvePipe: (nps, schedule) => {
          calls.push([nps, schedule]);
          return { od: 50, wall: 5 };
        },
      },
    );
    expect(calls).toEqual([['1-1/2', '80']]);
  });

  it('puts the material spec label into the basis when given', () => {
    const r = primitiveGeometry(
      { id: 'p', kind: 'plate-rect', params: { w: 2000, h: 1000, t: 10 }, qty: 1 },
      { densityKgM3: 7850, specLabel: 'SA-516-70' },
    );
    // KERNEL §11: <kind> <dims> × t <t> mm, <spec>, ρ <ρ> → <kg> kg
    expect(r.basis).toBe('plate-rect 2000 × 1000 × t 10 mm, SA-516-70, ρ 7850 → 157 kg');
  });
});

describe('primitive note', () => {
  it('prefixes the basis of an evaluated primitive', () => {
    const r = primitiveGeometry({ id: 'x', kind: 'fixed', params: { kg: 5 }, qty: 1, note: 'davit' }, {});
    expect(r.basis).toBe('davit: fixed 5 kg');
  });
  it('a primitive that is not evaluated keeps the plain "<kind> not evaluated" basis', () => {
    const r = primitiveGeometry({ id: 'x', kind: 'fixed', params: {}, qty: 1, note: 'davit' }, {});
    expect(r.basis.startsWith('fixed not evaluated')).toBe(true);
  });
});
