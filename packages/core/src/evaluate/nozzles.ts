// Nozzle builder (docs/KERNEL.md §3, §16.6, ADR-0022, PRD §8.4): one nozzle row → a nozzle line (neck pipe,
// flange, blind, reinforcing pad, davit, shell cut-out) and, when a blind closes the joint, a bolting line
// (studs, nuts). Weights come from geometry/ (pipe, annulus, plate-circle) and from dataset rows the builder
// looks up (flange, bolting, davit preset), which travel with their provenance. Lengths mm, masses kg.
import { rowName } from '../datasets/names';
import type { DatasetResolver } from '../datasets/resolve';
import { fmtDim } from '../geometry/format';
import type { Element, Equipment, NozzleRow, TankBody } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../model/lines';
import type { ProjectSettings } from '../model/settings';
import type { Builder, BuiltItem } from './builders';
import { tankNozzleHost, tankNozzleHostText } from './tank/hosting';

/** Flange catalogue used when none is configured: the first PRD §13 catalogue. */
export const DEFAULT_FLANGE_CATALOGUE = 'flange.texasflange';

export interface NozzleBuilderOptions {
  /** Flange dataset (`flange.<catalogue>` or the short name). Default `DEFAULT_FLANGE_CATALOGUE`. */
  flangeCatalogue?: string | undefined;
}

/**
 * Projection, mm, for an NPS from the project projection table (DATA-MODEL §1): the first row with
 * `nps ≤ maxNps`; above the last row, the last row (open-ended). `undefined` for an empty table.
 */
export function projectionFor(table: ProjectSettings['projectionTable'], nps: number): number | undefined {
  for (const row of table) if (nps <= row.maxNps + 1e-9) return row.projectionMm;
  return table[table.length - 1]?.projectionMm;
}

/** Stud and nut solids, or the reason a bolting row cannot give them (ADR-0023). */
export type BoltingParts =
  | {
      ok: true;
      stud: Primitive['params'];
      nut: Primitive['params'];
      studNote: string;
      nutNote: string;
      count: number;
    }
  | { ok: false; code: 'dataset.value-missing' | 'dataset.value-invalid'; message: string };

/**
 * Stud and nut of one `bolting(nps, cls)` row (KERNEL §3, ADR-0023). Lengths mm, volumes m³, masses kg.
 *
 * - Dimension columns (oet-datasets `bolting.b165`): solid `volume` primitives of the bolting material,
 *   stud V = π/4 · boltDiaMm² · studLenMm (full-diameter rod; threads ignored), heavy hex nut
 *   V = (√3/2 · nutAfMm² − π/4 · boltDiaMm²) · nutHMm, × 1e-9 → m³.
 * - Else weight columns `studKg`, `nutKg` (a pack or company catalogue): `fixed` primitives.
 * Both need `count`. A missing column is `dataset.value-missing`; a non-positive size or a nut no wider
 * than its bore is `dataset.value-invalid`.
 */
