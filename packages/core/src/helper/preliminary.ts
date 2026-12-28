// Preliminary thickness of a whole equipment from its datasheet conditions (docs/KERNEL.md §20.4, ADR-0138): every
// thickness the user left open is filled from the design pressure and temperature, the material and a practical
// minimum, and filled again when one of them changes. What cannot be worked out stays open with the reason; nothing
// is guessed. Pressure MPa gauge, temperature °C, stress MPa, lengths mm. Pure.
import { createDatasetResolver, type DatasetResolver } from '../datasets/resolve';
import { bodyBindings } from '../evaluate/bindings';
import type { EvaluationContext } from '../evaluate/equipment';
import { DEFAULT_TEMA_STACK } from '../exchanger/tema';
import { exchangerSideElements } from '../exchanger/sides';
import { fmtDim } from '../geometry/format';
import { headGeometry, type HeadType } from '../geometry/heads';
import { createMaterialResolver } from '../materials/resolve';
import type { Element, Equipment, TankBody, ThicknessHelperRecord } from '../model/equipment';
import type { Diagnostic } from '../model/lines';
import { allowableStress, stressSpecs } from './stress';
import { quickThickness, thicknessHelperGeometry, HELPER_MIN_THICKNESS_MM } from './thickness';
import { VACUUM_MAX_TEMP_C, vacuumCylinderMm, vacuumHeadMm } from './vacuum';

/** Joint efficiency when the datasheet gives none (spot radiography). */
const JOINT_EFFICIENCY = 0.85;
/** Corrosion allowance of carbon and low-alloy steel when the datasheet gives none, mm; other materials 0. */
const CORROSION_MM = 3;
/** Families the carbon and low-alloy rules apply to (ids of the `materials` dataset). */
const LOW_ALLOY = new Set(['cs', 'ltcs', 'crmo', 'castings']);
/** Families the buckling formulas are not used for: their elastic modulus is not that of steel. */
const NOT_STEEL = new Set(['nickel', 'titanium', 'copper', 'aluminium', 'castings']);
/** An upright vessel is a column above this tangent length ÷ diameter. */
const COLUMN_L_OVER_D = 5;
const SKIRT_MIN_MM = 6;
/** Plates a high-alloy vessel is made of below a series that starts at 5 or 6 mm. */
const THIN_PLATES_MM = [3, 4, 5];

const TANK_STRESS_MPA = 145;
/** API 650 Appendix A: that stress goes with joint efficiency 0.85 up to this shell thickness, mm. */
const TANK_SPOT_MAX_MM = 13;
/** Limit of the one-foot method, m (API 650 5.6.3). */
const ONE_FOOT_MAX_D_M = 61;
/** Above this a tank needs more than the shell formula (API 650 1.1, Appendix F), MPa and °C. */
const TANK_MAX_PRESSURE_MPA = 0.018;
const TANK_MAX_TEMP_C = 93;

/**
 * Smallest plate used in practice for a shell or head, mm, corrosion allowance included (KERNEL §20.4). Carbon and
 * low-alloy steel: 6 mm, and D/1000 + 1.5 + CA (+ 2.5 from D 2400 up); other materials: 3 mm, and D/1000 + 2.5 + CA
 * above D 1500; columns 8 mm. The 6 and 8 mm hold up to 3 mm corrosion allowance and grow with more.
 */
export function practicalMinimumMm(o: {
  diameterMm: number;
  lowAlloy: boolean;
  corrosionAllowanceMm: number;
  column?: boolean | undefined;
}): number {
  const { diameterMm: D, corrosionAllowanceMm: CA } = o;
  const extra = Math.max(0, CA - 3);
  const flat = o.column ? 8 + extra : o.lowAlloy ? 6 + extra : 3;
  if (o.lowAlloy) return Math.max(flat, D / 1000 + (D < 2400 ? 1.5 : 2.5) + CA);
  return D > 1500 ? Math.max(flat, D / 1000 + 2.5 + CA) : flat;
}

