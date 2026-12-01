// Exchanger tubes and tubesheets (docs/KERNEL.md §6.5, ADR-0059, PRD §9.3/§9.4): the tube count (§6.2, datasheet
// wins) → one tubes line (straight, or U-tube legs + bends from the layout) and one line per tubesheet,
// plate-circle(OD, t) − holes × plate-circle(tube OD + hole clearance, t), with optional cladding on the net face.
// The builder emits primitives; geometry/ weighs them with the material evaluate/ resolves. Lengths mm, areas m².
import type { DatasetResolver } from '../datasets/resolve';
import { fmtDim, fmtSig } from '../geometry/format';
import type { Element, Equipment, ExchangerBody } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../model/lines';
import type { BuiltItem } from '../evaluate/builders';
import { exchangerTubeCount, type ExchangerTubeCount, type TubeCountOptions } from './count';
import { exchangerTubeDims } from './hardware';
import { DEFAULT_TUBE_LAYOUT, tubeLanes, type TubeLayoutDeg } from './layout';

/** Tubesheet settings not on the persisted body (KERNEL §6.5). */
export const DEFAULT_TUBESHEET = {
  /** Hole diameter = tube OD + this, mm (KERNEL §6: tube OD + 0.4 mm). */
  holeClearanceMm: 0.4,
} as const;

/** The tubes as weighed, for the side volumes (KERNEL §6.6). Lengths mm, per tube. */
export interface ExchangerTubeGeometry {
  count: number;
  odMm: number;
  wallMm: number;
  /** Straight length per tube: L (straight tubes) or 2·L (U-tube legs). */
  straightMm: number;
  /** U-bend centre-line length per tube π·R̄; 0 for straight tubes or an unknown bend. */
  bendMm: number;
  /** Tube ends per tube that pass through tubesheets: 1 straight (through each sheet), 2 U-tubes. */
  legs: 1 | 2;
}

export interface TubeBundleOptions extends TubeCountOptions {
  /** Tubesheet hole diameter minus tube OD, mm. Default `DEFAULT_TUBESHEET.holeClearanceMm`. */
  holeClearanceMm?: number;
}

/** The tubes line id of an exchanger: `<eq>:tubes`. */
export function tubeLineId(equipmentId: string): string {
  return `${equipmentId}:tubes`;
}

/** The line id of tubesheet `index` (0-based, as `body.tubesheets.<index>`): `<eq>:tubesheet-<index>`. */
export function tubesheetLineId(equipmentId: string, index: number): string {
  return `${equipmentId}:tubesheet-${index}`;
}

/**
 * Mean U-bend radius, mm, of tube centres spread evenly over the circle segment a ≤ y ≤ Rc (weight = chord
 * 2√(Rc² − y²)), KERNEL §6.5: R̄ = (2/3)(Rc² − a²)^{3/2} / (Rc²·(π/2 − asin(a/Rc)) − a·√(Rc² − a²)). Used for the
 * bends when the count comes from the area formula (no layout). a = 0 → 4Rc/(3π); a ≥ Rc → a.
 */
export function uTubeMeanBendRadiusMm(rcMm: number, aMm: number): number {
  if (!(aMm < rcMm)) return aMm;
  const a = Math.max(0, aMm);
  const s = Math.sqrt(rcMm * rcMm - a * a);
  const num = (2 / 3) * s * s * s;
  const den = rcMm * rcMm * (Math.PI / 2 - Math.asin(a / rcMm)) - a * s;
  return den > 0 ? num / den : a;
}

const spec = (id: string | undefined) => (id === undefined ? {} : { materialSpecId: id });

const TUBESHEET_NAMES = { fixed: 'Fixed', stationary: 'Stationary', floating: 'Floating' } as const;

/** Outside diameter of the first shell element, and its inside diameter, mm. */
function firstShell(elements: readonly Element[]): { id: number; od: number } | undefined {
  const s = elements.find((e) => e.type === 'shell');
  if (!s) return undefined;
  const id = s.diameterBasis === 'ID' ? s.diameter : s.diameter - 2 * s.thickness;
  return { id, od: id + 2 * s.thickness };
}

