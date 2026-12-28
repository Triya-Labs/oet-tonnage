// Danger zone (PRD §21): wipe all data behind a typed confirmation and a forced export prompt first.
export const WIPE_PHRASE = 'delete all data';
/** Typed to delete what is kept for all projects (ADR-0049). */
export const MY_DATA_PHRASE = 'delete my data';

export function confirmationMatches(input: string, phrase: string): boolean {
  return input.trim().toLowerCase() === phrase.toLowerCase();
}
