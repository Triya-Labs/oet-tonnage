// Minimal i18n helper (.claude/rules/web.md): English only in v1, strings externalised for later
// languages (PRD §22). Keys are type-checked, so a missing string is a compile error.
import { exchangerStrings } from '../builders/strings.exchanger.en';
import { tankStrings } from '../builders/strings.tank.en';
import { helperStrings } from '../builders/strings.helper.en';
import { rateStrings } from '../builders/strings.rates.en';
import { internalsStrings } from '../builders/strings.internals.en';
import { nozzleTabStrings } from '../builders/strings.nozzles.en';
import { sectionStrings } from '../builders/sectionStrings.en';
import { supportSheetStrings } from '../supports/strings.en';
import { packageStrings } from '../package/strings.en';
import { reportStrings } from '../reports/strings.en';
import { compareStrings } from '../compare/strings.en';
import { revisionStrings } from '../revisions/strings.en';
import { homeStrings } from '../home/strings.en';
import { libraryStrings } from '../library/strings.en';
import { tableEditorStrings } from '../tables/strings.en';
import { packStrings } from '../packs/strings.en';
import { tourStrings } from '../tour/strings.en';
import { sampleStrings } from '../sample/strings.en';
import { partStrings } from '../parts/strings.en';
import { helpStrings } from '../help/strings.en';
import { dataBookStrings } from '../databook/strings.en';
import { customPartStrings } from '../customparts/strings.en';
import { catalogueStrings } from '../catalogue/strings.en';
import { itemStrings } from '../items/strings.en';
import { listStrings } from '../list/strings.en';
import { en } from './strings.en';

const strings = {
  ...en,
  ...reportStrings,
  ...packageStrings,
  ...revisionStrings,
  ...compareStrings,
  ...sectionStrings,
  ...nozzleTabStrings,
  ...supportSheetStrings,
  ...dataBookStrings,
  ...customPartStrings,
  ...itemStrings,
  ...catalogueStrings,
  ...listStrings,
  ...homeStrings,
  ...tourStrings,
  ...sampleStrings,
  ...internalsStrings,
  ...libraryStrings,
  ...partStrings,
  ...tableEditorStrings,
  ...packStrings,
  ...exchangerStrings,
  ...tankStrings,
  ...helperStrings,
  ...rateStrings,
  ...helpStrings,
};

// Template strings (ADR-0081): each template adds `templates/strings/<id>.en.ts` and nothing else shared. Their keys are
// all `template.*`; templates/registry.test.ts checks every `t('template.…')` used in templates/ resolves.
const templateStringModules = import.meta.glob<Record<string, string>>('../templates/strings/*.en.ts', {
  eager: true,
  import: 'strings',
});
const templateStrings: Readonly<Record<string, string>> = Object.assign(
  {},
  ...Object.values(templateStringModules),
);

export type TemplateStringKey = `template.${string}`;
export type StringKey = keyof typeof strings | TemplateStringKey;

/** The English string for `key`, with `{name}` placeholders replaced from `vars`. */
export function t(key: StringKey, vars?: Readonly<Record<string, string | number>>): string {
  const text = (strings as Readonly<Record<string, string>>)[key] ?? templateStrings[key];
  if (text === undefined) throw new Error(`Missing string "${key}"`);
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}
