import { describe, expect, it } from 'vitest';
import { WIPE_PHRASE, confirmationMatches } from './danger';

describe('typed confirmation', () => {
  it('accepts the phrase regardless of case and surrounding space', () => {
    expect(confirmationMatches(WIPE_PHRASE, WIPE_PHRASE)).toBe(true);
    expect(confirmationMatches(`  ${WIPE_PHRASE.toUpperCase()} `, WIPE_PHRASE)).toBe(true);
  });
  it('refuses anything else, including a prefix', () => {
    expect(confirmationMatches('', WIPE_PHRASE)).toBe(false);
    expect(confirmationMatches(WIPE_PHRASE.slice(0, -1), WIPE_PHRASE)).toBe(false);
  });
});
