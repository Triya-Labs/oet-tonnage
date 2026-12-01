// Attachments tab model (ADR-0042): kinds, part offering, kind switching, diagnostics and line mapping.
import type { AttachmentItem, Diagnostic, EvaluatedLine, Part } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  attachmentColumns,
  attachmentDiagnostics,
  attachmentLines,
  attachmentParts,
  defaultAttachmentPart,
  kindOf,
  newAttachmentPart,
  newLoose,
  withKind,
  type AttachmentColumnsOptions,
} from './attachments';

const part = (id: string, tags: string[], scope: Part['scope'] = 'builtin'): Part => ({
  id,
  name: id.replace('builtin.', ''),
  version: '1.0.0',
  scope,
  inputs: [{ name: 'n', unit: 'none', default: 2 }],
  primitives: [],
  category: 'welded-external',
  tags,
});
const lug = part('builtin.lifting-lug', ['attachment']);
const clip = part('builtin.clip', ['attachment']);
const saddle = part('builtin.saddle-set', ['support']);
const custom = part('proj.custom', [], 'project');
const parts = [saddle, clip, lug, custom];

const cols = (over: Partial<AttachmentColumnsOptions> = {}) => {
  const c = attachmentColumns({
    unitSystem: 'metric',
    parts,
    elements: [],
    lines: new Map(),
    kernel: new Map(),
    ...over,
  });
  return (id: string) => c.find((x) => x.id === id) as Column<AttachmentItem>;
};

describe('attachment rows', () => {
  it('offers tagged and project parts only, defaulting to the lifting lug', () => {
    expect(attachmentParts(parts).map((p) => p.id)).toEqual([
      'builtin.clip',
      'builtin.lifting-lug',
      'proj.custom',
    ]);
    expect(defaultAttachmentPart(parts)?.id).toBe('builtin.lifting-lug');
    expect(defaultAttachmentPart([saddle])).toBeUndefined();
  });

  it('switches kind, keeping the id', () => {
    const p = newAttachmentPart('a', lug);
    expect(kindOf(p)).toBe('part');
    const loose = withKind(p, 'loose', lug);
    expect(loose).toEqual({ id: 'a', loose: { description: 'Loose item', kg: 0, bucket: 'operating' } });
    expect(kindOf(loose)).toBe('loose');
    expect(withKind(loose, 'part', lug)).toEqual({
      id: 'a',
      part: { partId: 'builtin.lifting-lug', partVersion: '1.0.0', qty: 1 },
    });
    expect(withKind(loose, 'part', undefined)).toBe(loose);
    expect(withKind(loose, 'loose', lug)).toBe(loose);
  });

  it('weight and bucket cells exist only on loose rows', () => {
    const kg = cols()('kg');
    expect(kg.get(newAttachmentPart('a', lug))).toBeNull();
    expect(kg.set!(newAttachmentPart('a', lug), 5)).toEqual(newAttachmentPart('a', lug));
    expect(kg.set!(newLoose('b'), 5)).toEqual({
      id: 'b',
      loose: { description: 'Loose item', kg: 5, bucket: 'operating' },
    });
    expect(kg.set!(newLoose('b'), -3)).toMatchObject({ loose: { kg: 0 } });
  });

  it('parses a loose weight and shows it in the unit system', () => {
    const kg = cols()('kg');
    const r = parseCell(kg, '125.5', newLoose('b'));
    expect(r).toMatchObject({ ok: true, value: 125.5 });
    expect(formatCell(kg, kg.set!(newLoose('b'), 125.5))).toBe('126'); // item masses display to whole kg;
    expect(validateCell(kg, newLoose('b'), [])).toBeUndefined();
  });
});

describe('attachment diagnostics and lines', () => {
  const rows = [newAttachmentPart('a', lug), newLoose('b')];
  it('maps part-expansion messages by source id to the part column', () => {
    const d: Diagnostic[] = [
      { severity: 'error', code: 'x', message: 'bad part', sourceId: 'a' } as Diagnostic,
    ];
    expect(attachmentDiagnostics(d, rows).get('a')?.get('part')).toBe('bad part');
  });
  it('groups lines by source id and ignores other sources', () => {
    const l = (source: string, sourceId: string) =>
      ({ source, sourceId, finishedKg: 1 }) as unknown as EvaluatedLine;
    const m = attachmentLines([
      l('attachments', 'a'),
      l('attachments', 'a'),
      l('supports', 'a'),
      l('attachments', 'b'),
    ]);
    expect(m.get('a')).toHaveLength(2);
    expect(m.get('b')).toHaveLength(1);
  });
});