/**
 * The row of the allowable-stress table for a plate material: the same name, or for a dual grade (`304/304L`) the one
 * of its grades with the lower stress at `tempC`, or the grade without the N of a normalised plate (`Gr.70N`).
 * `undefined`: the table has none.
 */
export function preliminaryStressSpec(
  datasets: Pick<DatasetResolver, 'rows'>,
  specName: string,
  tempC: number,
): string | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
  const listed = stressSpecs(datasets);
  const find = (name: string) => listed.find((s) => norm(s) === norm(name));
  const exact = find(specName) ?? (/gr\.?\s*\d+n$/i.test(specName) ? find(specName.slice(0, -1)) : undefined);
  if (exact) return exact;
  const dual = /^(.*\s)(\S+)\/(\S+)$/.exec(specName);
  if (!dual) return undefined;
  const grades = [find(dual[1]! + dual[2]!), find(dual[1]! + dual[3]!)];
  if (grades.some((g) => g === undefined)) return undefined;
  const stress = (g: string) => {
    const r = allowableStress(datasets, g, tempC);
    return r.ok ? r.value.stressMPa : Infinity;
  };
  const [a, b] = grades as [string, string];
  return stress(a) <= stress(b) ? a : b;
}

const plateAtLeast = (t: number, series: readonly number[]): number =>
  series.find((p) => p >= t - 1e-9) ?? Math.ceil(t * 10 - 1e-7) / 10;

/**
 * Course thicknesses of an atmospheric tank, bottom first, mm (KERNEL §20.4): t = 4.9·D·(H − 0.3)·G/(E·145) + CA with D
 * and H in m, H from the bottom of the course to the top of the shell, G at least 1, E 0.85 and, when that needs plate
 * above 13 mm, E 1.0 (fully radiographed); not below 6 mm up to D 36 m, 8 mm up to 60 m, 10 mm above. Then the next plate.
 */
export function tankCourseThicknessMm(o: {
  diameterMm: number;
  courseHeightsMm: readonly number[];
  specificGravity: number;
  corrosionAllowanceMm: number;
  plateSeriesMm: readonly number[];
}): { thicknessMm: number[]; requiredMm: number[]; jointEfficiency: number; minimumMm: number } {
  const D = o.diameterMm / 1000;
  const minimumMm = D < 36 ? 6 : D <= 60 ? 8 : 10;
  const G = Math.max(1, o.specificGravity);
  const at = (E: number) => {
    const requiredMm = o.courseHeightsMm.map((_, i) => {
      const H = o.courseHeightsMm.slice(i).reduce((a, h) => a + h, 0) / 1000;
      return (4.9 * D * Math.max(0, H - 0.3) * G) / (E * TANK_STRESS_MPA) + o.corrosionAllowanceMm;
    });
    const thicknessMm = requiredMm.map((t) => plateAtLeast(Math.max(t, minimumMm), o.plateSeriesMm));
    return { thicknessMm, requiredMm, jointEfficiency: E, minimumMm };
  };
  const spot = at(JOINT_EFFICIENCY);
  return Math.max(...spot.thicknessMm) <= TANK_SPOT_MAX_MM ? spot : at(1);
}

export interface PreliminaryThickness {
  /** The equipment with every open thickness filled; the same object when nothing changed. */
  equipment: Equipment;
  /** Why a thickness is still open, and what a filled one leaves out. */
  diagnostics: Diagnostic[];
}

/**
 * The corrosion allowance (mm) and joint efficiency an equipment is worked out with: its own, else the defaults for its
 * plate (KERNEL §20.4).
 */
export function designInUse(
  ctx: EvaluationContext,
  equipment: Equipment,
): { corrosionAllowance: number; jointEfficiency: number } {
  const family = createMaterialResolver(ctx.materials, {
    project: ctx.project.settings.formDefaults,
    equipment: equipment.formDefaultsOverride,
  })({ form: 'plate' }).material?.familyId;
  return {
    corrosionAllowance:
      equipment.design?.corrosionAllowance ??
      (family === undefined || LOW_ALLOY.has(family) ? CORROSION_MM : 0),
    jointEfficiency: equipment.design?.jointEfficiency ?? JOINT_EFFICIENCY,
  };
}

