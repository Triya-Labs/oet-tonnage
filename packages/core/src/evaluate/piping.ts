// Piping builder (docs/KERNEL.md §1 torus/pipe, §16.9, ADR-0040, PRD §8.7): helical coils, limpet (half-pipe)
// coils and straight pipe runs with their B16.9 fittings. Weights come from geometry/ (`torus`, `pipe`) and from
// the fitting dataset rows the builder looks up; nothing is typed here. Lengths mm, volumes m³, masses kg.
import { fmtDim, fmtSig } from '../geometry/format';
import { rowName } from '../datasets/names';
import type { DatasetResolver } from '../datasets/resolve';
import type { FittingKind, PipingItem } from '../model/equipment';
import { FITTING_KINDS } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../model/lines';
import type { Builder, BuiltItem } from './builders';
import { hostElement } from './internals';
import { boltingPrimitives, DEFAULT_FLANGE_CATALOGUE } from './nozzles';

type PipeRun = Extract<PipingItem, { kind: 'run' }>;

/** The pipe inside a run (`annulusOf`, ADR-0087): its row and OD, or why there is none. Lengths mm. */
export type RunAnnulus =
  | { ok: true; inner: PipeRun; innerOd: number }
  | {
      ok: false;
      code: 'piping.annulus-unknown' | 'piping.annulus-invalid';
      message: string;
      innerOd?: number;
    };

/**
 * Resolves `run.annulusOf` (KERNEL §16.9, ADR-0087): the named item must be another `run` of the same list with a
 * pipe row (`piping.annulus-unknown` otherwise), and its OD must be smaller than this run's bore `outerId`
 * (`piping.annulus-invalid`, with `innerOd` so closures can still be rings). `undefined` when the run names none.
 */
export function runAnnulus(
  run: PipeRun,
  piping: readonly PipingItem[],
  datasets: Pick<DatasetResolver, 'pipe'>,
  outerId: number | undefined,
): RunAnnulus | undefined {
  if (run.annulusOf === undefined) return undefined;
  const inner = piping.find((p) => p.id === run.annulusOf);
  if (!inner || inner.kind !== 'run' || inner.id === run.id) {
    return {
      ok: false,
      code: 'piping.annulus-unknown',
      message:
        'the pipe inside it is not another pipe run of this list; its annulus and closure rings are not computed.',
    };
  }
  const row = datasets.pipe(inner.nps, inner.schedule);
  if (!row.ok) {
    return {
      ok: false,
      code: 'piping.annulus-unknown',
      message: `the pipe inside it (NPS ${inner.nps} SCH ${inner.schedule}) has no pipe row; its annulus is not computed.`,
    };
  }
  const innerOd = row.value.od;
  if (outerId !== undefined && !(innerOd < outerId)) {
    return {
      ok: false,
      code: 'piping.annulus-invalid',
      message: `the inner pipe OD ${fmtDim(innerOd)} mm does not fit in the bore ${fmtDim(outerId)} mm; the annulus holds no fluid.`,
      innerOd,
    };
  }
  return { ok: true, inner, innerOd };
}

const pipeBore = (od: number, wall: number): number => od - 2 * wall;

/** Added to the pipe OD when a coil gives no pitch, mm (PRD Q19: limpet pitch default OD + 50 mm). */
export const DEFAULT_COIL_PITCH_ADD_MM = 50;

/** Fitting kinds the `fitting.b169` dataset has rows for (reducers and flange pairs are not in it). */
export const FITTING_KINDS_WITH_DATA: readonly FittingKind[] = [
  'elbow90',
  'elbow45',
  'tee',
  'cap',
  'returnBend',
];

const FITTING_NAMES: Readonly<Record<FittingKind, string>> = {
  elbow90: '90° elbow',
  elbow45: '45° elbow',
  tee: 'tee',
  reducer: 'reducer',
  cap: 'cap',
  returnBend: '180° return bend',
  flange: 'flange',
  flangePair: 'flange pair',
};

const flagsOf = (it: PipingItem): LineItem['flags'] => ({
  shopFitted: it.shopFitted,
  // Internal piping is in the vessel when it is filled for the test, so it displaces test water (KERNEL §8.1).
  ...(it.location === 'internal' && { installedDuringTest: true }),
});

