// String helpers for the table's messages. t() returns plain strings (src/app/i18n.ts); these fill
// `{name}` placeholders and pick the singular or plural key.
import { t, type StringKey } from '../../app/i18n';

export function fill(template: string, vars: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

export function tf(key: StringKey, vars: Readonly<Record<string, string | number>>): string {
  return fill(t(key), vars);
}

export function plural(n: number, one: StringKey, other: StringKey): string {
  return n === 1 ? t(one) : tf(other, { n });
}