/** The app fills this thickness: it did before, or the equipment has design conditions and none was typed. */
const isOpen = (e: { thickness: number; autoThickness?: string | undefined }, design: boolean): boolean =>
  e.autoThickness !== undefined || (design && e.thickness === 0);

const mm1 = (t: number) => fmtDim(Math.round(t * 10) / 10);

/**
 * Fills the open thicknesses of `equipment` (KERNEL §20.4, ADR-0138): shells, channels, dished heads and cones from
 * the design conditions of their side; an exchanger's flat cover as 3 × the channel; a skirt as the shell, its
 * outside diameter following; tank courses by the one-foot method. Never touches a typed thickness, never throws.
 */
export function preliminaryThickness(ctx: EvaluationContext, equipment: Equipment): PreliminaryThickness {
  const { body, design } = equipment;
  const diagnostics: Diagnostic[] = [];
  const note = (severity: Diagnostic['severity'], code: string, message: string, path: string) => {
    if (diagnostics.some((d) => d.message === message)) return;
    diagnostics.push({ severity, code: `preliminary.${code}`, message, sourceId: equipment.id, path });
  };
  if (body.kind === 'custom' || equipment.type === 'hairpin') return { equipment, diagnostics };

  const { settings } = ctx.project;
  const materialOf = createMaterialResolver(ctx.materials, {
    project: settings.formDefaults,
    equipment: equipment.formDefaultsOverride,
  });
  const plate = (ref: string | undefined) => materialOf({ form: 'plate', ...(ref ? { ref } : {}) }).material;
  const isLowAlloy = (familyId: string | undefined) => familyId === undefined || LOW_ALLOY.has(familyId);
  const corrosion = (lowAlloy: boolean) => design?.corrosionAllowance ?? (lowAlloy ? CORROSION_MM : 0);

  if (body.kind === 'tank') {
    if (!body.courses.some((c) => c.autoThickness !== undefined)) return { equipment, diagnostics };
    const courses = tankCourses(
      body,
      equipment,
      settings.plateSeriesMm,
      corrosion(isLowAlloy(plate(body.courses[0]?.materialSpecId)?.familyId)),
    );
    if (body.diameter / 1000 > ONE_FOOT_MAX_D_M)
      note(
        'warning',
        'tank-diameter',
        `The preliminary shell thickness is for tanks up to ${ONE_FOOT_MAX_D_M} m diameter. Check it.`,
        'body.courses',
      );
    if ((design?.pressureMPa ?? 0) > TANK_MAX_PRESSURE_MPA)
      note(
        'warning',
        'tank-pressure',
        'The design pressure is above 18 kPa, too high for an atmospheric tank. The preliminary thickness covers the liquid only.',
        'body.courses',
      );
    if ((design?.tempC ?? 0) > TANK_MAX_TEMP_C)
      note(
        'warning',
        'tank-temperature',
        `The design temperature is above ${TANK_MAX_TEMP_C} °C. The preliminary shell thickness does not allow for it.`,
        'body.courses',
      );
    const same = courses.every((c, i) => c === body.courses[i]);
    return { equipment: same ? equipment : { ...equipment, body: { ...body, courses } }, diagnostics };
  }

  const elements = body.elements;
  if (!elements.some((e) => isOpen(e, design !== undefined))) return { equipment, diagnostics };

  const datasets = createDatasetResolver(ctx.datasetIndex, ctx.datasetLayers);
  const sides = body.kind === 'exchanger' ? exchangerSideElements(body) : undefined;
  const tubeSide = (i: number): boolean =>
    sides !== undefined && (sides.front.includes(i) || (sides.rearSide === 'tube' && sides.rear.includes(i)));
  const b = bodyBindings(body);
  const column =
    body.kind === 'vessel' &&
    body.orientation === 'vertical' &&
    (b['body.length'] ?? 0) > COLUMN_L_OVER_D * (b['shell.ID'] ?? Infinity);
  let filledByPressure = false;
  /** A part the vacuum could not be worked out for, and one it decided. */
  let vacuumOpen = false;
  let vacuumRings = false;

  /** One pressure part from the conditions of its side. */
  const pressurePart = (e: Element, i: number): Element => {
    const path = `body.elements.${i}.thickness`;
    const open = blank(e);
    if (!(e.diameter > 0)) return open;
    const tube = tubeSide(i);
    // `FV` alone: no pressure inside.
    const P =
      (tube ? design?.tubePressureMPa : undefined) ?? design?.pressureMPa ?? (design?.vacuum ? 0 : undefined);
    const T = (tube ? design?.tubeTempC : undefined) ?? design?.tempC;
    if (P === undefined || T === undefined) {
      const what =
        P === undefined ? (T === undefined ? 'pressure and temperature' : 'pressure') : 'temperature';
      note(
        'error',
        'conditions-missing',
        `Thickness is open: enter the design ${what}, or type the thickness.`,
        path,
      );
      return open;
    }
    // A channel barrel is a cylinder; the helper itself keeps spools out because most are bought as pipe.
    const g = thicknessHelperGeometry(e.type === 'spool' ? { ...e, type: 'shell' } : e);
    if (!g.ok) {
      note(
        'error',
        'not-sized',
        e.type === 'cone'
          ? 'Thickness of the cone is open: enter both diameters and its height.'
          : 'Thickness is open: type the thickness of the flat head.',
        path,
      );
      return open;
    }
    const material = plate(e.materialSpecId);
    const name = material?.specName ?? 'the material';
    const lowAlloy = isLowAlloy(material?.familyId);
    const CA = corrosion(lowAlloy);
    const D = Math.max(e.diameter, e.diameter2 ?? 0);
    const practical = practicalMinimumMm({ diameterMm: D, lowAlloy, corrosionAllowanceMm: CA, column });
    const steel = material?.familyId === undefined || !NOT_STEEL.has(material.familyId);
    const vacuum =
      design?.vacuum && steel && T <= VACUUM_MAX_TEMP_C
        ? vacuumThickness(elements, i, CA, body.kind === 'exchanger')
        : undefined;
    if (design?.vacuum && !vacuum) vacuumOpen = true;
    // What the vacuum asks for counts like a minimum: the thicker of the two wins.
    const minimumMm = Math.max(practical, vacuum?.mm ?? 0);
    const byVacuum = vacuum !== undefined && vacuum.mm > practical ? vacuum : undefined;
    const words = (required: number) => {
      if (!byVacuum || required > minimumMm + 1e-9) return autoText(P, T, required, minimumMm, CA);
      if (byVacuum.lengthMm !== undefined) vacuumRings = true;
      return vacuumText(byVacuum, CA);
    };
    const first = settings.plateSeriesMm[0] ?? 0;
    const series = lowAlloy
      ? settings.plateSeriesMm
      : [...THIN_PLATES_MM.filter((t) => t < first), ...settings.plateSeriesMm];
    const spec = material && preliminaryStressSpec(datasets, material.specName, T);
    const stress = spec === undefined ? undefined : allowableStress(datasets, spec, T);
    if (!spec || !stress?.ok) {
      if (P === 0) {
        // Atmospheric: the practical minimum decides, whatever the stress.
        const required = Math.max(minimumMm, HELPER_MIN_THICKNESS_MM + CA);
        filledByPressure = true;
        return fill(e, plateAtLeast(required, series), words(required), undefined);
      }
      const known =
        spec !== undefined && stress && !stress.ok && stress.diagnostic.code === 'helper.stress-above-table';
      note(
        'error',
        'stress-missing',
        known
          ? `Thickness is open: the stress table for ${name} ends below ${fmtDim(T)} °C. Type the thickness, or add the stress in the data book.`
          : `Thickness is open: there is no allowable stress for ${name}. Type the thickness, or add the stress in the data book.`,
        path,
      );
      return open;
    }
    const r = quickThickness(
      {
        geometry: g.geometry,
        designPressureMPa: P,
        designTempC: T,
        stress: { spec },
        jointEfficiency: design?.jointEfficiency ?? JOINT_EFFICIENCY,
        corrosionAllowance: CA,
        plateSeriesMm: series,
        minimumMm,
        ...(byVacuum && { minimumName: vacuumName(byVacuum) }),
      },
      { datasets, sourceId: e.id },
    );
    for (const d of r.diagnostics) diagnostics.push({ ...d, path });
    if (!r.record) return open;
    filledByPressure = true;
    return fill(e, r.record.selectedThickness, words(r.record.requiredThickness), r.record);
  };

  const next = elements.map((e, i) =>
    isOpen(e, design !== undefined) && !['skirt', 'head-flat', 'girth-flange'].includes(e.type)
      ? pressurePart(e, i)
      : e,
  );
  // What follows another part, once that one is known.
  elements.forEach((e, i) => {
    if (!isOpen(e, design !== undefined)) return;
    if (e.type === 'head-flat') {
      if (body.kind !== 'exchanger') {
        next[i] = pressurePart(e, i);
        return;
      }
      const joined = next[i + 1]?.type === 'spool' || i === 0 ? next[i + 1] : next[i - 1];
      const t = joined?.thickness ?? 0;
      const k = DEFAULT_TEMA_STACK.flatCoverThicknessFactor;
      next[i] =
        t > 0
          ? fill(
              e,
              plateAtLeast(k * t, settings.plateSeriesMm),
              `Preliminary: ${k} × the ${mm1(t)} mm it closes, next plate. Not calculated.`,
              undefined,
            )
          : blank(e);
    } else if (e.type === 'skirt') {
      const at = next.findIndex((x) => x.type === 'shell');
      const shell = next[at];
      const was = elements[at];
      const t =
        shell && shell.thickness > 0
          ? plateAtLeast(Math.max(shell.thickness, SKIRT_MIN_MM), settings.plateSeriesMm)
          : 0;
      let skirt =
        t > 0
          ? fill(
              e,
              t,
              `Preliminary: as the shell, at least ${SKIRT_MIN_MM} mm. Wind and earthquake not checked.`,
              undefined,
            )
          : blank(e);
      // A skirt made flush with the shell stays flush when the shell gets thicker.
      if (shell && was && shell.diameterBasis === 'ID' && e.diameterBasis === 'OD') {
        const flush = was.diameter + 2 * was.thickness;
        const od = shell.diameter + 2 * shell.thickness;
        if (od !== flush) {
          if (Math.abs(e.diameter - flush) <= 1) skirt = { ...skirt, diameter: od };
          if (e.diameter2 !== undefined && Math.abs(e.diameter2 - flush) <= 1)
            skirt = { ...skirt, diameter2: od };
        }
      }
      next[i] = skirt;
    }
  });

  if (filledByPressure) {
    if (vacuumOpen)
      note(
        'warning',
        'vacuum',
        `The preliminary thickness covers internal pressure only: full vacuum is worked out for steel up to ${VACUUM_MAX_TEMP_C} °C. Check it: vacuum often needs thicker plate or stiffening rings.`,
        'design.vacuum',
      );
    if (vacuumRings)
      note(
        'info',
        'vacuum-rings',
        'Full vacuum decides the shell thickness, worked out without stiffening rings. With rings a long shell can be thinner.',
        'design.vacuum',
      );
    if (body.kind === 'vessel' && (body.jackets?.length ?? 0) > 0)
      note(
        'warning',
        'jacket',
        'The preliminary thickness does not include the pressure in the jacket.',
        'body.jackets',
      );
    if (equipment.type === 'silo')
      note(
        'warning',
        'silo',
        'The preliminary thickness does not include the push of the stored material.',
        'body.elements',
      );
  }
  const same = next.every((e, i) => e === elements[i]);
  return { equipment: same ? equipment : { ...equipment, body: { ...body, elements: next } }, diagnostics };
}

