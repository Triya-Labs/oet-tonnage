// Pure helpers of the Home screen's project list (PRD §22): search, recents, relative times.
import type { ProjectSummary } from '../store/db';

/** Projects whose name contains every word of `query` (case-insensitive); a blank query keeps all. */
export function filterProjects(list: readonly ProjectSummary[], query: string): ProjectSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...list];
  return list.filter((p) => {
    const name = p.name.toLowerCase();
    return words.every((w) => name.includes(w));
  });
}

/** Number of projects shown under "Recent". */
export const RECENT_COUNT = 3;

/** The newest projects; `list` is already sorted newest first (`listProjects`). */
export function recentProjects(list: readonly ProjectSummary[]): ProjectSummary[] {
  return list.slice(0, RECENT_COUNT);
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", else the ISO date; '' when `iso` is not a time. */
export function age(iso: string, nowMs: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return '';
  const s = Math.max(0, Math.floor((nowMs - at) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 30 * 86_400) return `${Math.floor(s / 86_400)} d ago`;
  return iso.slice(0, 10);
}