export function boltingPrimitives(values: Record<string, unknown>, rowName: string): BoltingParts {
  const num = (k: string): number | undefined => {
    const v = values[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  };
  const count = num('count');
  const d = num('boltDiaMm');
  const L = num('studLenMm');
  const af = num('nutAfMm');
  const h = num('nutHMm');
  if (count !== undefined && d !== undefined && L !== undefined && af !== undefined && h !== undefined) {
    if (!(count > 0 && d > 0 && L > 0 && h > 0 && af > d)) {
      return {
        ok: false,
        code: 'dataset.value-invalid',
        message: `${rowName}: the number, diameter and length of the studs and the nut height must be more than 0, and the nut wider than the stud.`,
      };
    }
    const studM3 = (Math.PI / 4) * d * d * L * 1e-9;
    const nutM3 = ((Math.sqrt(3) / 2) * af * af - (Math.PI / 4) * d * d) * h * 1e-9;
    return {
      ok: true,
      count,
      stud: { volumeM3: studM3 },
      nut: { volumeM3: nutM3 },
      studNote: `stud Ø${fmtDim(d)} × ${fmtDim(L)} mm`,
      nutNote: `heavy hex nut AF ${fmtDim(af)} × H ${fmtDim(h)} mm, bore Ø${fmtDim(d)}`,
    };
  }
  const studKg = num('studKg');
  const nutKg = num('nutKg');
  if (count !== undefined && studKg !== undefined && nutKg !== undefined) {
    return { ok: true, count, stud: { kg: studKg }, nut: { kg: nutKg }, studNote: 'stud', nutNote: 'nut' };
  }
  return {
    ok: false,
    code: 'dataset.value-missing',
    message: `${rowName}: the number, diameter and length of the studs and the size of the nuts are needed, or their weights.`,
  };
}

/** Nominal size as printed in labels: `6"`, `1-1/2"` stays as the number given (`1.5"`). */
const npsText = (nps: number): string => `${nps}"`;

interface Shell {
  /** Thickness the neck passes through and the pad and cut-out take, mm. */
  t: number;
  /** The cut-out's material (the element's or tank course's); none → the plate form-default. */
  materialSpecId?: string | undefined;
  /** Tanks: where the nozzle sits, led into the neck's basis (`on the roof, t 8`). */
  note?: string | undefined;
}

/**
 * The plate a tank nozzle sits on (KERNEL §7.10, ADR-0076): from its elevation (`tankNozzleHost`). A tank has no
 * elements, so an `elementId` is a warning; no elevation → the bottom course, with an info.
 */
function tankShellOf(body: TankBody, row: NozzleRow, i: number, diagnostics: Diagnostic[]): Shell {
  if (row.elementId !== undefined) {
    diagnostics.push({
      severity: 'warning',
      code: 'evaluate.element-unknown',
      message: `Nozzle ${row.mark}: a tank body has no elements; the nozzle is placed by its elevation.`,
      sourceId: row.id,
      path: `nozzles.${i}.elementId`,
    });
  }
  if (row.elevation === undefined) {
    diagnostics.push({
      severity: 'info',
      code: 'tank.nozzle-elevation-missing',
      message: `Nozzle ${row.mark}: no elevation; it is taken on the bottom shell course. Above the shell is the roof, below 0 the bottom.`,
      sourceId: row.id,
      path: `nozzles.${i}.elevation`,
    });
  }
  const host = tankNozzleHost(body, row.elevation);
  return { t: host.thicknessMm, materialSpecId: host.materialSpecId, note: tankNozzleHostText(host) };
}

/** The element a nozzle sits on (KERNEL §3): `elementId`, else the first shell; a tank's plate by elevation. */
function shellOf(
  equipment: Equipment,
  row: NozzleRow,
  i: number,
  diagnostics: Diagnostic[],
): Shell | undefined {
  const body = equipment.body;
  if (body.kind === 'tank') return tankShellOf(body, row, i, diagnostics);
  const elements = body.kind === 'vessel' || body.kind === 'exchanger' ? body.elements : [];
  const host = (e: Element): Shell => ({ t: e.thickness, materialSpecId: e.materialSpecId });
  if (row.elementId !== undefined) {
    const e = elements.find((x) => x.id === row.elementId);
    if (e) return host(e);
    diagnostics.push({
      severity: 'warning',
      code: 'evaluate.element-unknown',
      message: `Nozzle ${row.mark}: the part of the vessel it was on is no longer there; the first shell is used.`,
      sourceId: row.id,
      path: `nozzles.${i}.elementId`,
    });
  }
  const shell = elements.find((x) => x.type === 'shell');
  if (shell) return host(shell);
  diagnostics.push({
    severity: 'warning',
    code: 'nozzle.shell-missing',
    message: `Nozzle ${row.mark}: no shell element to sit on; the neck is the projection only, without pad or cut-out.`,
    sourceId: row.id,
    path: `nozzles.${i}`,
  });
  return undefined;
}

/**
 * Builds one nozzle row (KERNEL §3). Exported for tests and for the exchanger builder (M5).
 *
 * - neck `pipe(nps, schedule, L)`, L = projection (row, else the projection table) + shell t + inside
 *   projection; none for LWN (the catalogue weight includes the forged neck, `nozzle.lwn-neck` info) or when
 *   the row has no projection and the table is empty;
 * - flange `flange(catalogue, nps, cls, type)` and, when `blind`, `flange(…, 'BL')`, as `fixed` forgings;
 * - pad `annulus(od = padRule.odFactor × neck OD | pad.od, id = neck OD, t = shell t | padRule.fixedMm |
 *   pad.thickness)` unless `pad: false`;
 * - davit `preset('davit', nps).massKg` when `davit`;
 * - cut-out `−plate-circle(neck OD, shell t)` in the shell material when `settings.cutoutDeduction`;
 * - bolting line when a blind is fitted (the joint the vessel supplier closes; mating piping bolting is not
 *   vessel weight): `count` studs and `2 × count` nuts from `bolting(nps, cls)` via `boltingPrimitives`.
 * Everything × row qty. The neck OD comes from the pipe row; without it there is no pad or cut-out.
 */
export function nozzleItems(
  row: NozzleRow,
  i: number,
  ctx: { equipment: Equipment; settings: ProjectSettings; datasets: DatasetResolver },
  options: NozzleBuilderOptions = {},
): { items: BuiltItem[]; diagnostics: Diagnostic[] } {
  const { equipment, settings, datasets } = ctx;
  const diagnostics: Diagnostic[] = [];
  // A size or class left open (ADR-0118) is an error on its cell; it is never guessed.
  const open = (code: string, what: string, field: string): void => {
    diagnostics.push({
      severity: 'error',
      code,
      message: `Nozzle ${row.mark} has no ${what}.`,
      sourceId: row.id,
      path: `nozzles.${i}.${field}`,
    });
  };
  if (!(row.nps > 0)) {
    open('nozzle.size-missing', 'size, so it is not weighed', 'nps');
    return { items: [], diagnostics };
  }
  const classGiven = row.cls > 0;
  if (!classGiven && row.flangeType !== 'none')
    open('nozzle.class-missing', 'pressure class, so its flange is not weighed', 'cls');
  const catalogue = options.flangeCatalogue ?? DEFAULT_FLANGE_CATALOGUE;
  const q = row.qty;
  const lineId = `${row.id}:nozzle`;
  const primitives: Primitive[] = [];
  const provenance: Record<string, Provenance[]> = {};
  const report = (d: Diagnostic, field: string): void => {
    diagnostics.push({ ...d, sourceId: row.id, path: `nozzles.${i}.${field}` });
  };
  const mo = row.materialOverride ?? {};
  const spec = (id: string | undefined) => (id === undefined ? {} : { materialSpecId: id });

  const shell = shellOf(equipment, row, i, diagnostics);
  const pipe = datasets.pipe(row.nps, row.schedule);
  const neckOd = pipe.ok ? pipe.value.od : undefined;
  if (!pipe.ok && shell) {
    diagnostics.push({
      severity: 'warning',
      code: 'nozzle.neck-od-missing',
      message: `Nozzle ${row.mark}: no pipe row for NPS ${row.nps} SCH ${row.schedule}, so no neck OD; pad and cut-out are left out.`,
      sourceId: row.id,
      path: `nozzles.${i}.schedule`,
    });
  }

  // neck
  if (row.flangeType === 'LWN') {
    diagnostics.push({
      severity: 'info',
      code: 'nozzle.lwn-neck',
      message: `Nozzle ${row.mark}: the LWN catalogue weight includes its forged neck at the catalogue length; extra projection is not added.`,
      sourceId: row.id,
      path: `nozzles.${i}.flangeType`,
    });
  } else {
    const projection = row.projection ?? projectionFor(settings.projectionTable, row.nps);
    if (projection !== undefined) {
      const L = projection + (shell?.t ?? 0) + (row.insideProjection ?? 0);
      primitives.push({
        id: `${lineId}:neck`,
        kind: 'pipe',
        params: { nps: row.nps, schedule: row.schedule, L },
        qty: q,
        form: 'pipe',
        ...(shell?.note !== undefined && {
          note:
            `${shell.note}: L = projection ${fmtDim(projection)} + t ${fmtDim(shell.t)}` +
            ` + inside ${fmtDim(row.insideProjection ?? 0)} mm`,
        }),
        ...spec(mo.neck),
      });
    }
  }

  // flange and blind
  const flanged = row.flangeType !== 'none' && classGiven;
  if (flanged) {
    const f = datasets.flange(catalogue, row.nps, row.cls, row.flangeType);
    if (f.ok) {
      const id = `${lineId}:flange`;
      primitives.push({
        id,
        kind: 'fixed',
        params: { kg: f.value.kg },
        qty: q,
        form: 'forging',
        ...spec(mo.flange),
      });
      provenance[id] = [f.value.provenance];
    } else report(f.diagnostic, 'flangeType');
  }
  if (flanged && row.blind) {
    const b = datasets.flange(catalogue, row.nps, row.cls, row.flangeType === 'WN-B' ? 'BL-B' : 'BL');
    if (b.ok) {
      const id = `${lineId}:blind`;
      primitives.push({
        id,
        kind: 'fixed',
        params: { kg: b.value.kg },
        qty: q,
        form: 'forging',
        ...spec(mo.flange),
      });
      provenance[id] = [b.value.provenance];
    } else report(b.diagnostic, 'blind');
  }

  // pad
  if (shell && neckOd !== undefined && row.pad !== false) {
    const rule = settings.padRule;
    const pad = row.pad ?? {};
    const od = pad.od ?? rule.odFactor * neckOd;
    const t = pad.thickness ?? (rule.thicknessMode === 'fixed' ? rule.fixedMm : shell.t);
    if (t !== undefined) {
      primitives.push({
        id: `${lineId}:pad`,
        kind: 'annulus',
        params: { od, id: neckOd, t },
        qty: q,
        form: 'plate',
        ...spec(mo.pad),
      });
    }
  }

  // davit: a weight per size from `preset.davit` when a company has one, else the manhole davit part (KERNEL §3)
  const davitPreset = row.davit ? datasets.preset('davit', String(row.nps)) : undefined;
  const davitPart = davitPreset !== undefined && !davitPreset.ok;
  if (davitPreset?.ok) {
    const d = davitPreset;
    const kg = d.value.values['massKg'];
    if (typeof kg === 'number') {
      const id = `${lineId}:davit`;
      primitives.push({ id, kind: 'fixed', params: { kg }, qty: q });
      provenance[id] = [d.value.provenance];
    } else
      report(
        {
          severity: 'error',
          code: 'dataset.value-missing',
          message: `There is no davit weight for NPS ${row.nps}.`,
        },
        'davit',
      );
  }

  // cut-out
  if (shell && neckOd !== undefined && settings.cutoutDeduction) {
    primitives.push({
      id: `${lineId}:cutout`,
      kind: 'plate-circle',
      params: { d: neckOd, t: shell.t },
      qty: -q,
      form: 'plate',
      ...spec(shell.materialSpecId),
    });
  }

  const items: BuiltItem[] = [];
  const label = `${row.mark} ${npsText(row.nps)} #${row.cls}${flanged ? ` ${row.flangeType}` : ''}${q === 1 ? '' : ` × ${q}`}`;
  const line: LineItem = {
    id: lineId,
    source: 'nozzles',
    sourceId: row.id,
    label,
    category: row.categoryOverride ?? 'nozzle',
    primitives,
    flags: {},
  };
  if (row.bucketOverride) line.bucketOverride = row.bucketOverride;
  const placedOn = equipment.body.kind === 'tank' ? undefined : row.elementId;
  items.push({ line, provenance, elementId: placedOn });

  if (davitPart)
    items.push({
      part: {
        instance: { partId: 'builtin.manway-davit', partVersion: '0.0.0', qty: q, nozzleId: row.id },
        anyVersion: true,
        id: `${row.id}:davit`,
        source: 'nozzles',
        sourceId: row.id,
        path: `nozzles.${i}.davit`,
        label: `${row.mark} davit${q === 1 ? '' : ` × ${q}`}`,
      },
      elementId: placedOn,
    });

  // bolting (blind fitted)
  if (flanged && row.blind) {
    const b = datasets.bolting(row.nps, row.cls, { flangeType: row.flangeType });
    if (!b.ok) report(b.diagnostic, 'blind');
    else {
      const parts = boltingPrimitives(
        b.value.values,
        `Bolting of ${rowName(b.value.provenance.rowId ?? '')}`,
      );
      if (!parts.ok) {
        report({ severity: 'error', code: parts.code, message: parts.message }, 'blind');
      } else {
        const { count } = parts;
        const kind = 'volumeM3' in parts.stud ? ('volume' as const) : ('fixed' as const);
        const boltId = `${row.id}:bolting`;
        const bolt: LineItem = {
          id: boltId,
          source: 'nozzles',
          sourceId: row.id,
          label: `${row.mark} bolting ${npsText(row.nps)} #${row.cls}${q === 1 ? '' : ` × ${q}`}`,
          category: 'bolting',
          primitives: [
            {
              id: `${boltId}:studs`,
              kind,
              params: parts.stud,
              qty: count * q,
              form: 'bolting',
              ...(kind === 'volume' ? { note: parts.studNote } : {}),
              ...spec(mo.bolting),
            },
            {
              id: `${boltId}:nuts`,
              kind,
              params: parts.nut,
              qty: 2 * count * q,
              form: 'bolting',
              ...(kind === 'volume' ? { note: parts.nutNote } : {}),
              ...spec(mo.bolting),
            },
          ],
          flags: {},
        };
        if (row.bucketOverride) bolt.bucketOverride = row.bucketOverride;
        const prov = [b.value.provenance];
        items.push({
          line: bolt,
          provenance: { [`${boltId}:studs`]: prov, [`${boltId}:nuts`]: prov },
          elementId: placedOn,
        });
      }
    }
  }
  return { items, diagnostics };
}

/** A nozzles-section builder with the given options (KERNEL §16.6). */
export function createNozzleBuilder(options: NozzleBuilderOptions = {}): Builder {
  return (ctx) => {
    const items: BuiltItem[] = [];
    const diagnostics: Diagnostic[] = [];
    ctx.equipment.nozzles.forEach((row, i) => {
      const r = nozzleItems(row, i, ctx, options);
      items.push(...r.items);
      diagnostics.push(...r.diagnostics);
    });
    return { items, diagnostics };
  };
}

/** The default nozzle builder: flanges from `DEFAULT_FLANGE_CATALOGUE`. */
export const nozzleBuilder: Builder = createNozzleBuilder();