interface VacuumThickness {
  /** Required thickness, corrosion allowance included, mm. */
  mm: number;
  /** Length between the supports of a cylinder; absent for a head. */
  lengthMm?: number;
}

const vacuumName = (v: VacuumThickness): string =>
  v.lengthMm === undefined
    ? 'full vacuum'
    : `full vacuum over ${fmtDim(Math.round(v.lengthMm))} mm without stiffening rings`;

const vacuumText = (v: VacuumThickness, CA: number): string =>
  `Preliminary, from ${vacuumName(v)}: ${mm1(v.mm)} mm${CA > 0 ? ` with ${fmtDim(CA)} mm corrosion allowance` : ''}, next plate.`;

/**
 * Thickness element `i` needs for full vacuum (KERNEL §20.4). A head or sphere as a part of a sphere. A shell, barrel
 * or cone as a cylinder of its larger diameter; its length runs over all cylinders and cones up to the heads, with the
 * straight flange and a third of the depth of each head. In an exchanger the tubesheets hold the shell, so channels
 * and shell are taken apart. `undefined` for a part without a diameter or length.
 */
function vacuumThickness(
  elements: readonly Element[],
  i: number,
  corrosionAllowanceMm: number,
  exchanger: boolean,
): VacuumThickness | undefined {
  const e = elements[i]!;
  const inside = (d: number, t: number) => (e.diameterBasis === 'OD' ? d : d + 2 * t);
  if (e.type === 'sphere-shell' || e.type.startsWith('head-')) {
    const radius = (t: number) =>
      e.type === 'head-ellip'
        ? 0.9 * inside(e.diameter, t)
        : e.type === 'head-tori'
          ? (e.crownRadius ?? e.diameter) + t
          : inside(e.diameter, t) / 2;
    // The outside radius follows from the thickness it gives; the second pass is within 0.1 mm.
    const first = vacuumHeadMm({ outsideRadiusMm: radius(0), corrosionAllowanceMm });
    return { mm: vacuumHeadMm({ outsideRadiusMm: radius(first), corrosionAllowanceMm }) };
  }
  const isBarrel = (x: Element | undefined): boolean => {
    if (!x) return false;
    if (!exchanger) return ['shell', 'cone', 'spool', 'girth-flange'].includes(x.type);
    return e.type === 'spool' ? x.type === 'spool' : x.type === 'shell' || x.type === 'cone';
  };
  let lengthMm = 0;
  const walk = (from: number, step: 1 | -1) => {
    let k = from;
    for (; isBarrel(elements[k]); k += step) lengthMm += elements[k]!.length ?? 0;
    const end = elements[k];
    if (end?.type.startsWith('head-') && end.type !== 'head-flat' && end.diameter > 0) {
      const g = headGeometry({
        type: end.type as HeadType,
        diameter: end.diameter,
        thickness: 1,
        crownRadius: end.crownRadius,
        knuckleRadius: end.knuckleRadius,
      });
      lengthMm += (end.straightFlange ?? 0) + g.depthMm / 3;
    }
  };
  walk(i, 1);
  walk(i - 1, -1);
  const D = Math.max(e.diameter, e.diameter2 ?? 0);
  if (!(lengthMm > 0) || !(D > 0)) return undefined;
  return { mm: vacuumCylinderMm({ insideDiameterMm: D, lengthMm, corrosionAllowanceMm }), lengthMm };
}

