// Material family names for report tables (family id → name from the `materials` dataset).
import {
  createDatasetResolver,
  materialCatalogFromDataset,
  tankSketchStairRules,
  type TankSketchStairRules,
} from '@oet/tonnage-core';
import { loadEnvironment } from '../datasets/environment';

/** Material family id → name from the `materials` dataset (report tables print family names). */
export async function familyNames(): Promise<Record<string, string>> {
  const { env } = await loadEnvironment();
  if (!env.datasets) return {};
  const names: Record<string, string> = {};
  for (const f of materialCatalogFromDataset(env.datasets).catalog.families) names[f.id] = f.name;
  return names;
}

/** `rules.tank` stair rows for a tank report's elevation (the stairway's turns), from the loaded datasets. */
export async function stairRules(): Promise<TankSketchStairRules | undefined> {
  const { env } = await loadEnvironment();
  return env.datasets ? tankSketchStairRules(createDatasetResolver(env.datasets)) : undefined;
}