/**
 * Piping builder (KERNEL §16.9). Per item, in item order:
 * - `coil` / `limpet`: line `<id>:coil`, category `coil`, primitive `:coil` `torus(Dm = meanDiameter,
 *   pitch = pitch ?? pipe OD + 50, turns | H = height, nps, schedule, halfPipe = 1 for a limpet)` in the item's
 *   material (form `pipe`). Turns win over the height. Without turns or height: `piping.turns-missing`
 *   (error, no line). With `fluidDensity`: line `<id>:fluid`, category `liquid`, `:fluid`
 *   `volume(L × π/4 × ID² (× ½ for a limpet), fluidDensity)`.
 * - `run`: line `<id>:piping`, category `piping`: `:pipe` `pipe(nps, schedule, length)`, then one `fixed`
 *   primitive per fitting kind with a count, `fitting(kind, nps, schedule).kg` × count, form `fitting`.
 *   Reducers have no dataset: `piping.fitting-unsupported` (warning), left out. `flange` and `flangePair` (ADR-0087):
 *   `flange(catalogue, nps, run.flange.cls, run.flange.type).kg` × count (× 2 for a pair), form `forging`; a pair
 *   adds one bolting set, `bolting(nps, cls)` studs × count and nuts × 2·count, form `bolting`. Without
 *   `run.flange`: `piping.flange-missing` (warning), left out. `closures` (ADR-0087): `annulus(od = pipe OD,
 *   id = annulusOf pipe OD, t)` × count, form `plate` (a `plate-circle` of the pipe OD without an inner pipe).
 * Missing pipe or fitting rows are the resolver's `dataset.*` diagnostics on the row; the rest of the item still
 * counts. Internal items carry `installedDuringTest` (they displace test water). Placement: the item's
 * `elementId`, with `levelRangeMm` from `elevation` (and `height` for coils).
 */
