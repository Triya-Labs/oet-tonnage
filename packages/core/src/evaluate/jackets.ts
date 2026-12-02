// Vessel jackets (docs/KERNEL.md §16.12, ADR-0085, PRD §8.7, §11 jacketed reactor): a conventional jacket (jacket
// shell over a band of the vessel, closure rings, optionally a jacket head round the first head) or a dimple / limpet
// jacket weighed by an entered kg/m² over the covered outside area; the jacket-side fluid in operating and the jacket's
// test water in the hydrotest buckets. The builder emits primitives; geometry/ weighs them. Lengths mm, areas m²,
// volumes m³, densities kg/m³.
import { resolveTestWaterDensity } from '../buckets/liquids';
import { fmtDim, fmtSig } from '../geometry/format';
import {
  HEAD_TYPES,
  headGeometry,
  type HeadBlankFactors,
  type HeadGeometry,
  type HeadType,
} from '../geometry/heads';
import type { Element, VesselBody, VesselJacket } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../model/lines';
import type { BucketOverride } from '../model/scalars';
import type { ProjectSettings } from '../model/settings';
import type { BuilderContext, BuiltItem } from './builders';
import { ELEMENT_TYPE_NAMES, elementDiameters, elementHeadGeometry, headBlankFromDatasets } from './elements';
import { bodyLayout } from './layout';
import { rateOrPreset } from './platforms';

const PI = Math.PI;
const EPS_MM = 1e-6;

/** `preset.dimple` row whose sheet thickness weighs a dimple jacket with no kg/m² and no thickness (ADR-0097):
 * the gauge every dimple jacket maker in oet-datasets preset.dimple 1.0.0 offers. */
export const DEFAULT_DIMPLE_PRESET = 'DIMPLE JACKET 14 GA';

/** Display names of jacket kinds, for line labels. */
export const JACKET_KIND_NAMES: Readonly<Record<VesselJacket['kind'], string>> = Object.freeze({
  conventional: 'conventional',
  dimple: 'dimple',
  limpet: 'limpet (by area)',
});

/** A closure ring of a conventional jacket: a flat annulus between the vessel OD and the jacket ID, mm. */
export interface JacketClosure {
  at: 'top' | 'bottom';
  odMm: number;
  idMm: number;
  thicknessMm: number;
  /** Axial position of the ring's outer face, mm from the datum (the band end). */
  zMm: number;
}

/** Geometry of one jacket (KERNEL §16.12), for the builder, the sketch and the UI. */
export interface JacketGeometry {
  kind: VesselJacket['kind'];
  /** The vessel band the jacket covers on the stack's cylinders, mm from the datum (`from` 0 with a jacket head). */
  band: { from: number; to: number };
  /** OD of the host shell (the first shell in the band), mm. */
  hostOdMm: number;
  /** Outside area of the vessel the jacket covers (band cylinders, + the first head's dish with `bottomHead`), m². */
  coveredAreaM2: number;
  /** Conventional: the jacket shell, ID = host OD + 2·gap, from `fromMm` to `toMm`. */
  shell?: { idMm: number; thicknessMm: number; fromMm: number; toMm: number };
  /** Conventional with `bottomHead`: the jacket head (ID = jacket ID, no straight flange), its tangent line z. */
  head?: { geometry: HeadGeometry; tangentMm: number };
  closures: JacketClosure[];
  /** Jacket-side volume, m³: conventional exact annulus; dimple/limpet area × gap (approx.); undefined without a gap. */
  volumeM3?: number;
  /** How the volume was found, calculator-checkable (KERNEL §11). */
  volumeNote?: string;
}

/** Cylindrical piece of the vessel's outside along the axis, or a piece a jacket cannot sit on. */
interface Piece {
  from: number;
  to: number;
  odMm?: number;
  /** Element index, for diagnostics. */
  index: number;
  isShell: boolean;
}

