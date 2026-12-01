// Project evaluation and roll-up (docs/KERNEL.md §16.5, ARCHITECTURE §3, PRD §7 soft items, §19 summary).
import type { EquipmentResult, Diagnostic, WeightTriple } from '../model/lines';
import type { ProjectDoc } from '../model/project';
import { BUCKETS, type Bucket, type Maturity } from '../model/scalars';
import {
  createEvaluationContext,
  evaluateEquipment,
  zeroWeights,
  type EquipmentEvaluation,
  type EvaluationEnvironment,
} from './equipment';

/** Equipment at datasheet or preliminary maturity, for the project summary's soft-items list (PRD §7). */
export interface SoftItem {
  equipmentId: string;
  tag: string;
  maturity: Maturity;
  qty: number;
  /** Fabrication total (modelled + allowance) × qty, kg. */
  fabricationKg: number;
}

export interface ProjectResult {
  projectId: string;
  /** One evaluation per equipment, in project order; weights per unit. */
  equipment: EquipmentEvaluation[];
  /** Σ equipment weights × qty, kg. */
  totals: Record<Bucket, WeightTriple>;
  /** Σ weights × qty per sub-category, in sub-category `order`; unknown sub-category ids follow, in first-use order. */
  subCategories: { subCategoryId: string; weights: Record<Bucket, WeightTriple> }[];
  /** Datasheet/preliminary equipment, heaviest fabrication total × qty first (ties keep project order). */
  softItems: SoftItem[];
  /** Project-level diagnostics (libraries, packs, dataset overrides, unknown sub-categories). */
  diagnostics: Diagnostic[];
}

function addScaled(into: Record<Bucket, WeightTriple>, w: EquipmentResult['weights'], qty: number): void {
  for (const b of BUCKETS) {
    const t = w[b];
    if (!t) continue;
    into[b].modelled += t.modelled * qty;
    into[b].allowance += t.allowance * qty;
    into[b].total += t.total * qty;
  }
}

/**
 * Evaluate every equipment of a project (KERNEL §16.5): libraries are built once, each equipment is evaluated
 * with `evaluateEquipment`, and the roll-up multiplies each by its `qty`. Pure, deterministic; never throws.
 */
export function evaluateProject(project: ProjectDoc, env: EvaluationEnvironment = {}): ProjectResult {
  const ctx = createEvaluationContext(project, env);
  const diagnostics: Diagnostic[] = [...ctx.diagnostics];
  const equipment = project.equipment.map((e) => evaluateEquipment(ctx, e));
  const totals = zeroWeights();
  const groups = new Map<string, Record<Bucket, WeightTriple>>();
  const ordered = project.subCategories
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.order - b.s.order || a.i - b.i);
  for (const { s } of ordered) groups.set(s.id, zeroWeights());
  const soft: (SoftItem & { index: number })[] = [];
  project.equipment.forEach((e, index) => {
    const w = equipment[index]!.result.weights;
    addScaled(totals, w, e.qty);
    let g = groups.get(e.subCategoryId);
    if (!g) {
      g = zeroWeights();
      groups.set(e.subCategoryId, g);
      diagnostics.push({
        severity: 'warning',
        code: 'evaluate.subcategory-unknown',
        message: `Equipment ${e.tag} is in sub-category ${e.subCategoryId}, which the project does not list.`,
        sourceId: e.id,
        path: 'subCategoryId',
      });
    }
    addScaled(g, w, e.qty);
    if (e.maturity === 'datasheet' || e.maturity === 'preliminary') {
      soft.push({
        equipmentId: e.id,
        tag: e.tag,
        maturity: e.maturity,
        qty: e.qty,
        fabricationKg: (w.fabrication?.total ?? 0) * e.qty,
        index,
      });
    }
  });
  soft.sort((a, b) => b.fabricationKg - a.fabricationKg || a.index - b.index);
  return {
    projectId: project.id,
    equipment,
    totals,
    subCategories: [...groups].map(([subCategoryId, weights]) => ({ subCategoryId, weights })),
    softItems: soft.map(({ index: _index, ...s }) => s),
    diagnostics,
  };
}
