// @vitest-environment node
/// <reference types="node" />
// public/theme-init.js runs before the bundle and keeps its own copy of the style list (ADR-0100, ADR-0113). A style
// missing there would paint the default first and then switch on every load, so the two lists must match.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STYLES } from './ui';

describe('public/theme-init.js', () => {
  it('accepts exactly the styles in STYLES', () => {
    const src = readFileSync(fileURLToPath(new URL('../../public/theme-init.js', import.meta.url)), 'utf8');
    const list = /\[('[a-z]+'(?:,\s*'[a-z]+')*)\]\.indexOf\(saved\.state\.style\)/.exec(
      src.replace(/\s+/g, ' '),
    );
    expect(list?.[1]?.split(',').map((v) => v.trim().replace(/'/g, ''))).toEqual([...STYLES]);
  });
});
