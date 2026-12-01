// Exchanger bundle hardware (docs/KERNEL.md §6.3, ADR-0057, PRD §9.1/§9.5): tie rods and spacers, pass partition
// plates, impingement plate and longitudinal baffle as primitives, and the floating head cover, split backing
// ring and shell expansion joint as built-in part instances bound to the shell. The builder emits primitives;
// geometry/ weighs them with the material evaluate/ resolves. Lengths mm.
import type { DatasetResolver } from '../datasets/resolve';
import { fmtDim } from '../geometry/format';
import type { Element, Equipment, ExchangerBody } from '../model/equipment';
import type { Diagnostic, LineItem, Primitive, Provenance } from '../model/lines';
import type { PartInstance } from '../model/parts';
import type { BuiltItem } from '../evaluate/builders';
import { temaConfig, type TemaLetters } from './tema';

/** Built-in part ids of the TEMA-implied bundle parts (oet-datasets `parts/`, ADR-0025). */
export const BUNDLE_PARTS = Object.freeze({
  floatingHead: 'builtin.floating-head-cover',
  backingRing: 'builtin.backing-ring',
  expansionJoint: 'builtin.expansion-joint',
} as const);

/** Line id suffixes of the bundle hardware lines: `<equipmentId>:<suffix>`. */
export const BUNDLE_LINE = Object.freeze({
  tieRods: 'tie-rods',
  partitionPlates: 'partition-plates',
  impingement: 'impingement',
  longitudinalBaffle: 'longitudinal-baffle',
  floatingHead: 'floating-head-cover',
  backingRing: 'backing-ring',
  expansionJoint: 'expansion-joint',
} as const);
export type BundleLineKey = keyof typeof BUNDLE_LINE;

/** The line id of one bundle hardware line of an exchanger, e.g. `<eq>:tie-rods`. */
export function bundleLineId(equipmentId: string, key: BundleLineKey): string {
  return `${equipmentId}:${BUNDLE_LINE[key]}`;
}

/**
 * The bundle parts a TEMA type implies (PRD §9.1, KERNEL §6.3), for the UI to seed into the body: rear S → the
 * floating head cover and the split backing ring, rear T → the cover; nothing else (an expansion joint is not
 * fitted by default). Each at qty 1 and the version `partVersion(partId)` gives (the loaded built-in); a part
 * with no version is left out. Inputs stay at the part defaults and bind to the shell ID.
 */
export function temaDefaultBundleParts(
  tema: TemaLetters,
  partVersion: (partId: string) => string | undefined,
): Pick<ExchangerBody, 'floatingHead' | 'backingRing'> {
  const cfg = temaConfig(tema);
  const out: Pick<ExchangerBody, 'floatingHead' | 'backingRing'> = {};
  const inst = (partId: string): PartInstance | undefined => {
    const v = partVersion(partId);
    return v === undefined ? undefined : { partId, partVersion: v, qty: 1 };
  };
  if (cfg?.floatingHeadCover) {
    const p = inst(BUNDLE_PARTS.floatingHead);
    if (p) out.floatingHead = p;
  }
  if (cfg?.backingRing) {
    const p = inst(BUNDLE_PARTS.backingRing);
    if (p) out.backingRing = p;
  }
  return out;
}

/** Tube OD and wall, mm; `provenance` when the wall came from a `tube.tema` row. */
export interface ExchangerTubeDims {
  odMm: number;
  wallMm: number;
  provenance?: Provenance;
}

/**
 * The exchanger tube's OD and wall, mm (DATA-MODEL §3, KERNEL §6.3): `wallBasis` `mm` → as entered; `BWG` →
 * `datasets.tube(od, gauge)` (tube.tema by OD in mm and BWG), with the row's provenance. A missing row is the
 * resolver's `dataset.*` diagnostic on path `body.tubes.wall`.
 */
export function exchangerTubeDims(
  datasets: DatasetResolver,
  tubes: ExchangerBody['tubes'],
): { ok: true; value: ExchangerTubeDims } | { ok: false; diagnostic: Diagnostic } {
  if (tubes.wallBasis === 'mm') return { ok: true, value: { odMm: tubes.od, wallMm: tubes.wall } };
  const r = datasets.tube(tubes.od, tubes.wall);
  if (!r.ok) return { ok: false, diagnostic: { ...r.diagnostic, path: 'body.tubes.wall' } };
  return { ok: true, value: { odMm: r.value.od, wallMm: r.value.wall, provenance: r.value.provenance } };
}

/**
 * TEMA checks of the bundle parts and the longitudinal baffle (KERNEL §6.3). Warnings, paths equipment-relative;
 * the tool warns and never adds a part (PRD §7):
 * - `exchanger.floating-head-missing` / `-unexpected` (`body.floatingHead`): rear S or T has a floating head
 *   cover; other rear heads do not;
 * - `exchanger.backing-ring-missing` / `-unexpected` (`body.backingRing`): rear S only;
 * - `exchanger.expansion-joint-unexpected` (`body.expansionJoint`): only fixed tubesheets (L, M, N) take one;
 * - `exchanger.longitudinal-baffle-missing` / `-unexpected` (`body.longitudinalBaffle`): shells F, G, H.
 * Nothing for an unknown shell or rear letter (`tema.letter-unknown` already reports it).
 */