/** The outside of a vessel stack as axial pieces: cylinders (shells, spools, head straight flanges) or blocked. */
function outsidePieces(
  body: Pick<VesselBody, 'orientation' | 'elements'>,
  settings: Pick<ProjectSettings, 'plateSeriesMm'>,
): Piece[] {
  const layout = bodyLayout(body, settings);
  const pieces: Piece[] = [];
  const firstOther = body.elements.findIndex((e) => e.type !== 'skirt');
  layout.elements.forEach((l, i) => {
    const e = body.elements[i]!;
    if (e.type === 'skirt') return;
    const { od } = elementDiameters(e);
    if ((HEAD_TYPES as readonly string[]).includes(e.type)) {
      const sf = e.straightFlange ?? 0;
      if (i === firstOther) {
        // Bottom head: dish below the datum (blocked: only a jacket head covers it), straight flange above.
        if (l.start < 0) pieces.push({ from: l.start, to: 0, index: i, isShell: false });
        if (sf > 0) pieces.push({ from: 0, to: sf, odMm: od, index: i, isShell: false });
      } else {
        if (sf > 0) pieces.push({ from: l.start, to: l.start + sf, odMm: od, index: i, isShell: false });
        if (l.end > l.start + sf) pieces.push({ from: l.start + sf, to: l.end, index: i, isShell: false });
      }
      return;
    }
    if (e.type === 'shell' || e.type === 'spool')
      pieces.push({ from: l.start, to: l.end, odMm: od, index: i, isShell: e.type === 'shell' });
    else pieces.push({ from: l.start, to: l.end, index: i, isShell: false });
  });
  return pieces;
}

const isDished = (e: Element | undefined): e is Element & { type: HeadType } =>
  e !== undefined && (e.type === 'head-hemi' || e.type === 'head-ellip' || e.type === 'head-tori');

/**
 * The geometry of one jacket on a vessel stack (KERNEL §16.12, ADR-0085), or diagnostics (no geometry):
 * - Band: [bottom, top] mm (with `bottomHead`: [0, top]) must lie on cylindrical pieces of the stack: shells, spools,
 *   head straight flanges; a cone, a dish, a sphere, a girth flange or beyond the stack → `jacket.band-invalid`.
 *   V_band = Σ π/4·OD²·ℓ and A_band = Σ π·OD·ℓ over the pieces.
 * - Conventional (gap g, thickness t, closure thickness tc ?? t): jacket ID Dj = host OD + 2g (host = the first shell
 *   in the band); shell cylinder Dj × t from `bottom` (or the jacket head's tangent line) to `top`; flat closure rings
 *   annulus(Dj, vessel OD there, tc) at the top, and at the bottom unless `bottomHead`. With `bottomHead` the first
 *   element must be a dished head; the jacket head is the same head type at ID Dj (defaults for the torispherical
 *   radii, no straight flange), placed so the gap at the apex is g: tangent z_j = −(vessel outside depth + g) + jacket
 *   inside depth. Volume = jacket inside (head dish + π/4·Dj²·(top − z_from)) − vessel outside (dish inside + dish
 *   material, + V_band) − the rings.
 * - Dimple / limpet: covered area A = A_band (+ the first head's dish outside area with `bottomHead`); volume = A × g
 *   when a gap (mean channel depth) is given.
 */
