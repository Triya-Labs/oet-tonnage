// Where custom parts live (M9 step 4, ADR-0132): a part being built is part of the open project from the first piece, so
// its weight counts at once and undo is the project's undo. "Save for all my projects" copies it to the user's library.
// Pure functions over the project document; the store wires them to the screen.
import type {
  Equipment,
  Part,
  PartInstance,
  ProjectDoc,
  SupportItem,
  AttachmentItem,
  InternalItem,
} from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { tf } from '../components/table/text';
import { samePart } from '../library/model';
import { emptyPart } from './sheet';

/** The tab a part is used on. */
export type Section = 'internals' | 'attachments' | 'supports';
/** A row of an equipment that uses the part. */
export interface Spot {
  equipmentId: string;
  section: Section;
  rowId: string;
}

const CATEGORY: Readonly<Record<Section, Part['category']>> = {
  internals: 'welded-internal',
  attachments: 'welded-external',
  supports: 'support',
};

/** Ids of parts built here. Unique across projects, so saving for all projects never meets another part's id. */
const OWN = 'own.';

const isPart = (p: Pick<Part, 'id' | 'version'>, ref: Pick<Part, 'id' | 'version'>) =>
  p.id === ref.id && p.version === ref.version;

/** `value` with every use of a part found by `visit` replaced; untouched branches keep their identity. */
function mapUses<T>(value: T, visit: (p: PartInstance) => PartInstance): T {
  if (Array.isArray(value)) {
    const next = value.map((v: unknown) => mapUses(v, visit));
    return next.some((v, i) => v !== value[i]) ? (next as T) : value;
  }
  if (value === null || typeof value !== 'object') return value;
  const o = value as Record<string, unknown>;
  if (typeof o['partId'] === 'string' && typeof o['partVersion'] === 'string')
    return visit(o as unknown as PartInstance) as T;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    out[k] = mapUses(v, visit);
    changed ||= out[k] !== v;
  }
  return changed ? (out as T) : value;
}

/**
 * Whether a project (as stored, of any age) needs the part `id` kept for all projects: a row uses a version of it that
 * the project has no copy of.
 */
export function needsKept(doc: { equipment?: unknown; scoped?: unknown }, id: string): boolean {
  const own = (doc.scoped as { parts?: readonly Part[] } | undefined)?.parts ?? [];
  let needed = false;
  mapUses(doc.equipment, (p) => {
    needed ||= p.partId === id && !own.some((o) => o.id === id && o.version === p.partVersion);
    return p;
  });
  return needed;
}

/** Tags of the equipment that use the part, in project order. */
export function usedOn(doc: ProjectDoc, part: Pick<Part, 'id' | 'version'>): Equipment[] {
  return doc.equipment.filter((e) => {
    let used = false;
    mapUses(e, (p) => {
      used ||= p.partId === part.id && p.partVersion === part.version;
      return p;
    });
    return used;
  });
}

/** Number of rows that use the part on the whole project. */
export function countUses(doc: ProjectDoc, part: Pick<Part, 'id' | 'version'>): number {
  let n = 0;
  mapUses(doc.equipment, (p) => {
    if (p.partId === part.id && p.partVersion === part.version) n++;
    return p;
  });
  return n;
}

const withEquipment = (doc: ProjectDoc, id: string, f: (e: Equipment) => Equipment): ProjectDoc => ({
  ...doc,
  equipment: doc.equipment.map((e) => (e.id === id ? f(e) : e)),
});

const withParts = (doc: ProjectDoc, parts: Part[]): ProjectDoc => ({
  ...doc,
  scoped: { ...doc.scoped, parts },
});

/** A new empty part and the row that uses it. */
export function newOwnPart(doc: ProjectDoc, spot: Spot, uuid: string): { doc: ProjectDoc; part: Part } {
  const names = new Set(doc.scoped.parts.map((p) => p.name));
  let name = t('customPart.newName');
  for (let n = 2; names.has(name); n++) name = `${t('customPart.newName')} ${n}`;
  const part: Part = { ...emptyPart(`${OWN}${uuid}`, doc.unitSystem, CATEGORY[spot.section]), name };
  return { doc: withRow(withParts(doc, [...doc.scoped.parts, part]), spot, part), part };
}

