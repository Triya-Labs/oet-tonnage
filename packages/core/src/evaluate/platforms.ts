// Platforms builder (docs/KERNEL.md §5, §16.7, ADR-0027, PRD §8.8): per platform a ring-sector of grating
// around the shell, the handrail along its outer arc, an optional ladder with cage, and platform clips as a
// part instance. Rates come from the item or a preset row (grating kg/m², handrail kg/m), which travels with
// its provenance. Lengths mm, areas m², masses kg.
import { fmtDim, fmtSig } from '../geometry/format';
import type { Equipment, PlatformItem } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../model/lines';
import type { DatasetResolver } from '../datasets/resolve';
import type { Builder, BuiltItem } from './builders';
import { hostElement, presetNumber } from './internals';
import { tankShellOdAtMm } from './tank/courses';
import { tankLayerCovers } from './tank/hosting';

/** Gap between the shell (or its insulation) and the platform's inner edge when the item gives none, mm. */
export const DEFAULT_PLATFORM_CLEARANCE_MM = 50;
/** `preset.handrail` row used when the item gives no handrail rate (oet-datasets 1.0.0 has this one row). */
export const DEFAULT_HANDRAIL_PRESET = 'PIPE RAILING 1-1/2 SCH 40';
/** `preset.ladder` rows (oet-datasets, D1): ladder kg/m of height, and the safety cage kg/m of caged height. */
export const DEFAULT_LADDER_PRESET = 'STEEL FIXED LADDER';
export const DEFAULT_CAGE_PRESET = 'STEEL LADDER CAGE';

/** A ladder: height mm, kg/m (none → `preset.ladder` default), cage kg/m or `cage: true` (→ preset cage). */
export interface LadderSpec {
  height: number;
  kgPerM?: number | undefined;
  cageKgPerM?: number | undefined;
  cage?: boolean | undefined;
}

/** An entered rate, else a preset row's column (its provenance kept; a miss → its diagnostic on `path`). */
export function rateOrPreset(
  entered: number | undefined,
  datasets: DatasetResolver,
  preset: { group: string; key: string; column: string },
  where: { sourceId: string; path: string },
  diagnostics: Diagnostic[],
): { value: number; provenance?: Provenance } | undefined {
  if (entered !== undefined) return { value: entered };
  const r = presetNumber(datasets, preset.group, preset.key, preset.column);
  if (r.ok) return { value: r.value, provenance: r.provenance };
  diagnostics.push({ ...r.diagnostic, sourceId: where.sourceId, path: where.path });
  return undefined;
}

/**
 * Ladder and cage primitives (KERNEL §5, §7.4, ADR-0027, ADR-0070): `<lineId>:ladder` `fixed(H × kg/m)`, kg/m =
 * `kgPerM` ?? `preset('ladder', DEFAULT_LADDER_PRESET).kgPerM`; `<lineId>:cage` `fixed(H × cage kg/m)` when
 * `cageKgPerM` > 0, or `cage: true` with `preset('ladder', DEFAULT_CAGE_PRESET).kgPerM`. H mm, kg/m, kg.
 */