/** Mean bend radius of the estimate: the layout's, or the closed form on the bend lane when the formula was used. */
function meanBendRadius(body: ExchangerBody, tc: ExchangerTubeCount, options: TubeCountOptions): number {
  if (tc.layout?.uTube) return tc.layout.uTube.meanBendRadiusMm;
  const t = body.tubes;
  const lanes = tubeLanes({
    otlMm: tc.otl.otlMm,
    tubeOdMm: t.od,
    pitchMm: t.pitch,
    layoutDeg: t.layoutDeg as TubeLayoutDeg,
    passes: t.passes,
    uTube: true,
    laneWidthMm: options.laneWidthMm ?? DEFAULT_TUBE_LAYOUT.laneWidthMm,
    ...(options.minBendRadiusMm === undefined ? {} : { minBendRadiusMm: options.minBendRadiusMm }),
  });
  const a = lanes.find((l) => l.role === 'u-bend')?.halfWidthMm ?? 0;
  return uTubeMeanBendRadiusMm((tc.otl.otlMm - t.od) / 2, a);
}

/**
 * Tubes and tubesheets of an exchanger (KERNEL §6.5, ADR-0059), all lines sourced `elements` from the equipment,
 * category `pressure`:
 * - Count: `exchangerTubeCount` (§6.2; `tubes.count` wins). When it fails (no OTL row, bad layout input) and a
 *   datasheet count is entered, that count is used and the failure becomes a warning; without one it stays an
 *   error and there is no tubes line.
 * - `<eq>:tubes`, tube form in `tubes.materialSpecId`, OD/wall from `exchangerTubeDims` (BWG → tube.tema row):
 *   straight `:tubes` = tube(OD, wall, L) × N; U-tubes `:legs` = tube(OD, wall, 2·L) × N and `:bends` =
 *   tube(OD, wall, π·R̄) × N, R̄ the layout's mean bend radius (formula path: `uTubeMeanBendRadiusMm`). U-tubes
 *   without a layout (count failed) → `exchanger.u-bend-unknown` (error), legs only.
 * - `<eq>:tubesheet-<i>` per entered tubesheet: `:plate` plate-circle(OD, t) and `:holes` plate-circle(tube OD
 *   + hole clearance, t) × −holes (holes = N, 2·N for U-tubes), plate form in the tubesheet's material. OD not
 *   entered → shell OD (fixed, stationary) or shell ID (floating), info `exchanger.tubesheet-od-default`; OD
 *   below the OTL → `exchanger.tubesheet-od-small` (warning); no count → no holes,
 *   `exchanger.tubesheet-holes-missing` (warning). `:cladding` on the net face A = π/4·(OD² − holes·d²) as a
 *   lining layer: kg/m² → area(A, kg/m²); t + density → area(A, t·ρ); t + material → solid volume(A·t);
 *   else `exchanger.cladding-rate-missing` (error, no cladding).
 * Returns the tube count it used (`tubeCount`, when the estimate succeeded) so the baffles (§6.4) reuse the layout,
 * and the tubes as weighed (`tubes`) for the side volumes (§6.6).
 */
