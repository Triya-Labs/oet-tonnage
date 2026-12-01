import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findCases, run } from '../bin/cli';
import { CORE_VERSION } from '../src/index';

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }, out, err };
}

describe('tonnage-cli (placeholder until M1.12)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tonnage-cli-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('prints the kernel version', () => {
    const c = capture();
    expect(run(['--version'], c.io)).toBe(0);
    expect(c.out).toEqual([CORE_VERSION]);
  });

  it('exits 2 with usage when no command is given', () => {
    const c = capture();
    expect(run([], c.io)).toBe(2);
    expect(c.err.join('\n')).toContain('Usage: tonnage-cli');
  });

  it('exits 2 for unknown commands and for eval, which is not implemented yet', () => {
    expect(run(['frobnicate'], capture().io)).toBe(2);
    expect(run(['eval', 'x.json'], capture().io)).toBe(2);
  });

  it('ref passes on a directory with no cases (the state of reference-cases/ before M1.12)', () => {
    writeFileSync(join(dir, 'README.md'), '# cases');
    const c = capture();
    expect(run(['ref', dir], c.io)).toBe(0);
    expect(c.out[0]).toContain('0 reference cases');
  });

  it('ref fails, never passes silently, when a case exists that it cannot evaluate', () => {
    mkdirSync(join(dir, 'drum-horizontal-cs'));
    writeFileSync(join(dir, 'drum-horizontal-cs', 'case.json'), '{}');
    const c = capture();
    expect(run(['ref', dir], c.io)).toBe(1);
    expect(c.err.join('\n')).toContain('drum-horizontal-cs: not evaluated');
  });

  it('ref rejects a missing directory', () => {
    expect(run(['ref'], capture().io)).toBe(2);
    expect(run(['ref', join(dir, 'nope')], capture().io)).toBe(2);
  });

  it('findCases discovers top-level and community cases in sorted order', () => {
    for (const p of ['b-case', 'a-case', 'community/c-case', 'fixtures/schema/v1']) {
      mkdirSync(join(dir, p), { recursive: true });
    }
    for (const p of ['b-case', 'a-case', 'community/c-case']) writeFileSync(join(dir, p, 'case.json'), '{}');
    expect(findCases(dir).map((p) => p.slice(dir.length + 1))).toEqual([
      'a-case',
      'b-case',
      'community/c-case',
    ]);
  });
});
