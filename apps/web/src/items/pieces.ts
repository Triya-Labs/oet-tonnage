// The pieces of an attachment or internal, each drawn to scale (M9 step 5, ADR-0135), and which size of the sheet each
// dimension is. The numbers are the kernel's expansion of the part; nothing here computes a weight.
import {
  expandPart,
  type Part,
  type PartUseResult,
  type Primitive,
  type UnitSystem,
} from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { pictureOf, type Dim, type Picture } from '../customparts/picture';
import { numberText, unitText } from '../customparts/sheet';
import { shapeOf } from '../customparts/shapes';

export interface PieceDim extends Dim {
  /** The size of the sheet this dimension shows. */
  input?: string;
}
export interface PieceSize {
  label: string;
  text: string;
  input?: string;
}
export interface ItemPiece {
  id: string;
  name: string;
  /** Per item; negative for what is cut out. */
  qty: number;
  shape: string | undefined;
  section: string | undefined;
  picture?: Picture & { dims: PieceDim[] };
  /** The sizes the picture does not show: thickness, length of a bar. */
  more: PieceSize[];
}

const NAMES = /[A-Za-z_][A-Za-z0-9_]*/g;

/** The size of the sheet a dimension is: the input the param is, else one the piece reads with the same value. */
function inputFor(
  mm: number,
  param: unknown,
  reads: readonly string[],
  values: ReadonlyMap<string, number>,
): string | undefined {
  const near = (name: string) => Math.abs((values.get(name) ?? NaN) - mm) < 0.01;
  if (typeof param === 'string' && values.has(param) && near(param)) return param;
  return reads.find(near);
}

export function piecesOf(part: Part, use: PartUseResult | undefined, units: UnitSystem): ItemPiece[] {
  const declared = new Set(part.inputs.map((i) => i.name));
  const inputValues = Object.fromEntries(
    (use?.inputs ?? []).filter((i) => declared.has(i.name)).map((i) => [i.name, i.value]),
  );
  const sections = Object.fromEntries((use?.sections ?? []).map((s) => [s.name, s.value]));
  const { primitives } = expandPart(part, { qty: 1, inputValues, sections }, { idPrefix: 'p' });
  const own = new Map(part.primitives.map((p) => [p.id, p]));
  const lengths = new Map(
    part.inputs.filter((i) => i.unit === 'mm').map((i) => [i.name, inputValues[i.name] ?? i.default]),
  );
  return primitives.map((p): ItemPiece => {
    const id = p.id.slice(2);
    const template = own.get(id);
    const reads = [...new Set(JSON.stringify(template?.params ?? {}).match(NAMES) ?? [])].filter((n) =>
      lengths.has(n),
    );
    const picture = pictureOf(p);
    const dims = picture?.dims.map((d): PieceDim => {
      const input = inputFor(d.mm, undefined, reads, lengths);
      return input ? { ...d, input } : d;
    });
    const shown = new Set(dims?.map((d) => d.label));
    const described = shapeOf(p as Primitive);
    const more = (described?.shape.fields ?? []).flatMap((f): PieceSize[] => {
      const v = described!.values[f.key];
      const label = (f.labelBy?.labels[String(described!.values[f.labelBy.key])] ?? f.label) as StringKey;
      if (v === undefined || f.unit === 'choice' || shown.has(label)) return [];
      const input =
        f.unit === 'length' && typeof v === 'number'
          ? inputFor(v, template?.params[f.key], reads, lengths)
          : undefined;
      const unit = unitText(f.unit, units);
      return [
        {
          label: t(label),
          text: `${typeof v === 'number' ? numberText(Math.abs(v) < 100 ? v : Math.round(v * 10) / 10, f.unit, units) : v}${unit ? ` ${unit}` : ''}`,
          ...(input ? { input } : {}),
        },
      ];
    });
    const name =
      p.note ?? (described ? t(`customPart.shape.${described.shape.key}` as StringKey) : part.name);
    return {
      id,
      name: name.charAt(0).toUpperCase() + name.slice(1),
      qty: p.qty,
      shape: described?.shape.key,
      section: typeof p.params['designation'] === 'string' ? p.params['designation'] : undefined,
      ...(picture ? { picture: { ...picture, dims: dims! } } : {}),
      more,
    };
  });
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** One letter per size that a picture or its caption shows, in the order of the size table. */
export function lettersFor(order: readonly string[], pieces: readonly ItemPiece[]): Map<string, string> {
  const shown = new Set(
    pieces
      .filter((p) => p.qty !== 0)
      .flatMap((p) => [...(p.picture?.dims ?? []), ...p.more].flatMap((d) => (d.input ? [d.input] : []))),
  );
  return new Map(order.filter((n) => shown.has(n)).map((n, i) => [n, LETTERS[i] ?? '']));
}