export function vesselJacketGeometry(
  body: Pick<VesselBody, 'orientation' | 'elements'>,
  jacket: VesselJacket,
  settings: Pick<ProjectSettings, 'plateSeriesMm'>,
  options: { path?: string; blank?: (type: HeadType) => Partial<HeadBlankFactors> | undefined } = {},
): { geometry?: JacketGeometry; diagnostics: Diagnostic[] } {
  const path = options.path ?? 'jacket';
  const diagnostics: Diagnostic[] = [];
  const fail = (code: string, message: string, field: string) => {
    diagnostics.push({ severity: 'error', code, message, sourceId: jacket.id, path: `${path}.${field}` });
    return { diagnostics };
  };
  const name = jacket.label ?? 'jacket';
  const conventional = jacket.kind === 'conventional';
  if (conventional) {
    if (!(jacket.thickness !== undefined && jacket.thickness > 0))
      return fail('jacket.dimension-missing', `The ${name} needs a wall thickness.`, 'thickness');
    if (!(jacket.gap !== undefined && jacket.gap > 0))
      return fail('jacket.dimension-missing', `The ${name} needs an annular gap.`, 'gap');
  } else if (jacket.kind === 'limpet' && jacket.kgPerM2 === undefined) {
    return fail(
      'jacket.rate-missing',
      `The ${name} is weighed by mass per area: enter its kg/m² (from the jacket supplier; no dataset).`,
      'kgPerM2',
    );
  }

  const firstOther = body.elements.findIndex((e) => e.type !== 'skirt');
  const first = firstOther < 0 ? undefined : body.elements[firstOther];
  let vesselHead: HeadGeometry | undefined;
  if (jacket.bottomHead) {
    if (!isDished(first))
      return fail(
        'jacket.head-invalid',
        `The ${name} covers the bottom head, but the stack does not start with a dished head.`,
        'bottomHead',
      );
    vesselHead = elementHeadGeometry(first, settings);
    if (vesselHead.diagnostics.some((d) => d.severity === 'error')) return { diagnostics }; // reported on the element
  }
  const from = jacket.bottomHead ? 0 : jacket.bottom;
  if (from === undefined)
    return fail(
      'jacket.band-invalid',
      `The ${name} needs the bottom of its band (or to cover the bottom head).`,
      'bottom',
    );
  const to = jacket.top;
  if (!(to > from))
    return fail(
      'jacket.band-invalid',
      `The ${name}'s top (${fmtDim(to)} mm) must be above its bottom (${fmtDim(from)} mm).`,
      'top',
    );

  // Walk the band over the stack's outside pieces.
  const pieces = outsidePieces(body, settings);
  let covered = 0;
  let vBandMm3 = 0;
  let aBandMm2 = 0;
  let host: Piece | undefined;
  for (const p of pieces) {
    const l = Math.min(to, p.to) - Math.max(from, p.from);
    if (l <= EPS_MM) continue;
    if (p.odMm === undefined) {
      const e = body.elements[p.index]!;
      return fail(
        'jacket.band-invalid',
        `The ${name} (${fmtDim(from)} … ${fmtDim(to)} mm) reaches element ${p.index + 1} (${e.type}); a jacket sits on shells, spools and head straight flanges only${
          jacket.bottomHead ? '' : ' (tick the bottom head to cover the bottom dish)'
        }.`,
        'top',
      );
    }
    covered += l;
    vBandMm3 += (PI / 4) * p.odMm ** 2 * l;
    aBandMm2 += PI * p.odMm * l;
    if (!host || (p.isShell && !host.isShell)) host = p;
  }
  if (!host || Math.abs(covered - (to - from)) > 1e-3)
    return fail(
      'jacket.band-invalid',
      `The ${name} (${fmtDim(from)} … ${fmtDim(to)} mm) runs beyond the vessel's cylindrical part.`,
      'top',
    );
  const odAt = (z: number, side: 'top' | 'bottom'): number => {
    const p = pieces.find(
      (x) => x.odMm !== undefined && (side === 'top' ? x.from < z && z <= x.to : x.from <= z && z < x.to),
    );
    return p?.odMm ?? host!.odMm!;
  };
  const hostOd = host.odMm!;
  const dishArea = vesselHead ? vesselHead.dish.areaOutsideM2 : 0;
  const coveredAreaM2 = aBandMm2 * 1e-6 + dishArea;
  const band = { from, to };

  if (!conventional) {
    const g = jacket.gap;
    const geometry: JacketGeometry = {
      kind: jacket.kind,
      band,
      hostOdMm: hostOd,
      coveredAreaM2,
      closures: [],
    };
    if (g !== undefined && g > 0) {
      geometry.volumeM3 = coveredAreaM2 * (g / 1000);
      geometry.volumeNote = `covered area ${fmtSig(coveredAreaM2)} m² × channel depth ${fmtDim(g)} mm (approx.)`;
    }
    return { geometry, diagnostics };
  }

  const t = jacket.thickness!;
  const gap = jacket.gap!;
  const tc = jacket.closureThickness ?? t;
  const Dj = hostOd + 2 * gap;
  const closures: JacketClosure[] = [];
  const ring = (at: 'top' | 'bottom', z: number) => {
    const id = odAt(z, at);
    if (!(Dj > id)) return false;
    closures.push({ at, odMm: Dj, idMm: id, thicknessMm: tc, zMm: z });
    return true;
  };
  if (!ring('top', to))
    return fail(
      'jacket.dimension-missing',
      `The ${name}'s gap leaves no room for its top closure ring.`,
      'gap',
    );
  let head: JacketGeometry['head'];
  let shellFrom = from;
  if (vesselHead && isDished(first)) {
    const blank = options.blank?.(first.type);
    const hg = headGeometry(
      { type: first.type, diameter: Dj, basis: 'ID', thickness: t, straightFlange: 0 },
      { sourceId: jacket.id, plateSeriesMm: settings.plateSeriesMm, ...(blank ? { blank } : {}) },
    );
    for (const d of hg.diagnostics)
      diagnostics.push({ ...d, sourceId: jacket.id, path: `${path}.bottomHead` });
    if (hg.diagnostics.some((d) => d.severity === 'error')) return { diagnostics };
    const tangent = -(vesselHead.outsideDepthMm + gap) + hg.depthMm;
    head = { geometry: hg, tangentMm: tangent };
    shellFrom = tangent;
  } else if (!ring('bottom', from)) {
    return fail(
      'jacket.dimension-missing',
      `The ${name}'s gap leaves no room for its bottom closure ring.`,
      'gap',
    );
  }
  const L = to - shellFrom;
  const ringsMm3 = closures.reduce((s, c) => s + (PI / 4) * (c.odMm ** 2 - c.idMm ** 2) * c.thicknessMm, 0);
  const jacketInMm3 = (PI / 4) * Dj ** 2 * L + (head ? head.geometry.dish.volumeM3 * 1e9 : 0);
  const vesselOutMm3 =
    vBandMm3 + (vesselHead ? (vesselHead.dish.volumeM3 + vesselHead.dish.solidVolumeM3) * 1e9 : 0);
  const volumeM3 = Math.max(0, (jacketInMm3 - vesselOutMm3 - ringsMm3) * 1e-9);
  const parts = [`π/4 × ${fmtDim(Dj)}² × ${fmtDim(L)}`];
  if (head) parts.push(`jacket head ${fmtSig(head.geometry.dish.volumeM3)} m³`);
  parts.push(`− vessel ${fmtSig(vBandMm3 * 1e-9)} m³ over the band`);
  if (vesselHead)
    parts.push(`− bottom dish ${fmtSig(vesselHead.dish.volumeM3 + vesselHead.dish.solidVolumeM3)} m³`);
  parts.push(`− rings ${fmtSig(ringsMm3 * 1e-9)} m³`);
  return {
    geometry: {
      kind: 'conventional',
      band,
      hostOdMm: hostOd,
      coveredAreaM2,
      shell: { idMm: Dj, thicknessMm: t, fromMm: shellFrom, toMm: to },
      ...(head ? { head } : {}),
      closures,
      volumeM3,
      volumeNote: parts.join(' '),
    },
    diagnostics,
  };
}