export function ladderPrimitives(
  lineId: string,
  ladder: LadderSpec,
  datasets: DatasetResolver,
  where: { sourceId: string; path: string },
): { primitives: Primitive[]; provenance: Record<string, Provenance[]>; diagnostics: Diagnostic[] } {
  const primitives: Primitive[] = [];
  const provenance: Record<string, Provenance[]> = {};
  const diagnostics: Diagnostic[] = [];
  const hM = ladder.height / 1000;
  const preset = (key: string) => ({ group: 'ladder', key, column: 'kgPerM' });
  const rail = rateOrPreset(
    ladder.kgPerM,
    datasets,
    preset(DEFAULT_LADDER_PRESET),
    { sourceId: where.sourceId, path: `${where.path}.kgPerM` },
    diagnostics,
  );
  if (rail) {
    primitives.push({
      id: `${lineId}:ladder`,
      kind: 'fixed',
      params: { kg: hM * rail.value },
      qty: 1,
      note: `ladder ${fmtSig(hM)} m × ${fmtSig(rail.value)} kg/m`,
    });
    if (rail.provenance) provenance[`${lineId}:ladder`] = [rail.provenance];
  }
  const wantsCage = ladder.cageKgPerM !== undefined ? ladder.cageKgPerM > 0 : ladder.cage === true;
  if (wantsCage) {
    const cage = rateOrPreset(
      ladder.cageKgPerM,
      datasets,
      preset(DEFAULT_CAGE_PRESET),
      { sourceId: where.sourceId, path: `${where.path}.cageKgPerM` },
      diagnostics,
    );
    if (cage) {
      primitives.push({
        id: `${lineId}:cage`,
        kind: 'fixed',
        params: { kg: hM * cage.value },
        qty: 1,
        note: `cage ${fmtSig(hM)} m × ${fmtSig(cage.value)} kg/m`,
      });
      if (cage.provenance) provenance[`${lineId}:cage`] = [cage.provenance];
    }
  }
  return { primitives, provenance, diagnostics };
}

/** Element types an insulation layer covers when it names no elements (KERNEL §16.6). */
const NOT_BY_DEFAULT = new Set(['skirt', 'girth-flange']);

/** Σ thickness of the insulation layers covering an element, mm (the platform clears the insulation). */
export function insulationThicknessOn(equipment: Equipment, elementId: string, elementType: string): number {
  let t = 0;
  for (const layer of equipment.insulation) {
    const covers =
      layer.elementIds.length > 0 ? layer.elementIds.includes(elementId) : !NOT_BY_DEFAULT.has(elementType);
    if (covers) t += layer.thickness;
  }
  return t;
}

/**
 * Σ insulation thickness on a tank shell, mm: the layers whose `tankSurfaces` (?? shell and roof) include the shell
 * (ADR-0076; a tank body has no elements, so element ids do not matter).
 */
export function tankInsulationThickness(equipment: Equipment): number {
  let t = 0;
  for (const layer of equipment.insulation) if (tankLayerCovers(layer, 'shell')) t += layer.thickness;
  return t;
}

/**
 * The shell a platform stands off: a tank's course at the platform's elevation (`tankShellOdAtMm`, ADR-0070),
 * else the first shell element of a vessel or exchanger (`hostElement`; none → `platform.shell-missing`).
 * OD, insulation thickness on it, mm.
 */
function platformHost(
  equipment: Equipment,
  p: PlatformItem,
  i: number,
  diagnostics: Diagnostic[],
): { od: number; tIns: number; elementId?: string } | undefined {
  const body = equipment.body;
  if (body.kind === 'tank')
    return { od: tankShellOdAtMm(body, p.elevation), tIns: tankInsulationThickness(equipment) };
  const host = hostElement(
    equipment,
    undefined,
    { sourceId: p.id, path: `platforms.${i}`, what: `Platform ${i + 1}`, code: 'platform.shell-missing' },
    diagnostics,
  );
  if (!host) return undefined;
  return {
    od: host.od,
    tIns: insulationThicknessOn(equipment, host.element.id, host.element.type),
    elementId: host.element.id,
  };
}

/**
 * Platforms builder (KERNEL §5, §16.7). Per platform, on the first shell of the body (a tank: the course at the
 * platform's elevation, ADR-0070):
 * - D_in = shell OD + 2 · insulation thickness on that shell + 2 · clearance (default 50 mm);
 *   D_out = D_in + 2 · width;
 * - line `<itemId>:platform`, category `platform`:
 *   `:grating` `area((span/360) · π/4 · (D_out² − D_in²), preset('platform', presetId).kgPerM2)`;
 *   `:handrail` `fixed((span/360) · π · D_out × kg/m)`, kg/m = `handrailKgPerM` ?? `preset('handrail',
 *   DEFAULT_HANDRAIL_PRESET).kgPerM` (0 → none); `:ladder` `fixed(height × kg/m)`, `:cage`
 *   `fixed(height × cage kg/m)`;
 * - `clips`: part instance, line `<itemId>:clips` (its category is the part's, `welded-external` for
 *   `builtin.clip`).
 * The elevation places the platform for the sketch; it does not change its weight.
 */