export const pipingBuilder: Builder = ({ equipment, datasets }) => {
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  equipment.piping.forEach((it, i) => {
    const path = `piping.${i}`;
    const what = `Piping item ${i + 1}`;
    const spec = it.materialSpecId === undefined ? {} : { materialSpecId: it.materialSpecId };
    const pipe = datasets.pipe(it.nps, it.schedule);
    if (!pipe.ok) diagnostics.push({ ...pipe.diagnostic, sourceId: it.id, path: `${path}.schedule` });
    const provenance: Record<string, Provenance[]> = {};

    if (it.kind === 'run') {
      const id = `${it.id}:piping`;
      const primitives: Primitive[] = [];
      if (pipe.ok) {
        primitives.push({
          id: `${id}:pipe`,
          kind: 'pipe',
          params: { nps: it.nps, schedule: it.schedule, L: it.length },
          qty: 1,
          form: 'pipe',
          ...spec,
        });
      }
      const flangeRow = flangeOf(it, datasets, path, diagnostics);
      for (const kind of FITTING_KINDS) {
        const count = it.fittings?.[kind];
        if (!count) continue;
        const fpath = `${path}.fittings.${kind}`;
        if (kind === 'flange' || kind === 'flangePair') {
          if (!it.flange) {
            diagnostics.push({
              severity: 'warning',
              code: 'piping.flange-missing',
              message: `${what}: give the flange class and type to weigh its ${FITTING_NAMES[kind]}s; ${count} left out.`,
              sourceId: it.id,
              path: fpath,
            });
            continue;
          }
          if (!flangeRow) continue;
          const pair = kind === 'flangePair';
          const pid = `${id}:${kind}`;
          primitives.push({
            id: pid,
            kind: 'fixed',
            params: { kg: flangeRow.kg },
            qty: count * (pair ? 2 : 1),
            form: 'forging',
            note: `${it.flange.type} flange NPS ${it.nps} #${it.flange.cls}${pair ? `, ${count} pair${count === 1 ? '' : 's'}` : ''}`,
          });
          provenance[pid] = [flangeRow.provenance];
          if (pair) {
            const b = datasets.bolting(it.nps, it.flange.cls, { flangeType: it.flange.type });
            if (!b.ok) {
              diagnostics.push({ ...b.diagnostic, sourceId: it.id, path: fpath });
              continue;
            }
            const parts = boltingPrimitives(
              b.value.values,
              `Bolting of ${rowName(b.value.provenance.rowId ?? '')}`,
            );
            if (!parts.ok) {
              diagnostics.push({
                severity: 'error',
                code: parts.code,
                message: parts.message,
                sourceId: it.id,
                path: fpath,
              });
              continue;
            }
            const bk = 'volumeM3' in parts.stud ? ('volume' as const) : ('fixed' as const);
            for (const [part, params, n, note] of [
              ['studs', parts.stud, parts.count, parts.studNote],
              ['nuts', parts.nut, 2 * parts.count, parts.nutNote],
            ] as const) {
              const bid = `${pid}:${part}`;
              primitives.push({
                id: bid,
                kind: bk,
                params,
                qty: n * count,
                form: 'bolting',
                ...(bk === 'volume' && { note }),
              });
              provenance[bid] = [b.value.provenance];
            }
          }
          continue;
        }
        if (!FITTING_KINDS_WITH_DATA.includes(kind)) {
          diagnostics.push({
            severity: 'warning',
            code: 'piping.fitting-unsupported',
            message: `${what}: no weight data for ${FITTING_NAMES[kind]}s (the fittings table has elbows, tees, caps and return bends); ${count} left out. Add them as a loose attachment.`,
            sourceId: it.id,
            path: fpath,
          });
          continue;
        }
        const f = datasets.fitting(kind, it.nps, it.schedule);
        if (!f.ok) {
          diagnostics.push({ ...f.diagnostic, sourceId: it.id, path: fpath });
          continue;
        }
        const pid = `${id}:${kind}`;
        primitives.push({
          id: pid,
          kind: 'fixed',
          params: { kg: f.value.kg },
          qty: count,
          form: 'fitting',
          note: `${FITTING_NAMES[kind]} NPS ${it.nps} SCH ${it.schedule}`,
          ...spec,
        });
        provenance[pid] = [f.value.provenance];
      }
      const outerId = pipe.ok ? pipeBore(pipe.value.od, pipe.value.wall) : undefined;
      const annulus = runAnnulus(it, equipment.piping, datasets, outerId);
      if (annulus && !annulus.ok) {
        diagnostics.push({
          severity: 'error',
          code: annulus.code,
          message: `${what}: ${annulus.message}`,
          sourceId: it.id,
          path: `${path}.annulusOf`,
        });
      }
      if (it.closures && pipe.ok) {
        const innerOd = annulus ? (annulus.ok ? annulus.innerOd : annulus.innerOd) : undefined;
        const od = pipe.value.od;
        const ring = innerOd !== undefined && innerOd < od;
        primitives.push({
          id: `${id}:closures`,
          kind: ring ? 'annulus' : 'plate-circle',
          params: ring ? { od, id: innerOd, t: it.closures.thickness } : { d: od, t: it.closures.thickness },
          qty: it.closures.count,
          form: 'plate',
          note: `${it.closures.count} end closure${it.closures.count === 1 ? '' : 's'}`,
          ...(it.closures.materialSpecId !== undefined && { materialSpecId: it.closures.materialSpecId }),
        });
      }
      if (primitives.length > 0) {
        items.push({
          line: {
            id,
            source: 'piping',
            sourceId: it.id,
            label: `${it.label ?? 'Pipe run'} NPS ${it.nps} SCH ${it.schedule} × ${fmtDim(it.length)} mm`,
            category: 'piping',
            primitives,
            flags: flagsOf(it),
          },
          provenance,
        });
      }
      return;
    }

    // coil / limpet
    const half = it.kind === 'limpet';
    const tank = equipment.body.kind === 'tank';
    const placement = {
      ...(it.elementId !== undefined && !tank && { elementId: it.elementId }),
      ...(it.elevation !== undefined && {
        levelRangeMm: { from: it.elevation, to: it.elevation + (it.height ?? 0) },
      }),
    };
    if (it.elementId !== undefined && tank) {
      // A tank has no elements (ADR-0076): its coils are placed by elevation, from the top of the bottom plate.
      diagnostics.push({
        severity: 'warning',
        code: 'evaluate.element-unknown',
        message: `${what}: a tank body has no elements; the coil is placed by its elevation.`,
        sourceId: it.id,
        path: `${path}.elementId`,
      });
    } else if (it.elementId !== undefined) {
      // An unknown element is reported; the coil still counts (it only places it for liquids and the sketch).
      hostElement(
        equipment,
        it.elementId,
        { sourceId: it.id, path, what, code: 'piping.shell-missing' },
        diagnostics,
      );
    }
    if (it.turns === undefined && it.height === undefined) {
      diagnostics.push({
        severity: 'error',
        code: 'piping.turns-missing',
        message: `${what}: give the number of turns or the covered height; the ${half ? 'limpet' : 'coil'} is not weighed.`,
        sourceId: it.id,
        path: `${path}.turns`,
      });
      return;
    }
    if (!pipe.ok) return;
    const od = pipe.value.od;
    const pitch = it.pitch ?? od + DEFAULT_COIL_PITCH_ADD_MM;
    const turns = it.turns ?? it.height! / pitch;
    const id = `${it.id}:coil`;
    const params: Primitive['params'] = {
      Dm: it.meanDiameter,
      pitch,
      nps: it.nps,
      schedule: it.schedule,
      halfPipe: half ? 1 : 0,
      ...(it.turns !== undefined ? { turns: it.turns } : { H: it.height! }),
    };
    const pitchNote = it.pitch === undefined ? `pitch OD ${fmtDim(od)} + ${DEFAULT_COIL_PITCH_ADD_MM}` : '';
    items.push({
      line: {
        id,
        source: 'piping',
        sourceId: it.id,
        label: `${half ? 'Limpet coil' : 'Coil'} NPS ${it.nps} SCH ${it.schedule}, Dm ${fmtDim(it.meanDiameter)}`,
        category: 'coil',
        primitives: [
          {
            id: `${id}:coil`,
            kind: 'torus',
            params,
            qty: 1,
            form: 'pipe',
            ...(pitchNote && { note: pitchNote }),
            ...spec,
          },
        ],
        flags: flagsOf(it),
      },
      ...placement,
    });
    if (it.fluidDensity !== undefined && it.fluidDensity > 0) {
      const ID = od - 2 * pipe.value.wall;
      const L = turns * Math.hypot(Math.PI * it.meanDiameter, pitch); // mm
      const bore = (Math.PI / 4) * ID * ID * (half ? 0.5 : 1); // mm²
      const volumeM3 = (L * bore) / 1e9;
      const fid = `${it.id}:fluid`;
      items.push({
        line: {
          id: fid,
          source: 'piping',
          sourceId: it.id,
          label: `Coil fluid, ${fmtSig(volumeM3)} m³`,
          category: 'liquid',
          primitives: [
            {
              id: `${fid}:fluid`,
              kind: 'volume',
              params: { volumeM3, kgPerM3: it.fluidDensity },
              qty: 1,
              note: `L ${fmtSig(L / 1000)} m × ${half ? '½ × ' : ''}π/4 × ID ${fmtDim(ID)}²`,
            },
          ],
          flags: {},
        },
        ...placement,
      });
    }
  });
  return { items, diagnostics };
};

/** The flange catalogue row of a run's `flange` class and type, looked up once; a missing row is reported on `<path>.flange`. */
function flangeOf(
  it: PipeRun,
  datasets: DatasetResolver,
  path: string,
  diagnostics: Diagnostic[],
): { kg: number; provenance: Provenance } | undefined {
  if (!it.flange || !(it.fittings?.flange || it.fittings?.flangePair)) return undefined;
  const f = datasets.flange(DEFAULT_FLANGE_CATALOGUE, it.nps, it.flange.cls, it.flange.type);
  if (!f.ok) {
    diagnostics.push({ ...f.diagnostic, sourceId: it.id, path: `${path}.flange` });
    return undefined;
  }
  return { kg: f.value.kg, provenance: f.value.provenance };
}