/** Test water lines land only in their own hydrotest bucket (as the vessel's, KERNEL §8.1). */
const SHOP_ONLY: BucketOverride = { fabrication: false, empty: false, operating: false, siteHydro: false };
const SITE_ONLY: BucketOverride = { fabrication: false, empty: false, operating: false, shopHydro: false };

/**
 * Jacket lines of a vessel body (KERNEL §16.12, ADR-0085), in jacket order:
 * - `<jacketId>:jacket` (category `pressure`, source `elements`): conventional `:shell` cylinder (Dj ID, t, L),
 *   `:head` solid volume (jacket head, blank from `heads.blank`), `:closure-top` / `:closure-bottom` annulus; dimple /
 *   limpet `:area` area(A, kg/m²); a dimple without kg/m² `:area` solid volume A × t (t = `thickness` ??
 *   `preset.dimple` row `presetId ?? DEFAULT_DIMPLE_PRESET` tMm, ADR-0097). Material `materialSpecId`, else the plate
 *   form-default.
 * - `<jacketId>:jacket:fluid` (category `liquid`, operating only): volume × `fluidDensity`, the jacket full.
 * - `<jacketId>:jacket:test-water:shop|site` (category `test-water`, each kept to its own hydrotest bucket): volume ×
 *   the test water density, the shop line only when `hydrotest.shopFill` is `full`; none when `testFill` is `none`
 *   or `hydrotest.waterWeightOverride` is set (the override is the whole test water, info `jacket.test-override`).
 */
