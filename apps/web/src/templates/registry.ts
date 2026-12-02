// Equipment template registry (PRD §11, ADR-0081). Each template is a quick-start form (kind + form + defaults)
// that builds an equipment from the same kernel; the new-equipment dialog lists whatever is registered here.
//
// Adding a template touches no shared file:
//   1. `templates/entries/<id>.tsx` — `import { defineTemplate } from '../types'`, then
//      `export default defineTemplate({ id, labelKey, order, produces, Form })`
//      (or an array of them when one file registers several);
//   2. `templates/strings/<id>.en.ts` — `export const strings = { 'template.<id>.<name>': '…' }` for its labels
//      (keys must start with `template.`; `t()` reads them without a central import).
// Both folders are globbed (`import.meta.glob`), so the entry appears in the picker by itself.
import type { TemplateDef } from './types';

export type { TemplateDef, TemplateFormProps } from './types';
export { defineTemplate } from './types';

// An entry's default export is one template, or an array when one file registers several (the vessel presets).
const modules = import.meta.glob<{ default: TemplateDef | readonly TemplateDef[] }>('./entries/*.tsx', {
  eager: true,
});

/** Registered templates in picker order. */
export const TEMPLATES: readonly TemplateDef[] = Object.values(modules)
  .flatMap((m) => (Array.isArray(m.default) ? m.default : [m.default as TemplateDef]))
  .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

export function templateById(id: string): TemplateDef | undefined {
  return TEMPLATES.find((tpl) => tpl.id === id);
}

/** The template a sub-category opens the dialog on: best `groupMatch`, else the default template. */
export function templateForGroup(
  groupName: string,
  templates: readonly TemplateDef[] = TEMPLATES,
): TemplateDef {
  let best: TemplateDef | undefined;
  for (const tpl of templates) {
    if (!tpl.groupMatch?.test(groupName)) continue;
    if (!best || (tpl.groupPriority ?? 0) > (best.groupPriority ?? 0)) best = tpl;
  }
  const fallback = best ?? templates.find((tpl) => tpl.isDefault) ?? templates[0];
  if (!fallback) throw new Error('No equipment template registered');
  return fallback;
}