export const platformsBuilder: Builder = ({ equipment, datasets }) => {
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  equipment.platforms.forEach((p, i) => {
    const path = `platforms.${i}`;
    const host = platformHost(equipment, p, i, diagnostics);
    if (host) {
      const clearance = p.clearance ?? DEFAULT_PLATFORM_CLEARANCE_MM;
      const dIn = host.od + 2 * host.tIns + 2 * clearance;
      const dOut = dIn + 2 * p.width;
      const frac = p.spanDeg / 360;
      const id = `${p.id}:platform`;
      const primitives: Primitive[] = [];
      const provenance: Record<string, Provenance[]> = {};
      const sector = `${fmtSig(p.spanDeg)}°/360 × π/4 × (${fmtDim(dOut)}² − ${fmtDim(dIn)}²)`;

      const grating = presetNumber(datasets, 'platform', p.presetId, 'kgPerM2');
      if (grating.ok) {
        primitives.push({
          id: `${id}:grating`,
          kind: 'area',
          params: {
            areaM2: frac * (Math.PI / 4) * ((dOut / 1000) ** 2 - (dIn / 1000) ** 2),
            kgPerM2: grating.value,
          },
          qty: 1,
          note: `grating ${sector}`,
        });
        provenance[`${id}:grating`] = [grating.provenance];
      } else diagnostics.push({ ...grating.diagnostic, sourceId: p.id, path: `${path}.presetId` });

      let rail: { value: number; provenance?: Provenance } | undefined;
      if (p.handrailKgPerM !== undefined) rail = { value: p.handrailKgPerM };
      else {
        const r = presetNumber(datasets, 'handrail', DEFAULT_HANDRAIL_PRESET, 'kgPerM');
        if (r.ok) rail = { value: r.value, provenance: r.provenance };
        else diagnostics.push({ ...r.diagnostic, sourceId: p.id, path: `${path}.handrailKgPerM` });
      }
      if (rail && rail.value > 0) {
        const L = frac * Math.PI * dOut;
        primitives.push({
          id: `${id}:handrail`,
          kind: 'fixed',
          params: { kg: (L / 1000) * rail.value },
          qty: 1,
          note: `handrail ${fmtSig(p.spanDeg)}°/360 × π × ${fmtDim(dOut)} = ${fmtSig(L / 1000)} m × ${fmtSig(rail.value)} kg/m`,
        });
        if (rail.provenance) provenance[`${id}:handrail`] = [rail.provenance];
      }
      if (p.ladder) {
        const out = ladderPrimitives(id, p.ladder, datasets, { sourceId: p.id, path: `${path}.ladder` });
        primitives.push(...out.primitives);
        Object.assign(provenance, out.provenance);
        diagnostics.push(...out.diagnostics);
      }
      if (primitives.length > 0) {
        const line: LineItem = {
          id,
          source: 'platforms',
          sourceId: p.id,
          label: `Platform EL ${fmtDim(p.elevation)}, ${fmtSig(p.spanDeg)}° × ${fmtDim(p.width)} mm`,
          category: 'platform',
          primitives,
          flags: {},
        };
        items.push({
          line,
          provenance,
          ...(host.elementId === undefined ? {} : { elementId: host.elementId }),
        });
      }
    }
    if (p.clips) {
      items.push({
        part: {
          instance: p.clips,
          id: `${p.id}:clips`,
          source: 'platforms',
          sourceId: p.id,
          path: `${path}.clips`,
          label: `Platform clips (platform ${i + 1})`,
        },
        elementId: p.clips.elementId ?? host?.elementId,
      });
    }
  });
  return { items, diagnostics };
};
