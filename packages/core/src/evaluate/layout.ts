// Body layout (docs/KERNEL.md §16.8, ADR-0032, PRD §8.2): where each element of a vessel or exchanger stack
// sits along the axis and the outline the sketch draws. Elevations in mm from the first tangent line, the
// datum of liquid levels (DATA-MODEL §4 `LiquidSpec.levelMm`) and part instances (`PartInstance.elevation`).
// Pure geometry: no weights. The outline is the outside surface; a 2:1 ellipsoidal head's outside is drawn as
// an ellipse with both semi-axes grown by t (an approximation for the sketch only, never for a weight).
import { HEAD_TYPES, type HeadGeometry, type HeadType } from '../geometry/heads';
import type { Element, ElementType } from '../model/equipment';
import type { ProjectSettings } from '../model/settings';
import { elementDiameters, elementHeadGeometry } from './elements';

/** A point of an element outline: axial position z (mm, from the datum) and outside radius r (mm). */
export interface OutlinePoint {
  z: number;
  r: number;
}

export interface ElementLayout {
  elementId: string;
  /** Position in `body.elements`. */
  index: number;
  type: ElementType;
  /** Axial extent, mm from the datum; `start ≤ end`. */
  start: number;
  end: number;
  /** Outside profile from `start` to `end`, z ascending; the sketch mirrors it about the axis. */
  outline: OutlinePoint[];
  /** False when the element's dimensions are missing or invalid: it is laid out with what is known. */
  valid: boolean;
}

export interface BodyLayout {
  orientation: 'vertical' | 'horizontal';
  elements: ElementLayout[];
  /** Head tangent lines (dish / straight-flange junctions), mm from the datum, ascending. */
  tangentLines: number[];
  /** Lowest / highest axial position of any element, mm. */
  min: number;
  max: number;
  /** Largest outside radius, mm. */
  maxRadius: number;
}

/** Points per circular or elliptical arc of an outline. */
export const OUTLINE_ARC_POINTS = 16;

const isHeadType = (type: ElementType): type is HeadType => (HEAD_TYPES as readonly string[]).includes(type);
const pos = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Outside profile of a dish that faces −z, its tangent line at z = 0, from the apex (r = 0) to r = Ri + t:
 * hemispherical (sphere R + t), 2:1 ellipsoidal (semi-axes R + t, D/4 + t), torispherical (crown Rc + t
 * centred on the axis at hc = √((Rc − rk)² − (R − rk)²), knuckle rk + t centred at (R − rk, 0): exact offsets),
 * flat (a plate of thickness t). Inside dimensions from `headGeometry` (KERNEL §2.1).
 */
export function dishOutline(g: HeadGeometry): OutlinePoint[] {
  const R = g.insideDiameterMm / 2;
  const t = g.thicknessMm;
  const n = OUTLINE_ARC_POINTS;
  const pts: OutlinePoint[] = [];
  const arc = (from: number, to: number, at: (b: number) => OutlinePoint, skipFirst = false) => {
    for (let i = skipFirst ? 1 : 0; i <= n; i++) pts.push(at(from + ((to - from) * i) / n));
  };
  switch (g.type) {
    case 'head-hemi':
      arc(0, Math.PI / 2, (b) => ({ z: -(R + t) * Math.cos(b), r: (R + t) * Math.sin(b) }));
      break;
    case 'head-ellip':
      arc(0, Math.PI / 2, (b) => ({ z: -(g.depthMm + t) * Math.cos(b), r: (R + t) * Math.sin(b) }));
      break;
    case 'head-tori': {
      const Rc = g.crownRadiusMm ?? 0;
      const rk = g.knuckleRadiusMm ?? 0;
      const hc = Math.sqrt(Math.max(0, (Rc - rk) ** 2 - (R - rk) ** 2));
      const alpha = Rc - rk > 0 ? Math.asin(Math.min(1, (R - rk) / (Rc - rk))) : Math.PI / 2;
      arc(0, alpha, (b) => ({ z: hc - (Rc + t) * Math.cos(b), r: (Rc + t) * Math.sin(b) }));
      arc(
        alpha,
        Math.PI / 2,
        (b) => ({ z: -(rk + t) * Math.cos(b), r: R - rk + (rk + t) * Math.sin(b) }),
        true,
      );
      break;
    }
    case 'head-flat':
      pts.push({ z: -t, r: 0 }, { z: -t, r: R + t }, { z: 0, r: R + t });
      break;
  }
  // Exact zeros at the ends (cos(π/2) is 6e-17).
  const last = pts[pts.length - 1]!;
  last.z = 0;
  pts[0]!.r = 0;
  return pts;
}

/**
 * Lays out a vessel or exchanger element stack (KERNEL §16.8, ADR-0032). Elements are additive along the axis
 * in stack order (ADR-0022). Datum z = 0: the tangent line of the first element if it is a head (its dish
 * below, its straight flange above), else the start of the first element. Skirts listed before the first
 * other element hang below the datum, the nearest ending at z = 0 (the skirt-to-head weld is taken at the
 * bottom tangent line), or at the top of that element when it is a cone widening upwards (a hopper, whose skirt
 * is welded at the cone-to-shell junction, ADR-0084); later skirts are stacked like any element. A head after the first element faces +z
 * (straight flange, then dish). Lengths: shell/spool/cone/skirt/girth flange `length` (absent → 0), head
 * straight flange + outside depth (depth + t), sphere shell its OD. Radii are outside radii. Mm throughout.
 */