function autoText(P: number, T: number, required: number, minimum: number, CA: number): string {
  const byMinimum = required <= minimum + 1e-9;
  const head =
    P === 0
      ? 'Preliminary, atmospheric'
      : `Preliminary, from ${fmtDim(Math.round(P * 1e4) / 1e4)} MPa at ${mm1(T)} °C`;
  const ca = CA > 0 ? ` with ${fmtDim(CA)} mm corrosion allowance` : '';
  return byMinimum
    ? `${head}: ${mm1(minimum)} mm, the practical minimum for this diameter${ca}, next plate.`
    : `${head}: ${mm1(required)} mm${ca}, next plate.`;
}

/** Same thickness and words as before → the same object, so an evaluation that changes nothing is no edit. */
function fill(
  e: Element,
  thickness: number,
  autoThickness: string,
  record: ThicknessHelperRecord | undefined,
): Element {
  const { thicknessFromHelper: old, ...rest } = e;
  if (e.thickness === thickness && e.autoThickness === autoThickness && old?.calcLine === record?.calcLine)
    return e;
  return { ...rest, thickness, autoThickness, ...(record ? { thicknessFromHelper: record } : {}) };
}

function blank(e: Element): Element {
  if (e.thickness === 0 && e.autoThickness === undefined && e.thicknessFromHelper === undefined) return e;
  const { thicknessFromHelper: _record, autoThickness: _auto, ...rest } = e;
  return { ...rest, thickness: 0 };
}

