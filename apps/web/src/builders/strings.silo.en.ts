// Strings of the silo / hopper quick-start (ADR-0084). Merged in app/i18n.ts.
export const siloStrings = {
  'quickstart.silo.error.fill': 'Must be between 0 and 100 %.',
  'quickstart.silo.error.angle': 'Must be more than 0° and less than 90°.',
  'quickstart.silo.error.outlet': 'Must be less than the inside diameter ({max} mm).',
  'quickstart.silo.error.coneRoof': 'A cone roof needs an inside diameter above its {min} mm crown opening.',
} as const;
