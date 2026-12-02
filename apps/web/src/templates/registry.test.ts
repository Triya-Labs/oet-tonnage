// Template registry (ADR-0081): every template is registered once, in picker order, with strings that resolve.
import { describe, expect, it } from 'vitest';
import { t } from '../app/i18n';
import { TEMPLATES, templateById, templateForGroup, type TemplateDef } from './registry';

describe('template registry', () => {
  it('lists the templates in picker order, each once', () => {
    expect(TEMPLATES.map((x) => x.id)).toEqual([
      'vessel',
      'exchanger',
      'kettle',
      'tank',
      'stack',
      'ko-drum',
      'filter-housing',
      'sphere',
      'reactor',
      'silo',
      'hairpin',
      'custom',
      'my-templates',
    ]);
    expect(new Set(TEMPLATES.map((x) => x.id)).size).toBe(TEMPLATES.length);
    expect(TEMPLATES.map((x) => x.order)).toEqual([...TEMPLATES.map((x) => x.order)].sort((a, b) => a - b));
  });

  it('has exactly one default (the plain vessel form)', () => {
    expect(TEMPLATES.filter((x) => x.isDefault).map((x) => x.id)).toEqual(['vessel']);
  });

  it('covers every equipment type the quick-start can create', () => {
    const types = new Set(TEMPLATES.flatMap((x) => x.produces));
    expect([...types].sort()).toEqual(
      [
        'custom',
        'exchanger',
        'hairpin',
        'reactor',
        'silo',
        'sphere',
        'tank',
        'vessel-horizontal',
        'vessel-vertical',
      ].sort(),
    );
  });

  it('opens on the template that suits the sub-category name, else on the vessel form', () => {
    const pick = (name: string) => templateForGroup(name).id;
    expect(pick('Columns')).toBe('vessel');
    expect(pick('Vessels')).toBe('vessel');
    expect(pick('Exchangers')).toBe('exchanger');
    // "Kettle exchangers" matches both; the kettle template has the higher priority.
    expect(pick('Kettle exchangers')).toBe('kettle');
    expect(pick('Reboilers')).toBe('kettle');
    expect(pick('Tanks')).toBe('tank');
    expect(pick('Flare stacks')).toBe('stack');
    expect(pick('Knock-out drums')).toBe('ko-drum');
    expect(pick('KO drums')).toBe('ko-drum');
    expect(pick('Filters')).toBe('filter-housing');
    expect(pick('Spheres')).toBe('sphere');
    expect(pick('Reactors')).toBe('reactor');
    expect(pick('Jacketed vessels')).toBe('reactor');
    // "Hairpin exchangers" matches the exchanger template too; the hairpin has the higher priority.
    expect(pick('Hairpin exchangers')).toBe('hairpin');
    expect(pick('Double-pipe coolers')).toBe('hairpin');
    expect(pick('Silos')).toBe('silo');
    expect(pick('Hoppers and bins')).toBe('silo');
    expect(pick('Bins')).toBe('silo');
    // "Silo tanks" matches both; the silo template has the higher priority. "Cabinets" is not a bin.
    expect(pick('Silo tanks')).toBe('silo');
    expect(pick('Cabinets')).toBe('vessel');
  });

  it('breaks a tie of group priorities by picker order and never fails with no match', () => {
    const a = { id: 'a', groupMatch: /x/ } as TemplateDef;
    const b = { id: 'b', groupMatch: /x/ } as TemplateDef;
    expect(templateForGroup('x', [a, b]).id).toBe('a');
    expect(templateForGroup('zzz', [a, b]).id).toBe('a');
    expect(() => templateForGroup('x', [])).toThrow('No equipment template registered');
  });

  it('finds a template by id', () => {
    expect(templateById('custom')?.produces).toEqual(['custom']);
    expect(templateById('nope')).toBeUndefined();
  });

  it('gives every template a label that resolves', () => {
    expect(TEMPLATES.map((x) => t(x.labelKey))).toEqual([
      'Vessel',
      'Exchanger',
      'Kettle reboiler',
      'Tank',
      'Stack',
      'KO drum',
      'Filter housing',
      'Storage sphere',
      'Jacketed reactor',
      'Silo / hopper',
      'Hairpin / double pipe',
      'Custom',
      'My templates',
    ]);
  });

  it('resolves every template.* string the sources use (template keys are not compile-checked)', () => {
    const sources = import.meta.glob<string>(['../templates/**/*.{ts,tsx}', '../builders/*.{ts,tsx}'], {
      query: '?raw',
      import: 'default',
      eager: true,
    });
    const keys = new Set<string>();
    for (const [path, text] of Object.entries(sources)) {
      if (path.endsWith('.test.ts') || path.endsWith('.test.tsx')) continue;
      for (const m of text.matchAll(/'(template\.[\w.-]+)'/g)) keys.add(m[1]!);
    }
    expect(keys.size).toBeGreaterThan(5);
    for (const key of keys) expect(() => t(key as `template.${string}`), key).not.toThrow();
  });
});