export function tubeBundleItems(
  ctx: { equipment: Equipment; datasets: DatasetResolver },
  options: TubeBundleOptions = {},
): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
  tubeCount?: ExchangerTubeCount;
  tubes?: ExchangerTubeGeometry;
} {
  const { equipment, datasets } = ctx;
  const body = equipment.body;
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  if (body.kind !== 'exchanger') return { items, diagnostics };
  const eq = equipment.id;
  const t = body.tubes;
  const lineOf = (id: string, label: string, primitives: Primitive[]): LineItem => ({
    id,
    source: 'elements',
    sourceId: eq,
    label,
    category: 'pressure',
    primitives,
    flags: {},
  });

  // ── Count ──
  const tcr = exchangerTubeCount(datasets, body, options);
  let count: number | undefined;
  let countNote = '';
  let tc: ExchangerTubeCount | undefined;
  if (tcr.ok) {
    tc = tcr.value;
    count = tc.count;
    countNote = tc.note;
    diagnostics.push(...tc.diagnostics.map((d) => ({ ...d, sourceId: eq })));
  } else if (t.count !== undefined) {
    count = t.count;
    countNote = `${t.count} ${t.uTube ? 'U-tubes' : 'tubes'} from the datasheet (no layout estimate)`;
    diagnostics.push({
      ...tcr.diagnostic,
      severity: 'warning',
      message: `${tcr.diagnostic.message} The datasheet tube count is used; no layout estimate.`,
      sourceId: eq,
    });
  } else {
    diagnostics.push({ ...tcr.diagnostic, sourceId: eq });
  }
  const source = tc?.source ?? (t.count !== undefined ? 'datasheet' : 'estimated');
  const holes = count === undefined ? undefined : t.uTube ? 2 * count : count;

  // ── Tubes ──
  let geometry: ExchangerTubeGeometry | undefined;
  if (count !== undefined && count > 0) {
    const id = tubeLineId(eq);
    const dims = exchangerTubeDims(datasets, t);
    if (!dims.ok) {
      diagnostics.push({ ...dims.diagnostic, sourceId: eq });
    } else {
      const { odMm, wallMm } = dims.value;
      const size = `${fmtDim(odMm)} × ${fmtDim(wallMm)}`;
      const tubeSpec = spec(t.materialSpecId);
      const primitives: Primitive[] = [];
      const provenance: Record<string, Provenance[]> = {};
      const prov = (pid: string) => {
        if (dims.value.provenance) provenance[pid] = [dims.value.provenance];
      };
      if (!t.uTube) {
        const pid = `${id}:tubes`;
        primitives.push({
          id: pid,
          kind: 'tube',
          params: { od: odMm, wall: wallMm, L: t.length },
          qty: count,
          form: 'tube',
          ...tubeSpec,
          note: `${countNote}; tube ${size}, ${fmtDim(t.length)} long`,
        });
        prov(pid);
        geometry = { count, odMm, wallMm, straightMm: t.length, bendMm: 0, legs: 1 };
      } else {
        const legs = `${id}:legs`;
        primitives.push({
          id: legs,
          kind: 'tube',
          params: { od: odMm, wall: wallMm, L: 2 * t.length },
          qty: count,
          form: 'tube',
          ...tubeSpec,
          note: `${countNote}; U-tube ${size}, legs 2 × ${fmtDim(t.length)}`,
        });
        prov(legs);
        geometry = { count, odMm, wallMm, straightMm: 2 * t.length, bendMm: 0, legs: 2 };
        if (tc) {
          const r = meanBendRadius(body, tc, options);
          geometry.bendMm = Math.PI * r;
          const bends = `${id}:bends`;
          primitives.push({
            id: bends,
            kind: 'tube',
            params: { od: odMm, wall: wallMm, L: Math.PI * r },
            qty: count,
            form: 'tube',
            ...tubeSpec,
            note: `U-bends π × mean R ${fmtDim(r)} = ${fmtDim(Math.PI * r)} long (${tc.layout ? 'layout' : 'segment formula'})`,
          });
          prov(bends);
        } else {
          diagnostics.push({
            severity: 'error',
            code: 'exchanger.u-bend-unknown',
            message:
              'No tube layout, so the U-bend lengths are unknown and not weighed; only the straight legs are.',
            sourceId: eq,
            path: 'body.tubes',
          });
        }
      }
      const line = lineOf(id, `${t.uTube ? 'U-tubes' : 'Tubes'} × ${count} (${source})`, primitives);
      items.push(Object.keys(provenance).length > 0 ? { line, provenance } : { line });
    }
  }

  // ── Tubesheets ──
  const shellDims = firstShell(body.elements);
  const clearance = options.holeClearanceMm ?? DEFAULT_TUBESHEET.holeClearanceMm;
  const holeD = t.od + clearance;
  const byType = new Map<string, number>();
  for (const s of body.tubesheets) byType.set(s.type, (byType.get(s.type) ?? 0) + 1);
  const seen = new Map<string, number>();
  body.tubesheets.forEach((s, i) => {
    const path = `body.tubesheets.${i}`;
    const id = tubesheetLineId(eq, i);
    const k = (seen.get(s.type) ?? 0) + 1;
    seen.set(s.type, k);
    const label = `${TUBESHEET_NAMES[s.type]} tubesheet${(byType.get(s.type) ?? 0) > 1 ? ` ${k}` : ''}`;

    let od = s.od;
    if (od === undefined) {
      if (!shellDims) {
        diagnostics.push({
          severity: 'error',
          code: 'exchanger.tubesheet-od-missing',
          message: `${label}: no OD entered and no shell to take it from; it is not weighed.`,
          sourceId: eq,
          path: `${path}.od`,
        });
        return;
      }
      od = s.type === 'floating' ? shellDims.id : shellDims.od;
      diagnostics.push({
        severity: 'info',
        code: 'exchanger.tubesheet-od-default',
        message: `${label}: OD not entered; ${s.type === 'floating' ? 'shell ID' : 'shell OD'} ${fmtDim(od)} mm is used.`,
        sourceId: eq,
        path: `${path}.od`,
      });
    }
    if (tc && od < tc.otl.otlMm) {
      diagnostics.push({
        severity: 'warning',
        code: 'exchanger.tubesheet-od-small',
        message: `${label}: OD ${fmtDim(od)} mm is smaller than the outer tube limit ${fmtDim(tc.otl.otlMm)} mm.`,
        sourceId: eq,
        path: `${path}.od`,
      });
    }
    const tsSpec = spec(s.materialSpecId);
    const primitives: Primitive[] = [
      {
        id: `${id}:plate`,
        kind: 'plate-circle',
        params: { d: od, t: s.thickness },
        qty: 1,
        form: 'plate',
        ...tsSpec,
        note: `${label.toLowerCase()} Ø${fmtDim(od)} × ${fmtDim(s.thickness)}${s.od === undefined ? ' (OD by default)' : ''}`,
      },
    ];
    if (holes !== undefined && holes > 0) {
      primitives.push({
        id: `${id}:holes`,
        kind: 'plate-circle',
        params: { d: holeD, t: s.thickness },
        qty: -holes,
        form: 'plate',
        ...tsSpec,
        note: `${holes} tube holes Ø${fmtDim(holeD)} (tube OD ${fmtDim(t.od)} + ${fmtDim(clearance)})`,
      });
    } else if (holes === undefined) {
      diagnostics.push({
        severity: 'warning',
        code: 'exchanger.tubesheet-holes-missing',
        message: `${label}: no tube count, so the tube holes are not deducted.`,
        sourceId: eq,
        path,
      });
    }

    const c = s.cladding;
    if (c) {
      const n = holes ?? 0;
      const areaM2 = ((Math.PI / 4) * (od * od - n * holeD * holeD)) / 1e6;
      const face = `clad face π/4 × (${fmtDim(od)}² − ${n} × ${fmtDim(holeD)}²) = ${fmtSig(areaM2)} m²`;
      const cid = `${id}:cladding`;
      const cSpec = spec(c.materialSpecId);
      if (c.kgPerM2 !== undefined) {
        primitives.push({
          id: cid,
          kind: 'area',
          params: { areaM2, kgPerM2: c.kgPerM2 },
          qty: 1,
          form: 'plate',
          ...cSpec,
          note: `${face} × ${fmtSig(c.kgPerM2)} kg/m²`,
        });
      } else if (c.thickness !== undefined && c.density !== undefined) {
        primitives.push({
          id: cid,
          kind: 'area',
          params: { areaM2, kgPerM2: (c.thickness / 1000) * c.density },
          qty: 1,
          form: 'plate',
          ...cSpec,
          note: `${face} × ${fmtDim(c.thickness)} mm × ρ ${fmtDim(c.density)}`,
        });
      } else if (c.thickness !== undefined && c.materialSpecId !== undefined) {
        primitives.push({
          id: cid,
          kind: 'volume',
          params: { volumeM3: (areaM2 * c.thickness) / 1000 },
          qty: 1,
          form: 'plate',
          ...cSpec,
          note: `${face} × ${fmtDim(c.thickness)} mm`,
        });
      } else {
        diagnostics.push({
          severity: 'error',
          code: 'exchanger.cladding-rate-missing',
          message: `${label} cladding: give a thickness with a density or material, or kg/m²; it is not weighed.`,
          sourceId: eq,
          path: `${path}.cladding`,
        });
      }
    }
    items.push({ line: lineOf(id, label, primitives) });
  });

  return {
    items,
    diagnostics,
    ...(tc ? { tubeCount: tc } : {}),
    ...(geometry ? { tubes: geometry } : {}),
  };
}
