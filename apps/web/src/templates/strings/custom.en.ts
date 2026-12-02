// Strings of the Custom equipment template: its quick-start form and the Lump weights tab (ADR-0081).
export const strings = {
  'template.custom.label': 'Custom',
  'template.custom.hint':
    'No builder: a lump weight per bucket from a vendor quote or datasheet, for air coolers, plate exchangers and packaged items. A bucket left blank is not weighed.',
  'template.custom.description': 'Description',
  'template.custom.descriptionPlaceholder': 'e.g. Air cooler, 4 bays, 2 fans per bay',
  'template.custom.notes': 'Notes',
  'template.custom.error.noWeight': 'Enter a weight for at least one bucket.',

  'template.custom.tab.intro':
    'The vendor’s or datasheet’s weight for each bucket. The maturity allowance is added on top; a blank bucket is not weighed.',
  'template.custom.tab.description': 'Description',
  'template.custom.tab.notes': 'Notes',
  'template.custom.tab.total': 'Total with allowance',
  'template.custom.tab.notCustom': 'This equipment has no lump weights.',
} as const;
