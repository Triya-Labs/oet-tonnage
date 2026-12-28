import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rowName, tableName } from '../../src/datasets/names';

describe('tableName: a table in words (ADR-0146)', () => {
  it('names the built-in tables without their id or version', () => {
    expect(tableName('flange.texasflange')).toBe('flange table');
    expect(tableName('preset.handrail')).toBe('handrail weights');
    expect(tableName('support.saddle-std')).toBe('support size table');
    expect(tableName('widgets.acme')).toBe('table');
  });

  it('has a name for every table that ships', () => {
    const dir = fileURLToPath(new URL('../../../../datasets/', import.meta.url));
    const ids = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''));
    expect(ids.length).toBeGreaterThan(30);
    expect(ids.filter((id) => tableName(id) === 'table')).toEqual([]);
  });

  it('writes a row key with spaces', () => {
    expect(rowName('6|150|WN')).toBe('6 / 150 / WN');
    expect(rowName('GENERIC')).toBe('General');
  });
});
