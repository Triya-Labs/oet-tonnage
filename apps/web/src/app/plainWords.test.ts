// ADR-0146: the words on the screen are an engineer's. This reads every string of the app, so a new one that brings a
// software term back fails here. Reports keep table versions and the check number as their record (`report.*`), and
// `lab.*` is the test page of the table component, which no link opens.
import { describe, expect, it } from 'vitest';
import { strings, templateStrings } from './i18n';

const TERMS =
  /\b(datasets?|presets?|kernel|buckets?|maturity|packages?|overrid\w*|form[- ]defaults?|content hash|hash|manifest|schema|IndexedDB|local storage|NTS|alw|primitives?|bindings?|lump weights? per|element stack|ids?)\b|KERNEL|ADR-|→ Settings/i;
/** Words with a second meaning an engineer uses: a bundle's inside diameter (ID) is not an id. */
const allowed = (text: string): string => text.replace(/\bID\b|\{\w+\}/g, '');

describe('plain words', () => {
  it('no string uses a software term', () => {
    const found = Object.entries({ ...strings, ...templateStrings })
      .filter(([key]) => !/^(report|lab)\./.test(key))
      .filter(([, text]) => TERMS.test(allowed(text)))
      .map(([key, text]) => `${key}: ${text}`);
    expect(found).toEqual([]);
  });
});
