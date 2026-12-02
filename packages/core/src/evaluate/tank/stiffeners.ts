// Tank bottom stiffeners (docs/KERNEL.md §7.2, ADR-0068): a square grid of one section under the bottom plate,
// over the tank's inside diameter, as one `welded-external` line. Flat-roof stiffeners use the same
// `sectionGridItem` from the roof builder (M6 item 4).
import type { Diagnostic } from '../../model/lines';
import type { BuilderContext, BuiltItem } from '../builders';
import { sectionGridItem } from './sections';

/** Line id of the bottom stiffener grid: `<equipmentId>:bottom-stiffeners`. */
export function tankBottomStiffenerLineId(equipmentId: string): string {
  return `${equipmentId}:bottom-stiffeners`;
}

/**
 * Bottom stiffener line (KERNEL §7.2): when `body.bottom.stiffeners` is entered, line `<eq>:bottom-stiffeners`
 * (label `Bottom stiffeners`, category `welded-external`) of the grid over the inside diameter (`sectionGridItem`).
 */
export function bottomStiffenerItems(ctx: Pick<BuilderContext, 'equipment'>): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const { equipment } = ctx;
  const body = equipment.body;
  if (body.kind !== 'tank' || body.bottom.stiffeners === undefined) return { items: [], diagnostics: [] };
  const out = sectionGridItem({
    id: tankBottomStiffenerLineId(equipment.id),
    label: 'Bottom stiffeners',
    sourceId: equipment.id,
    category: 'welded-external',
    grid: body.bottom.stiffeners,
    diameterMm: body.diameter,
    extent: 'inside diameter',
    path: 'body.bottom.stiffeners',
  });
  return { items: out.item ? [out.item] : [], diagnostics: out.diagnostics };
}