function tankCourses(
  body: TankBody,
  equipment: Equipment,
  plateSeriesMm: readonly number[],
  corrosionAllowanceMm: number,
): TankBody['courses'] {
  const density = Math.max(0, ...equipment.liquids.map((l) => l.density));
  const G = Math.max(1, density / 1000);
  const r = tankCourseThicknessMm({
    diameterMm: body.diameter,
    courseHeightsMm: body.courses.map((c) => c.height),
    specificGravity: G,
    corrosionAllowanceMm,
    plateSeriesMm,
  });
  return body.courses.map((c, i) => {
    if (c.autoThickness === undefined) return c;
    const thickness = r.thicknessMm[i]!;
    const required = r.requiredMm[i]!;
    const autoThickness =
      required > r.minimumMm
        ? `Preliminary, from the liquid above (specific gravity ${fmtDim(Math.round(G * 1000) / 1000)}, ${TANK_STRESS_MPA} MPa, joint efficiency ${r.jointEfficiency}): ${mm1(required)} mm with ${fmtDim(corrosionAllowanceMm)} mm corrosion allowance, next plate.`
        : `Preliminary: ${r.minimumMm} mm, the minimum for this diameter, next plate.`;
    return c.thickness === thickness && c.autoThickness === autoThickness
      ? c
      : { ...c, thickness, autoThickness };
  });
}