export function bundleHardwareDiagnostics(body: ExchangerBody, sourceId: string): Diagnostic[] {
  const cfg = temaConfig(body.tema);
  if (!cfg) return [];
  const out: Diagnostic[] = [];
  const warn = (code: string, path: string, message: string) =>
    out.push({ severity: 'warning', code, message, sourceId, path });
  const t = cfg.designation;
  const check = (
    expected: boolean,
    present: boolean,
    what: string,
    code: string,
    path: string,
    rule: string,
  ) => {
    if (expected && !present)
      warn(`${code}-missing`, path, `TEMA ${t} has ${what}; none is entered, so it is not weighed.`);
    if (!expected && present)
      warn(
        `${code}-unexpected`,
        path,
        `TEMA ${t} has no ${what} (${rule}); the entered one is still weighed.`,
      );
  };
  check(
    cfg.floatingHeadCover,
    body.floatingHead !== undefined,
    'a floating head cover',
    'exchanger.floating-head',
    'body.floatingHead',
    'rear heads S and T only',
  );
  check(
    cfg.backingRing,
    body.backingRing !== undefined,
    'a split backing ring',
    'exchanger.backing-ring',
    'body.backingRing',
    'rear head S only',
  );
  if (!cfg.expansionJointApplicable && body.expansionJoint !== undefined) {
    warn(
      'exchanger.expansion-joint-unexpected',
      'body.expansionJoint',
      `TEMA ${t} has no shell expansion joint (fixed tubesheets L, M, N only); the entered one is still weighed.`,
    );
  }
  check(
    cfg.longitudinalBaffle,
    body.longitudinalBaffle !== undefined,
    'a longitudinal baffle',
    'exchanger.longitudinal-baffle',
    'body.longitudinalBaffle',
    'shells F, G and H only',
  );
  return out;
}

/** The channel the pass partitions sit in: the last `spool` before the first `shell`, if any. */
function frontChannel(elements: readonly Element[]): Element | undefined {
  let channel: Element | undefined;
  for (const e of elements) {
    if (e.type === 'shell') return channel;
    if (e.type === 'spool') channel = e;
  }
  return undefined;
}

const spec = (id: string | undefined) => (id === undefined ? {} : { materialSpecId: id });

/**
 * Bundle hardware of an exchanger (KERNEL §6.3, ADR-0057), all lines sourced `elements` from the equipment:
 * - `<eq>:tie-rods` (welded-internal, shell side), when `tieRods.count` > 0:
 *   `:rods` = solid bar `tube(od = d, wall = d/2, L)` × count, plate form in the baffles' material;
 *   `:spacers` = the exchanger tube (`exchangerTubeDims`) over each rod, `L − baffles.count × baffles.thickness`
 *   long (no deduction when the baffle count is not entered) × count, tube form in the tubes' material.
 *   `exchanger.spacer-fit` (warning) when d ≥ the tube bore; `exchanger.spacer-length` (error, no spacers) when
 *   the baffles use up the rod length; a tube-wall lookup failure leaves the spacers out with its diagnostic.
 * - `<eq>:partition-plates` (welded-internal, tube side): `plate-rect(length, height, t)` × count in the front
 *   channel's material (the last spool before the first shell; else the plate form-default).
 * - `<eq>:impingement`: `plate-rect(width, length, t)`; `<eq>:longitudinal-baffle`: `plate-rect(length, height,
 *   t)`; welded-internal, shell side, in the baffles' material.
 * - `floatingHead`, `backingRing`, `expansionJoint` part instances → `<eq>:floating-head-cover`,
 *   `<eq>:backing-ring`, `<eq>:expansion-joint` (the part's category), bound like any part to the first shell.
 * Plus `bundleHardwareDiagnostics`.
 */
