import { describe, expect, it } from 'vitest';
import { EDITOR_TABS } from '../store/project';
import { sampleNoteKey } from './annotations';
import { SAMPLE_CASES, SAMPLE_KETTLE_TAG, SAMPLE_PROJECT_NAME } from './sample';
import { sampleStrings } from './strings.en';

const TAGS: string[] = [...SAMPLE_CASES.map((c) => c.tag), SAMPLE_KETTLE_TAG];

describe('sample notes', () => {
  it('has a note on at least one tab of every sample equipment, and no note for an unknown tag or tab', () => {
    for (const tag of TAGS) {
      expect(
        EDITOR_TABS.some((tab) => sampleNoteKey(SAMPLE_PROJECT_NAME, tag, tab) !== null),
        tag,
      ).toBe(true);
    }
    expect(sampleNoteKey(SAMPLE_PROJECT_NAME, 'X-999', 'elements')).toBeNull();
  });

  it('every note string belongs to a sample tag and a real tab', () => {
    for (const key of Object.keys(sampleStrings).filter((k) => k.startsWith('sample.note.'))) {
      const [, , tag, tab] = key.split('.') as [string, string, string, string];
      expect(TAGS, key).toContain(tag);
      expect(EDITOR_TABS as readonly string[], key).toContain(tab);
    }
  });

  it('a renamed copy shows no notes', () => {
    expect(sampleNoteKey('My plant', 'V-101', 'elements')).toBeNull();
  });
});
