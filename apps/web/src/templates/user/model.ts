// User equipment templates (PRD §11 "Users can save any equipment as a template (library scope) and start new
// equipment from it", ADR-0095). Pure rules: what a template keeps of an equipment, how it is read back, and how a new
// equipment is made from it. Storage is `store/userTemplates.ts`; nothing here touches IndexedDB or the DOM.
import {
  EquipmentSchema,
  MaterialSpecSchema,
  canonicalJson,
  parsePart,
  type Equipment,
  type EquipmentResult,
  type MaterialSpec,
  type Part,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { remapIds } from '../../store/ids';

/** A saved equipment: the equipment as modelled, plus the project-scoped parts and specs it needs to resolve. */
export interface UserTemplate {
  /** UUID; stable across renames. */
  id: string;
  name: string;
  description?: string;
  /** ISO date-time of the last save. */
  savedAt: string;
  /** The equipment with its instance fields removed (see `templateEquipment`). */
  equipment: Equipment;
  /** Project-scoped parts the equipment uses (library and built-in parts resolve from the app). */
  parts: Part[];
  /** Project-scoped material specs the equipment uses. */
  specs: MaterialSpec[];
}

/**
 * What a template remembers of an equipment: the model (body, rows, liquids, hydrotest, maturity, qty, overrides,
 * design code, notes) but not what identifies one installed item: service, unit/area, PDS and P&ID references,
 * document number, the weights in its datasheet and bid, and the working revision (a new equipment starts at "A"). Ids stay as they were; they are
 * replaced when a template is used.
 */
export function templateEquipment(e: Equipment): Equipment {
  const { service: _s, unitArea: _u, pdsRef: _p, pidRef: _i, docNumber: _d, statedWeights: _w, ...rest } = e;
  return { ...rest, workingRev: 'A' };
}

export interface SaveTemplateInput {
  id: string;
  name: string;
  description?: string | undefined;
  savedAt: string;
  equipment: Equipment;
  parts: readonly Part[];
  specs: readonly MaterialSpec[];
}

export function makeUserTemplate(input: SaveTemplateInput): UserTemplate {
  const description = input.description?.trim();
  return {
    id: input.id,
    name: input.name.trim(),
    ...(description ? { description } : {}),
    savedAt: input.savedAt,
    equipment: templateEquipment(input.equipment),
    parts: [...input.parts],
    specs: [...input.specs],
  };
}

/** A template needs a name; saving under the name of an existing template replaces that one. */
export const templateNameError = (name: string): 'required' | undefined =>
  name.trim() === '' ? 'required' : undefined;

/** The template that already has this name (ignoring case), if any: saving under that name replaces it. */
export function templateNamed(name: string, templates: readonly UserTemplate[]): UserTemplate | undefined {
  const n = name.trim().toLowerCase();
  return n === '' ? undefined : templates.find((tpl) => tpl.name.trim().toLowerCase() === n);
}

const partKey = (p: Pick<Part, 'id' | 'version'>) => `${p.id}@${p.version}`;

/**
 * The project-scoped parts and specs an equipment's result used: parts by the evaluated part uses on the `project`
 * layer, specs by the materials of its primitives and its own form-default overrides. Library, pack and built-in
 * items are not copied: they resolve from the app wherever the template is used.
 */
export function scopedItemsUsed(
  scoped: Pick<ProjectDoc['scoped'], 'parts' | 'specs'>,
  equipment: Equipment,
  result: EquipmentResult | null,
): { parts: Part[]; specs: MaterialSpec[] } {
  const parts = new Set(
    (result?.parts ?? []).filter((u) => u.layer === 'project').map((u) => `${u.partId}@${u.partVersion}`),
  );
  const specs = new Set<string>(Object.values(equipment.formDefaultsOverride ?? {}));
  for (const p of result?.primitives ?? []) if (p.material) specs.add(p.material.specId);
  return {
    parts: scoped.parts.filter((p) => parts.has(partKey(p))),
    specs: scoped.specs.filter((s) => specs.has(s.id)),
  };
}

export type TemplateCheck = { ok: true; item: UserTemplate } | { ok: false; message: string };

/** A stored template, validated: unreadable ones are reported, never thrown. */
export function checkUserTemplate(input: unknown): TemplateCheck {
  if (typeof input !== 'object' || input === null) return { ok: false, message: 'not a template' };
  const r = input as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id === '') return { ok: false, message: 'id: missing' };
  if (typeof r.name !== 'string' || r.name.trim() === '') return { ok: false, message: 'name: missing' };
  if (typeof r.savedAt !== 'string') return { ok: false, message: 'savedAt: missing' };
  const equipment = EquipmentSchema.safeParse(r.equipment);
  if (!equipment.success) {
    const i = equipment.error.issues[0];
    return { ok: false, message: `equipment.${i?.path.join('.') ?? ''}: ${i?.message ?? 'invalid'}` };
  }
  const parts: Part[] = [];
  for (const raw of Array.isArray(r.parts) ? r.parts : []) {
    const p = parsePart(raw);
    if (!p.ok) return { ok: false, message: `part: ${p.diagnostics[0]?.message ?? 'invalid'}` };
    parts.push(p.part);
  }
  const specs: MaterialSpec[] = [];
  for (const raw of Array.isArray(r.specs) ? r.specs : []) {
    const s = MaterialSpecSchema.safeParse(raw);
    if (!s.success) return { ok: false, message: `spec: ${s.error.issues[0]?.message ?? 'invalid'}` };
    specs.push(s.data);
  }
  return {
    ok: true,
    item: {
      id: r.id,
      name: r.name.trim(),
      ...(typeof r.description === 'string' && r.description !== '' ? { description: r.description } : {}),
      savedAt: r.savedAt,
      equipment: equipment.data,
      parts,
      specs,
    },
  };
}