export function jacketItems(ctx: BuilderContext): { items: BuiltItem[]; diagnostics: Diagnostic[] } {
  const { equipment, settings } = ctx;
  const body = equipment.body;
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  if (body.kind !== 'vessel' || !body.jackets?.length) return { items, diagnostics };
  const blanks = new Map<HeadType, ReturnType<typeof headBlankFromDatasets>>();
  const blankRow = (type: HeadType) => {
    if (!blanks.has(type)) blanks.set(type, headBlankFromDatasets(ctx.datasets, type));
    return blanks.get(type);
  };
  body.jackets.forEach((j, i) => {
    const path = `body.jackets.${i}`;
    const r = vesselJacketGeometry(body, j, settings, { path, blank: (type) => blankRow(type)?.blank });
    diagnostics.push(...r.diagnostics);
    const g = r.geometry;
    if (!g) return;
    const name = j.label ?? `Jacket ${i + 1}`;
    const lineId = `${j.id}:jacket`;
    const material = j.materialSpecId === undefined ? {} : { materialSpecId: j.materialSpecId };
    const primitives: Primitive[] = [];
    const provenance: Record<string, readonly Provenance[]> = {};
    if (g.shell) {
      primitives.push({
        id: `${lineId}:shell`,
        kind: 'cylinder',
        params: { d: g.shell.idMm, basis: 'ID', t: g.shell.thicknessMm, L: g.shell.toMm - g.shell.fromMm },
        qty: 1,
        form: 'plate',
        note: `jacket shell ID ${fmtDim(g.shell.idMm)} = host OD ${fmtDim(g.hostOdMm)} + 2 × gap ${fmtDim(j.gap ?? 0)}`,
        ...material,
      });
      if (g.head) {
        const hg = g.head.geometry;
        const area = hg.dish.areaMidM2 + hg.straightFlange.areaMidM2;
        primitives.push({
          id: `${lineId}:head`,
          kind: 'volume',
          params: { volumeM3: hg.solidVolumeM3, areaM2: area, orderedVolumeM3: hg.blankSolidVolumeM3 },
          qty: 1,
          form: 'plate',
          note: `jacket ${ELEMENT_TYPE_NAMES[hg.type].toLowerCase()} (mid area ${fmtSig(area)} m², blank Ø${fmtSig(hg.blankDiameterMm)} × t ${fmtSig(hg.orderedThicknessMm)} mm approx.)`,
          ...material,
        });
        const b = blankRow(hg.type);
        if (b) provenance[`${lineId}:head`] = [b.provenance];
      }
      for (const c of g.closures)
        primitives.push({
          id: `${lineId}:closure-${c.at}`,
          kind: 'annulus',
          params: { od: c.odMm, id: c.idMm, t: c.thicknessMm },
          qty: 1,
          form: 'plate',
          note: `${c.at} closure ring`,
          ...material,
        });
    } else {
      const over = `over the covered outside area (${fmtDim(g.band.from)} … ${fmtDim(g.band.to)} mm${j.bottomHead ? ' + bottom head' : ''})`;
      if (j.kgPerM2 !== undefined) {
        primitives.push({
          id: `${lineId}:area`,
          kind: 'area',
          params: { areaM2: g.coveredAreaM2, kgPerM2: j.kgPerM2 },
          qty: 1,
          form: 'plate',
          note: `${JACKET_KIND_NAMES[j.kind]} jacket ${over}`,
          ...material,
        });
      } else {
        // Dimple by sheet thickness (ADR-0097): solid A × t of the jacket material, t entered or preset.dimple tMm.
        const t = rateOrPreset(
          j.thickness,
          ctx.datasets,
          { group: 'dimple', key: j.presetId ?? DEFAULT_DIMPLE_PRESET, column: 'tMm' },
          { sourceId: j.id, path: `${path}.${j.thickness === undefined ? 'presetId' : 'thickness'}` },
          diagnostics,
        );
        if (!t) return;
        primitives.push({
          id: `${lineId}:area`,
          kind: 'volume',
          params: { volumeM3: g.coveredAreaM2 * (t.value / 1000), areaM2: g.coveredAreaM2 },
          qty: 1,
          form: 'plate',
          note: `${JACKET_KIND_NAMES[j.kind]} jacket sheet ${fmtSig(g.coveredAreaM2)} m² × t ${fmtSig(t.value)} mm ${over} (flat sheet, approx.)`,
          ...material,
        });
        if (t.provenance) provenance[`${lineId}:area`] = [t.provenance];
      }
    }
    const line: LineItem = {
      id: lineId,
      source: 'elements',
      sourceId: j.id,
      label: `${name} (${JACKET_KIND_NAMES[j.kind]})`,
      category: 'pressure',
      primitives,
      flags: {},
    };
    items.push(Object.keys(provenance).length > 0 ? { line, provenance } : { line });

    const wantsFluid = j.fluidDensity !== undefined;
    const wantsTest = j.testFill !== 'none';
    if (g.volumeM3 === undefined) {
      if (wantsFluid || wantsTest)
        diagnostics.push({
          severity: 'info',
          code: 'jacket.volume-missing',
          message: `The ${name} has no channel depth (gap), so its fluid and test water are not computed.`,
          sourceId: j.id,
          path: `${path}.gap`,
        });
      return;
    }
    const V = g.volumeM3;
    const fluidPrimitive = (id: string, rho: number): Primitive => ({
      id,
      kind: 'volume',
      params: { volumeM3: V, kgPerM3: rho },
      qty: 1,
      note: `jacket side ${g.volumeNote ?? ''}`.trim(),
    });
    if (wantsFluid) {
      const id = `${lineId}:fluid`;
      items.push({
        line: {
          id,
          source: 'liquid',
          sourceId: j.id,
          label: `Jacket fluid (${name}), ${fmtDim(j.fluidDensity!)} kg/m³, full`,
          category: 'liquid',
          primitives: [fluidPrimitive(`${id}:volume`, j.fluidDensity!)],
          flags: {},
        },
      });
    }
    if (!wantsTest) return;
    const hydro = equipment.hydrotest;
    if (hydro.waterWeightOverride !== undefined) {
      diagnostics.push({
        severity: 'info',
        code: 'jacket.test-override',
        message: `The hydrotest water weight override is the whole test water; the ${name}'s test water is not added.`,
        sourceId: j.id,
        path: `${path}.testFill`,
      });
      return;
    }
    const rho = resolveTestWaterDensity(hydro, settings);
    const tests: { key: 'shop' | 'site'; title: string; override: BucketOverride }[] = [];
    if (hydro.shopFill === 'full') tests.push({ key: 'shop', title: 'Shop', override: SHOP_ONLY });
    tests.push({ key: 'site', title: 'Site', override: SITE_ONLY });
    for (const tst of tests) {
      const id = `${lineId}:test-water:${tst.key}`;
      items.push({
        line: {
          id,
          source: 'liquid',
          sourceId: j.id,
          label: `${tst.title} hydrotest water, ${name}, ${fmtDim(rho)} kg/m³, full`,
          category: 'test-water',
          primitives: [fluidPrimitive(`${id}:volume`, rho)],
          flags: {},
          bucketOverride: { ...tst.override },
        },
      });
    }
  });
  return { items, diagnostics };
}
