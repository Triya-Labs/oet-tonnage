import { describe, expect, it } from 'vitest';
import type { ProjectSummary } from '../store/db';
import { age, filterProjects, recentProjects } from './projects';

const p = (id: string, name: string, updatedAt: string, equipmentCount = 0): ProjectSummary => ({
  id,
  name,
  updatedAt,
  equipmentCount,
});

const LIST = [
  p('a', 'Hydrocracker revamp', '2026-12-01T10:00:00Z', 4),
  p('b', 'Gas plant — drums', '2026-11-30T10:00:00Z'),
  p('c', 'hydrogen unit', '2026-11-01T10:00:00Z'),
  p('d', 'Tank farm', '2026-10-01T10:00:00Z'),
  p('e', 'Old study', '2026-09-01T10:00:00Z'),
];

describe('filterProjects', () => {
  it('returns every project for an empty or blank query', () => {
    expect(filterProjects(LIST, '')).toEqual(LIST);
    expect(filterProjects(LIST, '   ')).toEqual(LIST);
  });
  it('matches the name case-insensitively on every word, in any order', () => {
    expect(filterProjects(LIST, 'HYDRO').map((x) => x.id)).toEqual(['a', 'c']);
    expect(filterProjects(LIST, 'revamp hydro').map((x) => x.id)).toEqual(['a']);
    expect(filterProjects(LIST, 'nothing')).toEqual([]);
  });
});

describe('recentProjects', () => {
  it('is the first three of a list that is already newest first', () => {
    expect(recentProjects(LIST).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('age', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  it('words recent times', () => {
    expect(age('2026-12-01T11:59:40Z', now)).toBe('just now');
    expect(age('2026-12-01T11:55:00Z', now)).toBe('5 min ago');
    expect(age('2026-12-01T09:00:00Z', now)).toBe('3 h ago');
    expect(age('2026-11-29T12:00:00Z', now)).toBe('2 d ago');
  });
  it('shows the date after thirty days and nothing for an unreadable time', () => {
    expect(age('2026-09-01T10:00:00Z', now)).toBe('2026-09-01');
    expect(age('', now)).toBe('');
  });
});
