// A nozzle schedule pasted from a datasheet or a client's Excel list (M9 step 6, ADR-0141): what a row means once all
// its cells are read. Flange type, facing and blind may stand in one cell; a manway brings its blind and davit; a
// projection given from the centreline is turned into one from the outside of the plate.
import { nozzleOffsetMm, type Body, type Element, type NozzleRow, type UnitSystem } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import type { FinishPasted, PasteQuestion } from '../components/table';
import { tf } from '../components/table/text';
import { headerLength, joinUnitRow, readLength } from '../list/read';
import { readFlangeText, readRating, type FlangeText } from './flangeText';

/** A title above the headings (`NOZZLE SCHEDULE`) is dropped, and a second heading row with units joined to the first. */
export function prepareNozzlePaste(grid: string[][]): string[][] {
  const filled = (r: readonly string[] | undefined) => (r ?? []).filter((c) => c.trim() !== '').length;
  let from = 0;
  while (from + 2 < grid.length && filled(grid[from]) <= 1 && filled(grid[from + 1]) >= 1) from += 1;
  const titled = from > 0 && filled(grid[from]) >= 3;
  return joinUnitRow(titled ? grid.slice(from) : grid);
}

const FROM_CENTRE = /\bc ?\/? ?l\b|cent(re|er)|\baxis\b|\bt ?\/? ?l\b|tangent/;
const FROM_SHELL = /shell|outside|\bo ?\/? ?d\b|\bskin\b|\bwall\b|stand ?-?(out|off)/;

/**
 * The question a pasted projection column brings: from where is it measured? The heading answers it when it can. Else
 * the numbers do: when most of them reach beyond the outside of the vessel, they start at its centreline.
 */
export function projectionQuestion(body: Body, units: UnitSystem): PasteQuestion {
  return {
    columnId: 'projection',
    label: t('nozzles.paste.projectionFrom'),
    options: [
      { value: 'shell', label: t('nozzles.paste.fromShell') },
      { value: 'centreline', label: t('nozzles.paste.fromCentreline') },
    ],
    guess: (header, texts) => {
      const h = (header ?? '').toLowerCase().replace(/\./g, '');
      if (FROM_CENTRE.test(h)) return 'centreline';
      if (FROM_SHELL.test(h)) return 'shell';
      const offset = nozzleOffsetMm(body, {});
      const unit = headerLength(header);
      const lengths = texts.flatMap((x) => {
        const r = readLength(x, units, unit);
        return r.ok && r.value !== null ? [r.value] : [];
      });
      if (!offset || lengths.length === 0) return 'shell';
      return lengths.filter((v) => v > offset.mm).length * 2 > lengths.length ? 'centreline' : 'shell';
    },
  };
}

const MANWAY = /man ?-?(way|hole)|\bm\.?h\.?\b|\bm\.?w\.?\b/i;
const HANDHOLE = /hand ?-?hole|\bh\.?h\.?\b|inspection (opening|hole)/i;
/** Smallest pipe size a manway mark (`M1`) is believed at. */
const MANWAY_NPS = 16;

/** Whether a row is a manway or a handhole, from its service or its mark. */
export function openingOf(
  row: Pick<NozzleRow, 'mark' | 'service' | 'nps'>,
): 'manway' | 'handhole' | undefined {
  const service = row.service ?? '';
  if (HANDHOLE.test(service)) return 'handhole';
  if (MANWAY.test(service)) return 'manway';
  if (row.nps >= MANWAY_NPS && /^m[hw]?[\s-]?\d*[a-z]?$/i.test(row.mark.trim())) return 'manway';
  return undefined;
}

/** What a pasted row means once its cells are read. `length` prints a length with its unit, for the messages. */
export function finishNozzle(body: Body, length: (mm: number) => string): FinishPasted<NozzleRow> {
  return (pasted, { texts, written, answer }) => {
    let row = pasted;
    const problems: { columnId: string; message: string }[] = [];
    const given = (id: string) => (texts.get(id) ?? '').trim() !== '';

    // Type, facing and blind, from whichever of the three cells holds them.
    const own = readFlangeText(texts.get('flangeType') ?? '');
    const beside: FlangeText = {
      ...readFlangeText(texts.get('facing') ?? ''),
      ...readRating(texts.get('cls') ?? '')?.flange,
    };
    if (own?.type === undefined && beside.type !== undefined) row = { ...row, flangeType: beside.type };
    const facing = own?.facing ?? beside.facing;
    if (facing !== undefined && !given('facing')) row = { ...row, facing };
    if ((own?.blind || beside.blind) && !given('blind')) row = { ...row, blind: true };

    const opening = openingOf(row);
    if (opening && !texts.has('blind') && row.flangeType !== 'none') row = { ...row, blind: true };
    if (opening === 'manway' && !texts.has('davit') && row.blind) row = { ...row, davit: true };

    if (answer === 'centreline' && written.has('projection') && row.projection !== undefined) {
      const offset = nozzleOffsetMm(body, row);
      const at = length(row.projection);
      const { projection, ...open } = row;
      if (offset && projection > offset.mm)
        row = { ...open, projection: Math.round((projection - offset.mm) * 1000) / 1000 };
      else {
        row = open;
        problems.push({
          columnId: 'projection',
          message: offset
            ? tf(`nozzles.paste.inside.${offset.from}`, { at, edge: length(offset.mm) })
            : tf('nozzles.paste.noDiameter', { at }),
        });
      }
    }
    return { row, problems };
  };
}

/** `Top head`, `Bottom dished end`, `Left head`: the head a schedule names; `null` for the shell. */
export function readPlace(
  text: string,
  elements: readonly Element[],
  vertical: boolean,
): string | null | undefined {
  const s = text.trim().toLowerCase();
  if (s === '' || s === '-' || /^(main )?(shell|barrel)( side)?$/.test(s)) return null;
  const heads = elements.filter((e) => e.type.startsWith('head-'));
  if (heads.length !== 2) return undefined;
  const head = /head|dish|d'? ?end|\bend\b/.test(s);
  const first = vertical ? /\b(bottom|btm|bot|lower)\b/ : /\b(left|lh)\b/;
  const last = vertical ? /\b(top|upper)\b/ : /\b(right|rh)\b/;
  if (!head && !(vertical && /^(top|bottom|btm|bot)$/.test(s))) return undefined;
  if (first.test(s)) return heads[0]!.id;
  if (last.test(s)) return heads[1]!.id;
  return undefined;
}
