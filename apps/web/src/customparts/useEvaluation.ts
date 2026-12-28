// The weight of the open part on its equipment: the same materials, tables and vessel sizes the equipment is weighed
// with. The kernel computes; this only asks again when something it reads has changed.
import {
  bodyBindings,
  createEvaluationContext,
  evaluatePart,
  type Equipment,
  type EvaluationEnvironment,
  type Part,
  type Primitive,
  type PrimitiveResult,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useMemo } from 'react';

export function useEvaluation(
  part: Part,
  equipment: Equipment,
  materialSpecId: string | undefined,
  doc: ProjectDoc,
  env: EvaluationEnvironment,
) {
  const { body, formDefaultsOverride } = equipment;
  const { settings, scoped } = doc;
  // Of the project only its settings and its own tables and materials are read, so typing does not rebuild them.
  const { datasetOverrides, specs, packs } = scoped;
  const context = useMemo(
    () => createEvaluationContext(doc, env),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings, datasetOverrides, specs, packs, env],
  );
  const bindings = useMemo(() => bodyBindings(body), [body]);
  const evaluation = useMemo(
    () =>
      evaluatePart(
        context,
        part,
        { qty: 1, ...(materialSpecId ? { materialSpecId } : {}) },
        { bindings, formDefaults: formDefaultsOverride },
      ),
    [context, part, bindings, materialSpecId, formDefaultsOverride],
  );
  const results = useMemo(() => {
    const map = new Map<string, { primitives: Primitive[]; results: PrimitiveResult[] }>();
    evaluation.expansion.primitives.forEach((p, i) => {
      // `preview:<piece>` or `preview:<piece>:<piece inside it>`.
      const id = p.id.split(':')[1]!;
      const entry = map.get(id) ?? { primitives: [], results: [] };
      entry.primitives.push(p);
      const r = evaluation.primitives[i];
      if (r) entry.results.push(r);
      map.set(id, entry);
    });
    return map;
  }, [evaluation]);
  return { bindings, evaluation, results };
}
