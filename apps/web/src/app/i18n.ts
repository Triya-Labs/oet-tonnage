// Minimal i18n helper (.claude/rules/web.md): English only in v1, strings externalised for later
// languages (PRD §22). Keys are type-checked, so a missing string is a compile error.
import { en } from './strings.en';

export type StringKey = keyof typeof en;

/** The English string for `key`, with `{name}` placeholders replaced from `vars`. */
export function t(key: StringKey, vars?: Readonly<Record<string, string | number>>): string {
  const text: string = en[key];
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}
