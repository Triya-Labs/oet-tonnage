// Minimal i18n helper (.claude/rules/web.md): English only in v1, strings externalised for later
// languages (PRD §22). Keys are type-checked, so a missing string is a compile error.
import { exchangerStrings } from '../builders/strings.exchanger.en';
import { tankStrings } from '../builders/strings.tank.en';
import { helperStrings } from '../builders/strings.helper.en';
import { internalsStrings } from '../builders/strings.internals.en';
import { nozzleTabStrings } from '../builders/strings.nozzles.en';
import { sectionStrings } from '../builders/sectionStrings.en';
import { packageStrings } from '../package/strings.en';
import { reportStrings } from '../reports/strings.en';
import { revisionStrings } from '../revisions/strings.en';
import { homeStrings } from '../home/strings.en';
import { libraryStrings } from '../library/strings.en';
import { tableEditorStrings } from '../tables/strings.en';
import { packStrings } from '../packs/strings.en';
import { tourStrings } from '../tour/strings.en';
import { partStrings } from '../parts/strings.en';
import { en } from './strings.en';

const strings = {
  ...en,
  ...reportStrings,
  ...packageStrings,
  ...revisionStrings,
  ...sectionStrings,
  ...nozzleTabStrings,
  ...homeStrings,
  ...tourStrings,
  ...internalsStrings,
  ...libraryStrings,
  ...partStrings,
  ...tableEditorStrings,
  ...packStrings,
  ...exchangerStrings,
  ...tankStrings,
  ...helperStrings,
};

export type StringKey = keyof typeof strings;

/** The English string for `key`, with `{name}` placeholders replaced from `vars`. */
export function t(key: StringKey, vars?: Readonly<Record<string, string | number>>): string {
  const text: string = strings[key];
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}
