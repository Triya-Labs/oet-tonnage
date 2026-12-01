// Tokenizer (docs/KERNEL.md §10).
import type { ExprDiagnostic, RelOp } from './ast';

export type Token = { start: number; end: number } & (
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: '+' | '-' | '*' | '/' | '^' | '(' | ')' | ',' | RelOp | 'eof' }
);

export type TokenizeResult = { ok: true; tokens: Token[] } | { ok: false; diagnostics: ExprDiagnostic[] };

const ALIASES: Record<string, '*' | '/' | '-'> = { '×': '*', '÷': '/', '−': '-' };
const SINGLE = new Set(['+', '-', '*', '/', '^', '(', ')', ',']);
const NUMBER = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT = /[A-Za-z_][A-Za-z0-9_]*/y;
const NUMBER_TAIL = /[A-Za-z0-9_.]+/y;

/** 1-based column for messages. */
export function column(offset: number): number {
  return offset + 1;
}

function fail(
  code: ExprDiagnostic['code'],
  message: string,
  start: number,
  end: number,
): { ok: false; diagnostics: ExprDiagnostic[] } {
  return { ok: false, diagnostics: [{ severity: 'error', code, message, start, end }] };
}

/**
 * Split an expression into tokens. Numbers are decimal with an optional exponent (`1e3`, `.5`, `2.5E-2`);
 * identifiers are `[A-Za-z_][A-Za-z0-9_]*`; `×`, `÷`, `−` are read as `*`, `/`, `-`. Offsets are 0-based
 * UTF-16 indices into `src`. Never throws: bad input gives one `expr.syntax`/`expr.overflow` diagnostic.
 * Implements docs/KERNEL.md §10. Unitless: values keep whatever unit the caller uses.
 */
export function tokenize(src: string): TokenizeResult {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      NUMBER.lastIndex = i;
      const m = NUMBER.exec(src);
      const text = m?.[0] ?? '';
      let end = i + text.length;
      NUMBER_TAIL.lastIndex = end;
      const tail = NUMBER_TAIL.exec(src);
      if (!m || tail) {
        end += tail?.[0].length ?? 0;
        if (!m) {
          NUMBER_TAIL.lastIndex = i;
          end = i + (NUMBER_TAIL.exec(src)?.[0].length ?? 1);
        }
        const bad = src.slice(i, end);
        return fail('expr.syntax', `malformed number '${bad}' at column ${column(i)}`, i, end);
      }
      const value = Number(text);
      if (!Number.isFinite(value)) {
        return fail('expr.overflow', `number '${text}' at column ${column(i)} is too large`, i, end);
      }
      tokens.push({ type: 'num', value, start: i, end });
      i = end;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      IDENT.lastIndex = i;
      const name = IDENT.exec(src)![0];
      tokens.push({ type: 'ident', name, start: i, end: i + name.length });
      i += name.length;
      continue;
    }
    const alias = ALIASES[ch];
    if (alias) {
      tokens.push({ type: alias, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (SINGLE.has(ch)) {
      tokens.push({ type: ch as '+', start: i, end: i + 1 });
      i++;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '==' || two === '!=') {
      tokens.push({ type: two, start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (ch === '>' || ch === '<') {
      tokens.push({ type: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === '=') {
      return fail('expr.syntax', `'=' at column ${column(i)}: use == to compare`, i, i + 1);
    }
    const cp = String.fromCodePoint(src.codePointAt(i)!);
    return fail('expr.syntax', `unexpected character '${cp}' at column ${column(i)}`, i, i + cp.length);
  }
  tokens.push({ type: 'eof', start: src.length, end: src.length });
  return { ok: true, tokens };
}