export function bundleHardwareItems(ctx: { equipment: Equipment; datasets: DatasetResolver }): {
  items: BuiltItem[];
  diagnostics: Diagnostic[];
} {
  const { equipment, datasets } = ctx;
  const body = equipment.body;
  const items: BuiltItem[] = [];
  const diagnostics: Diagnostic[] = [];
  if (body.kind !== 'exchanger') return { items, diagnostics };
  const eq = equipment.id;
  const baffleSpec = spec(body.baffles.materialSpecId);
  const lineOf = (key: BundleLineKey, label: string, primitives: Primitive[]): LineItem => ({
    id: bundleLineId(eq, key),
    source: 'elements',
    sourceId: eq,
    label,
    category: 'welded-internal',
    primitives,
    flags: {},
  });

  // Tie rods and spacers.
  const tr = body.tieRods;
  if (tr && tr.count > 0) {
    const id = bundleLineId(eq, 'tieRods');
    const d = tr.diameter;
    const primitives: Primitive[] = [
      {
        id: `${id}:rods`,
        kind: 'tube',
        params: { od: d, wall: d / 2, L: tr.length },
        qty: tr.count,
        form: 'plate',
        ...baffleSpec,
        note: `tie rods, solid bar Ø${fmtDim(d)} (wall = d/2)`,
      },
    ];
    const provenance: Record<string, Provenance[]> = {};
    const dims = exchangerTubeDims(datasets, body.tubes);
    if (!dims.ok) {
      diagnostics.push({ ...dims.diagnostic, sourceId: eq });
    } else {
      const { odMm, wallMm } = dims.value;
      const bore = odMm - 2 * wallMm;
      if (d >= bore) {
        diagnostics.push({
          severity: 'warning',
          code: 'exchanger.spacer-fit',
          message: `Tie rod Ø${fmtDim(d)} mm does not fit inside the spacer tube bore ${fmtDim(bore)} mm (${fmtDim(odMm)} − 2 × ${fmtDim(wallMm)}); spacers are still weighed as tube.`,
          sourceId: eq,
          path: 'body.tieRods.diameter',
        });
      }
      const nb = body.baffles.count;
      const tb = body.baffles.thickness;
      const L = nb === undefined ? tr.length : tr.length - nb * tb;
      const how =
        nb === undefined
          ? `spacers ${fmtDim(L)} long (baffle count not entered: no baffle deduction)`
          : `spacers ${fmtDim(tr.length)} − ${nb} × ${fmtDim(tb)} = ${fmtDim(L)} long`;
      if (!(L > 0)) {
        diagnostics.push({
          severity: 'error',
          code: 'exchanger.spacer-length',
          message: `Tie rods ${fmtDim(tr.length)} mm long leave no spacer length after ${nb} baffles × ${fmtDim(tb)} mm; spacers are not weighed.`,
          sourceId: eq,
          path: 'body.tieRods.length',
        });
      } else {
        const pid = `${id}:spacers`;
        primitives.push({
          id: pid,
          kind: 'tube',
          params: { od: odMm, wall: wallMm, L },
          qty: tr.count,
          form: 'tube',
          ...spec(body.tubes.materialSpecId),
          note: `${how}, exchanger tube`,
        });
        if (dims.value.provenance) provenance[pid] = [dims.value.provenance];
      }
    }
    const line = lineOf('tieRods', `Tie rods × ${tr.count} + spacers`, primitives);
    items.push(Object.keys(provenance).length > 0 ? { line, provenance } : { line });
  }

  // Pass partition plates (tube side, in the front channel).
  const pp = body.partitionPlates;
  if (pp && pp.count > 0) {
    const id = bundleLineId(eq, 'partitionPlates');
    const ch = frontChannel(body.elements);
    items.push({
      line: lineOf('partitionPlates', `Pass partition plates × ${pp.count}`, [
        {
          id: `${id}:plate`,
          kind: 'plate-rect',
          params: { w: pp.length, h: pp.height, t: pp.thickness },
          qty: pp.count,
          form: 'plate',
          ...spec(ch?.materialSpecId),
          note: 'pass partition plate',
        },
      ]),
      side: 'tube',
      ...(ch ? { elementId: ch.id } : {}),
    });
  }

  // Impingement plate and longitudinal baffle (shell side).
  const ip = body.impingement;
  if (ip) {
    items.push({
      line: lineOf('impingement', 'Impingement plate', [
        {
          id: `${bundleLineId(eq, 'impingement')}:plate`,
          kind: 'plate-rect',
          params: { w: ip.width, h: ip.length, t: ip.thickness },
          qty: 1,
          form: 'plate',
          ...baffleSpec,
          note: 'impingement plate',
        },
      ]),
    });
  }
  const lb = body.longitudinalBaffle;
  if (lb) {
    items.push({
      line: lineOf('longitudinalBaffle', 'Longitudinal baffle', [
        {
          id: `${bundleLineId(eq, 'longitudinalBaffle')}:plate`,
          kind: 'plate-rect',
          params: { w: lb.length, h: lb.height, t: lb.thickness },
          qty: 1,
          form: 'plate',
          ...baffleSpec,
          note: 'longitudinal baffle',
        },
      ]),
    });
  }

  // Built-in parts (part instances; evaluate/ expands them with the shell bindings).
  const parts: [BundleLineKey, PartInstance | undefined, string][] = [
    ['floatingHead', body.floatingHead, 'Floating head cover'],
    ['backingRing', body.backingRing, 'Split backing ring'],
    ['expansionJoint', body.expansionJoint, 'Shell expansion joint'],
  ];
  for (const [key, instance, label] of parts) {
    if (!instance) continue;
    items.push({
      part: {
        instance,
        id: bundleLineId(eq, key),
        source: 'elements',
        sourceId: eq,
        path: `body.${key}`,
        label,
      },
      ...(instance.elementId !== undefined ? { elementId: instance.elementId } : {}),
    });
  }

  diagnostics.push(...bundleHardwareDiagnostics(body, eq));
  return { items, diagnostics };
}
