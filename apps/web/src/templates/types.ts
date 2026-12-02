// Template definition types (ADR-0081). Kept apart from registry.ts so entries can import `defineTemplate` without a
// cycle: the registry globs the entries, the entries must not import the registry.
import type { EquipmentType } from '@oet/tonnage-core';
import type { ComponentType, ReactNode } from 'react';
import type { StringKey } from '../app/i18n';

/** What the dialog hands a template form: the picker to render under its title. */
export interface TemplateFormProps {
  kindSwitch: ReactNode;
}

export interface TemplateDef {
  /** Stable key, unique among templates; also the React key that resets a form's state on a switch. */
  id: string;
  /** Picker label (radio name). */
  labelKey: StringKey;
  /** Picker position, ascending; ties break by id. Spaced by 10 so a template slots between two others. */
  order: number;
  /** The equipment types the form can create (documentation and tests). */
  produces: readonly EquipmentType[];
  /** A group whose name matches opens the dialog on this template; the highest `groupPriority` wins. */
  groupMatch?: RegExp;
  groupPriority?: number;
  /** The fallback when no group name matches; exactly one template sets it. */
  isDefault?: boolean;
  /** The form: renders `kindSwitch` in the dialog chrome, creates through `useProjectStore.insertEquipment`. */
  Form: ComponentType<TemplateFormProps>;
}

/** Identity helper that types an entry's default export. */
export const defineTemplate = (def: TemplateDef): TemplateDef => def;
