// Minimal i18n helper (.claude/rules/web.md): English only in v1, strings externalised for later
// languages (PRD §22). Keys are type-checked, so a missing string is a compile error.
import { en } from './strings.en';

export type StringKey = keyof typeof en;

export function t(key: StringKey): string {
  return en[key];
}
