// ADR-0104 / M8 R5 acceptance: over every sketch of the sample project (vessels, columns, reactor, exchangers, tank,
// …) no two labels overlap, none is dropped, and nothing of the drafting layer lies outside the view.
import { bodyLayout, elementDiameters, tankSketch, type Equipment } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { loadBaseEnvironment } from '../datasets/environment';
import { createSampleProject } from '../sample/sample';
import { dimBounds, labelBoxes, overlaps, vesselDraft } from './draft';
import { sketchFittings } from './fittings';
import { sketchGeometry } from './geometry';
import { tankDraft, tankSketchView } from './tankGeometry';

let n = 0;
const newId = () => `0190a1b2-2222-7000-8000-${(++n).toString(16).padStart(12, '0')}`;

async function sample() {
  const { env } = await loadBaseEnvironment();
  const versions = new Map((env.parts?.builtin ?? []).map((p) => [p.id, p.version]));
  return createSampleProject({
    newId,
    now: '2026-12-02T10:00:00.000Z',
    partVersion: (id) => versions.get(id),
  });
}

const text = (kind: string, v: number) => `${kind} ${Math.round(v)} mm`;

function noOverlap(boxes: ReturnType<typeof labelBoxes>) {
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++)
      expect(overlaps(boxes[i]!, boxes[j]!), `labels ${i} and ${j} overlap`).toBe(false);
}

describe('the sample project sketches', () => {
  it('every vessel and exchanger sketch has non-overlapping labels, none dropped, all inside the view', async () => {
    const doc = await sample();
    const stacks = doc.equipment.filter(
      (e): e is Equipment & { body: { kind: 'vessel' | 'exchanger' } } =>
        e.body.kind === 'vessel' || e.body.kind === 'exchanger',
    );
    expect(stacks.length).toBeGreaterThanOrEqual(5);
    let balloons = 0;
    for (const eq of stacks) {
      const body = eq.body as Extract<Equipment['body'], { kind: 'vessel' | 'exchanger' }>;
      if (body.elements.length === 0) continue;
      const layout = bodyLayout(body, { plateSeriesMm: doc.settings.plateSeriesMm });
      const fittings = sketchFittings(layout, {
        nozzles: eq.nozzles,
        supports: eq.supports,
        projectionTable: eq.settingsOverride?.projectionTable ?? doc.settings.projectionTable ?? [],
        defaultElementId: body.elements.find((e) => e.type === 'shell')?.id,
      });
      const ids = body.elements.filter((e) => e.type === 'shell').map((e) => elementDiameters(e).id);
      const draft = vesselDraft({
        layout,
        fittings,
        insideDiameterMm: ids.length ? Math.max(...ids) : undefined,
        text,
      });
      expect(
        draft.balloons.filter((b) => b.hidden),
        `${eq.tag}: dropped balloons`,
      ).toEqual([]);
      balloons += draft.balloons.length;
      noOverlap(labelBoxes(draft));
      // The view holds the whole layer (the geometry adds a margin on top).
      const [x, y, w, h] = sketchGeometry(layout, draft.bounds).viewBox.split(' ').map(Number);
      for (const d of draft.dims) {
        const b = dimBounds(d);
        expect(b.minX).toBeGreaterThanOrEqual(x! - 1);
        expect(b.maxX).toBeLessThanOrEqual(x! + w! + 1);
        expect(b.minY).toBeGreaterThanOrEqual(y! - 1);
        expect(b.maxY).toBeLessThanOrEqual(y! + h! + 1);
      }
    }
    expect(balloons).toBeGreaterThan(0);
  });

  it('every tank sketch has dimensions that do not overlap each other or the drawing', async () => {
    const doc = await sample();
    const tanks = doc.equipment.filter((e) => e.body.kind === 'tank');
    expect(tanks.length).toBeGreaterThanOrEqual(1);
    for (const eq of tanks) {
      const body = eq.body as Extract<Equipment['body'], { kind: 'tank' }>;
      const sketch = tankSketch(body, {});
      const draft = tankDraft(sketch, body.diameter, text);
      expect(draft.dims.map((d) => d.kind)).toEqual(['shell', 'overall', 'diameter']);
      noOverlap(draft.dims.map((d) => d.box));
      const view = tankSketchView(eq.id, sketch, draft.bounds);
      const [x, y, w, h] = view.viewBox.split(' ').map(Number);
      expect(draft.bounds.minX).toBeGreaterThanOrEqual(x!);
      expect(draft.bounds.maxX).toBeLessThanOrEqual(x! + w!);
      expect(draft.bounds.minY).toBeGreaterThanOrEqual(y!);
      expect(draft.bounds.maxY).toBeLessThanOrEqual(y! + h!);
    }
  });
});
