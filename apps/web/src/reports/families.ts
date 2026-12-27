// Material family names for report tables (family id → name, with the user's own materials).
import {
  createDatasetResolver,
  tankSketchStairRules,
  type ProjectDoc,
  type TankSketchStairRules,
} from '@oet/tonnage-core';
import { loadEnvironment } from '../datasets/environment';
import { materialsInUse } from '../library/available';
import { useEvaluationStore } from '../store/evaluation';

/** Material family id → name, the user's own families included (report tables print family names). */
export async function familyNames(project?: ProjectDoc): Promise<Record<string, string>> {
  const env = useEvaluationStore.getState().env ?? (await loadEnvironment()).env;
  const names: Record<string, string> = {};
  for (const f of materialsInUse(env, project?.scoped).families) names[f.id] = f.name;
  return names;
}

/** `rules.tank` stair rows for a tank report's elevation (the stairway's turns), from the loaded datasets. */
export async function stairRules(): Promise<TankSketchStairRules | undefined> {
  const { env } = await loadEnvironment();
  return env.datasets ? tankSketchStairRules(createDatasetResolver(env.datasets)) : undefined;
}