/**
 * After an edit (KERNEL §20.4): a filled thickness the user typed over, or worked out in the thickness window, is
 * theirs from now on; the others are filled again. `before` is the equipment before the edit, absent for a new one.
 */
export function settlePreliminaryThickness(
  ctx: EvaluationContext,
  before: Equipment | undefined,
  after: Equipment,
): Equipment {
  return preliminaryThickness(ctx, before && before !== after ? releaseTyped(before, after) : after)
    .equipment;
}

function releaseTyped(before: Equipment, after: Equipment): Equipment {
  const { body } = after;
  const was = before.body;
  const mine = <T extends { autoThickness?: string | undefined }>(x: T): T => {
    const { autoThickness: _auto, ...rest } = x;
    return rest as T;
  };
  if (body.kind === 'tank') {
    if (was.kind !== 'tank' || was.courses.length !== body.courses.length || was.courses === body.courses)
      return after;
    let changed = false;
    const courses = body.courses.map((c, i) => {
      const w = was.courses[i]!;
      if (c.autoThickness === undefined || w.autoThickness !== c.autoThickness || w.thickness === c.thickness)
        return c;
      changed = true;
      return mine(c);
    });
    return changed ? { ...after, body: { ...body, courses } } : after;
  }
  if (
    body.kind === 'custom' ||
    was.kind === 'custom' ||
    was.kind === 'tank' ||
    was.elements === body.elements
  )
    return after;
  const old = new Map(was.elements.map((e) => [e.id, e]));
  let changed = false;
  const elements = body.elements.map((e) => {
    const w = old.get(e.id);
    if (!w || e.autoThickness === undefined || e.autoThickness !== w.autoThickness) return e;
    const typed = w.thickness !== e.thickness;
    const worked =
      e.thicknessFromHelper !== undefined &&
      e.thicknessFromHelper.calcLine !== w.thicknessFromHelper?.calcLine;
    if (!typed && !worked) return e;
    changed = true;
    return mine(e);
  });
  return changed ? { ...after, body: { ...body, elements } } : after;
}
