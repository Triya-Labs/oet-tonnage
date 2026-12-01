// Danger zone (PRD §21): wipe all data behind a typed confirmation and a forced export prompt first.
export const WIPE_PHRASE = 'delete all data';
/** Typed to reset the user library (ADR-0049). */
export const RESET_LIBRARY_PHRASE = 'reset library';

export function confirmationMatches(input: string, phrase: string): boolean {
  return input.trim().toLowerCase() === phrase.toLowerCase();
}