export interface InstantiateInput {
  newId: () => string;
  subCategoryId: string;
  tag: string;
  /** The open project's scoped parts and specs, to avoid copying what is already there. */
  scoped: Pick<ProjectDoc['scoped'], 'parts' | 'specs'>;
}

export interface Instantiated {
  equipment: Equipment;
  /** Parts and specs to add to the project's scope (scope `project`). */
  parts: Part[];
  specs: MaterialSpec[];
  /** Items the project already has under the same id with other content: the project's copy is kept. */
  kept: string[];
}

const sameContent = <T extends { scope: string }>(a: T, b: T) =>
  canonicalJson({ ...a, scope: 'project' }) === canonicalJson({ ...b, scope: 'project' });

/**
 * A new equipment from a template: every id fresh (references follow), the given tag and sub-category, the
 * template's parts and specs added to the project unless it already has them. An id the project holds with other
 * content keeps the project's copy and is listed in `kept`, so the new equipment still evaluates and the user is told.
 */
export function instantiateTemplate(tpl: UserTemplate, input: InstantiateInput): Instantiated {
  const equipment: Equipment = {
    ...remapIds(tpl.equipment, input.newId),
    tag: input.tag,
    subCategoryId: input.subCategoryId,
  };
  const kept: string[] = [];
  const have = <T>(list: readonly T[], key: (x: T) => string) => new Map(list.map((x) => [key(x), x]));
  const projectParts = have(input.scoped.parts, partKey);
  const projectSpecs = have(input.scoped.specs, (s) => s.id);
  const parts: Part[] = [];
  for (const p of tpl.parts) {
    const old = projectParts.get(partKey(p));
    if (!old) parts.push({ ...p, scope: 'project' });
    else if (!sameContent(old, p)) kept.push(partKey(p));
  }
  const specs: MaterialSpec[] = [];
  for (const s of tpl.specs) {
    const old = projectSpecs.get(s.id);
    if (!old) specs.push({ ...s, scope: 'project' });
    else if (!sameContent(old, s)) kept.push(s.id);
  }
  return { equipment, parts, specs, kept };
}
