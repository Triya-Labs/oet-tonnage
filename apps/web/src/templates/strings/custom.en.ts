// Strings of the Custom equipment template: its quick-start form and the Lump weights tab (ADR-0081).
export const strings = {
  'template.custom.label': 'Custom',
  'template.custom.hint':
    'Type the weights from a vendor quote or datasheet, for air coolers, plate exchangers and packaged items. A weight left blank is not counted.',
  'template.custom.description': 'Description',
  'template.custom.descriptionPlaceholder': 'e.g. Air cooler, 4 bays, 2 fans per bay',
  'template.custom.notes': 'Notes',
  'template.custom.error.noWeight': 'Enter at least one weight.',

  'template.custom.tab.intro':
    'The vendor’s or datasheet’s weights. The allowance of the design stage is added on top; a blank weight is not counted.',
  'template.custom.tab.description': 'Description',
  'template.custom.tab.notes': 'Notes',
  'template.custom.tab.total': 'Total with allowance',
  'template.custom.tab.notCustom': 'This equipment has no typed weights.',
} as const;