/** The equipment with a row that uses `part`. */
export function withRow(doc: ProjectDoc, { equipmentId, section, rowId }: Spot, part: Part): ProjectDoc {
  const use: PartInstance = { partId: part.id, partVersion: part.version, qty: 1 };
  return withEquipment(doc, equipmentId, (e) => {
    if (section === 'internals')
      return { ...e, internals: [...e.internals, { id: rowId, kind: 'part', part: use }] };
    return { ...e, [section]: [...e[section], { id: rowId, part: use }] };
  });
}

type AnyRow = SupportItem | AttachmentItem | InternalItem;
const rowsIn = (e: Equipment, section: Section): readonly AnyRow[] => e[section];

/** The row at `spot`: its part instance and, unless it is a support, whether it is fitted at site. */
export function rowAt(
  doc: ProjectDoc,
  spot: Spot | undefined,
): { instance: PartInstance; siteFitted: boolean | undefined } | undefined {
  if (!spot) return undefined;
  const e = doc.equipment.find((x) => x.id === spot.equipmentId);
  const row = e && rowsIn(e, spot.section).find((r) => r.id === spot.rowId);
  if (!row || !('part' in row) || !row.part) return undefined;
  return {
    instance: row.part,
    siteFitted:
      spot.section === 'supports' ? undefined : (row as InternalItem | AttachmentItem).shopFitted === false,
  };
}

/** The rows of an equipment that use a part of `parts`, for "On this equipment". */
export function spotsOn(e: Equipment, parts: readonly Part[]): { spot: Spot; part: Part }[] {
  const out: { spot: Spot; part: Part }[] = [];
  for (const section of ['internals', 'attachments', 'supports'] as const)
    for (const row of rowsIn(e, section)) {
      const use = 'part' in row ? row.part : undefined;
      const part = use && parts.find((p) => p.id === use.partId && p.version === use.partVersion);
      if (part) out.push({ spot: { equipmentId: e.id, section, rowId: row.id }, part });
    }
  return out;
}

/** Changes the row at `spot`: its instance and, unless it is a support, whether it is fitted at site. */
export function withUse(
  doc: ProjectDoc,
  spot: Spot,
  change: { instance?: (p: PartInstance) => PartInstance; siteFitted?: boolean },
): ProjectDoc {
  return withEquipment(doc, spot.equipmentId, (e) => ({
    ...e,
    [spot.section]: rowsIn(e, spot.section).map((row) => {
      if (row.id !== spot.rowId || !('part' in row) || !row.part) return row;
      let next: AnyRow = change.instance ? { ...row, part: change.instance(row.part) } : row;
      if (change.siteFitted !== undefined && spot.section !== 'supports') {
        const { shopFitted: _drop, ...rest } = next as InternalItem | AttachmentItem;
        next = (change.siteFitted ? { ...rest, shopFitted: false } : rest) as InternalItem | AttachmentItem;
      }
      return next;
    }),
  }));
}

/** The project's part, else the one kept for all projects. */
export const findPart = (
  doc: ProjectDoc,
  library: readonly Part[],
  ref: Pick<Part, 'id' | 'version'>,
): Part | undefined => doc.scoped.parts.find((p) => isPart(p, ref)) ?? library.find((p) => isPart(p, ref));

/**
 * The project with the part changed. A part kept for all projects is first copied into this one under the same id and
 * version: the project's own copy is the one it is weighed with, and the other projects do not change.
 */
export function withPartChanged(doc: ProjectDoc, from: Part, next: Part): ProjectDoc {
  if (next === from) return doc;
  const parts = doc.scoped.parts;
  const mine = { ...next, scope: 'project' as const };
  return withParts(
    doc,
    parts.some((p) => isPart(p, from)) ? parts.map((p) => (isPart(p, from) ? mine : p)) : [...parts, mine],
  );
}