export function bodyLayout(
  body: { orientation: 'vertical' | 'horizontal'; elements: readonly Element[] },
  settings: Pick<ProjectSettings, 'plateSeriesMm'> = { plateSeriesMm: [] },
): BodyLayout {
  const out: ElementLayout[] = new Array(body.elements.length);
  const tangentLines: number[] = [];
  const firstOther = body.elements.findIndex((e) => e.type !== 'skirt');

  const radiusOf = (e: Element, d: number | undefined): number => {
    const { od } = elementDiameters({
      diameterBasis: e.diameterBasis,
      diameter: pos(d),
      thickness: pos(e.thickness),
    });
    return Math.max(0, od / 2);
  };
  const straight = (e: Element, index: number, start: number): ElementLayout => {
    const L = pos(e.length);
    const r1 = radiusOf(e, e.diameter);
    const tapered = (e.type === 'cone' || e.type === 'skirt') && e.diameter2 !== undefined;
    const r2 = tapered ? radiusOf(e, e.diameter2) : r1;
    const lengthNeeded = e.type !== 'girth-flange';
    const valid = r1 > 0 && pos(e.thickness) > 0 && (!lengthNeeded || L > 0) && (e.type !== 'cone' || r2 > 0);
    return {
      elementId: e.id,
      index,
      type: e.type,
      start,
      end: start + L,
      outline: [
        { z: start, r: r1 },
        { z: start + L, r: r2 },
      ],
      valid,
    };
  };

  // Skirts before the first other element: downward from the datum, nearest first. When that element is a
  // cone widening upwards (a silo hopper, ADR-0084), the skirt is welded at the cone-to-shell junction and
  // surrounds the hopper: the nearest skirt ends at the cone's top instead of the datum.
  const leading = firstOther < 0 ? body.elements.length : firstOther;
  const firstEl = firstOther < 0 ? undefined : body.elements[firstOther];
  const hopper =
    leading > 0 &&
    firstEl?.type === 'cone' &&
    firstEl.diameter2 !== undefined &&
    firstEl.diameter2 > firstEl.diameter;
  let below = hopper ? pos(firstEl.length) : 0;
  for (let i = leading - 1; i >= 0; i--) {
    const e = body.elements[i]!;
    const L = pos(e.length);
    const l = straight(e, i, below - L);
    // A conical skirt runs from diameter (start, bottom) to diameter2 (end, top) like any element.
    out[i] = l;
    below -= L;
  }

  let at = 0;
  for (let i = leading; i < body.elements.length; i++) {
    const e = body.elements[i]!;
    if (isHeadType(e.type)) {
      const g = elementHeadGeometry(e as Element & { type: HeadType }, settings);
      const valid = !g.diagnostics.some((d) => d.severity === 'error') && g.insideDiameterMm > 0;
      const sf = g.straightFlangeMm;
      const dish = valid ? dishOutline(g) : [];
      const ro = valid ? g.insideDiameterMm / 2 + g.thicknessMm : radiusOf(e, e.diameter);
      if (i === leading) {
        // Bottom (left) head: dish below the datum, straight flange above it.
        const outline = [...dish, { z: sf, r: ro }];
        if (!valid) outline.splice(0, outline.length, { z: 0, r: ro }, { z: sf, r: ro });
        out[i] = {
          elementId: e.id,
          index: i,
          type: e.type,
          start: valid ? -g.outsideDepthMm : 0,
          end: sf,
          outline,
          valid,
        };
        tangentLines.push(0);
        at = sf;
      } else {
        const tl = at + sf;
        const outline: OutlinePoint[] = [{ z: at, r: ro }];
        if (valid)
          for (let k = dish.length - 1; k >= 0; k--) outline.push({ z: tl - dish[k]!.z, r: dish[k]!.r });
        else outline.push({ z: tl, r: ro });
        const end = valid ? tl + g.outsideDepthMm : tl;
        out[i] = { elementId: e.id, index: i, type: e.type, start: at, end, outline, valid };
        tangentLines.push(tl);
        at = end;
      }
      continue;
    }
    if (e.type === 'sphere-shell') {
      const ro = radiusOf(e, e.diameter);
      const outline: OutlinePoint[] = [];
      const n = 2 * OUTLINE_ARC_POINTS;
      for (let k = 0; k <= n; k++) {
        const b = (Math.PI * k) / n;
        outline.push({ z: at + ro - ro * Math.cos(b), r: ro * Math.sin(b) });
      }
      outline[0]!.r = 0;
      outline[n]!.r = 0;
      outline[n]!.z = at + 2 * ro;
      out[i] = {
        elementId: e.id,
        index: i,
        type: e.type,
        start: at,
        end: at + 2 * ro,
        outline,
        valid: ro > 0 && pos(e.thickness) > 0,
      };
      at += 2 * ro;
      continue;
    }
    const l = straight(e, i, at);
    out[i] = l;
    at = l.end;
  }

  let min = 0;
  let max = 0;
  let maxRadius = 0;
  for (const l of out) {
    min = Math.min(min, l.start);
    max = Math.max(max, l.end);
    for (const p of l.outline) maxRadius = Math.max(maxRadius, p.r);
  }
  return { orientation: body.orientation, elements: out, tangentLines, min, max, maxRadius };
}