/** Nothing was entered: a part opened and closed again leaves no trace. */
export const isUntouched = (part: Part): boolean =>
  part.primitives.length === 0 && (part.parts ?? []).length === 0 && part.inputs.length === 0;

/** The project without a part and the rows that use it. */
export function withoutPart(doc: ProjectDoc, ref: Pick<Part, 'id' | 'version'>): ProjectDoc {
  const uses = (row: AnyRow) =>
    'part' in row && row.part?.partId === ref.id && row.part.partVersion === ref.version;
  return {
    ...withParts(
      doc,
      doc.scoped.parts.filter((p) => !isPart(p, ref)),
    ),
    equipment: doc.equipment.map((e) => {
      const hit = (['internals', 'attachments', 'supports'] as const).some((s) => rowsIn(e, s).some(uses));
      return hit
        ? {
            ...e,
            internals: e.internals.filter((r) => !uses(r)),
            attachments: e.attachments.filter((r) => !uses(r)),
            supports: e.supports.filter((r) => !uses(r)),
          }
        : e;
    }),
  };
}

/** A copy under its own id, used by the row at `spot` in place of the original. */
export function withSeparateCopy(
  doc: ProjectDoc,
  spot: Spot | undefined,
  part: Part,
  uuid: string,
): { doc: ProjectDoc; part: Part } {
  const copy: Part = {
    ...part,
    id: `${OWN}${uuid}`,
    version: '1.0.0',
    scope: 'project',
    name: tf('customPart.copyName', { name: part.name }),
  };
  const next = withParts(doc, [...doc.scoped.parts, copy]);
  return {
    part: copy,
    doc: spot
      ? withUse(next, spot, { instance: (p) => ({ ...p, partId: copy.id, partVersion: copy.version }) })
      : next,
  };
}

/** Whether all projects have the part: never saved, saved as it is now, or saved before the last changes. */
export type SavedForAll = 'no' | 'yes' | 'earlier';
export function savedForAll(part: Part, library: readonly Part[]): SavedForAll {
  const mine = library.filter((p) => p.id === part.id);
  if (mine.length === 0) return 'no';
  return mine.some((p) => samePart(p, part)) ? 'yes' : 'earlier';
}

/**
 * The version to save the part under for all projects. Another project may use the one saved before, so a changed part
 * gets a new version and the earlier stays as it is.
 */
export function versionForAll(doc: ProjectDoc, part: Part, library: readonly Part[]): string {
  const taken = library.filter((p) => p.id === part.id);
  if (!taken.some((p) => p.version === part.version && !samePart(p, part))) return part.version;
  let version = part.version;
  while ([...taken, ...doc.scoped.parts].some((p) => isPart(p, { id: part.id, version })))
    version = bumpPatch(version);
  return version;
}

/** `1.2.3` → `1.2.4` (what follows the numbers is dropped). */
function bumpPatch(version: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}` : '1.0.0';
}

/** The project's part under another version, with every row that uses it. */
export function withVersion(doc: ProjectDoc, ref: Pick<Part, 'id' | 'version'>, version: string): ProjectDoc {
  if (version === ref.version) return doc;
  const equipment = mapUses(doc.equipment, (p) =>
    p.partId === ref.id && p.partVersion === ref.version ? { ...p, partVersion: version } : p,
  );
  return {
    ...withParts(
      doc,
      doc.scoped.parts.map((p) => (isPart(p, ref) ? { ...p, version } : p)),
    ),
    equipment,
  };
}

/** Newest of the part's versions the project can reach, or undefined when `inner` already is that. */
export function newerInner(inner: Part, doc: ProjectDoc, library: readonly Part[]): Part | undefined {
  const own = doc.scoped.parts.filter((p) => p.id === inner.id).at(-1);
  const found = own ?? library.filter((p) => p.id === inner.id).at(-1);
  if (!found) return undefined;
  const plain = (p: Part): Part => ({ ...p, version: '1.0.0' });
  return samePart(plain(found), plain(inner)) ? undefined : found;
}
