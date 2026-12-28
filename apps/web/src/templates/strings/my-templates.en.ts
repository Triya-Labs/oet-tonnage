// Strings of user equipment templates (ADR-0095): the picker entry, the start-from-template form and the
// Save as template dialog.
export const strings = {
  'template.mine.label': 'My templates',
  'template.mine.hint':
    'Start from an equipment you saved as a template. The model is copied; tag, service and references are yours to set.',
  'template.mine.list': 'Saved templates',
  'template.mine.empty':
    'No templates yet. Open an equipment and choose “Save as template” in its header; it is kept in this browser for every project.',
  'template.mine.unavailable': 'Saved templates are not available in this browser.',
  'template.mine.problems': 'Some saved templates could not be read: {list}',
  'template.mine.detail': '{type}, {maturity}',
  'template.mine.usesParts': '{n} custom part(s) and {m} material grade(s) come with it.',
  'template.mine.kept':
    'This project already has a different {items}; the project’s copy is used, not the template’s.',
  'template.mine.delete': 'Delete template',
  'template.mine.deleteConfirm': 'Delete “{name}”? Equipment already made from it is not affected.',
  'template.mine.deleteYes': 'Delete',
  'template.mine.deleteNo': 'Keep',
  'template.mine.pick': 'Choose a template.',

  'template.save.button': 'Save as template',
  'template.save.buttonTitle': 'Keep this equipment as a template to start new equipment from',
  'template.save.title': 'Save as template',
  'template.save.hint':
    'Saved in this browser for every project. It keeps everything you entered on the tabs; the tag, service, unit/area, PDS and P&ID references and document number are left out.',
  'template.save.name': 'Template name',
  'template.save.description': 'Description',
  'template.save.descriptionPlaceholder': 'e.g. 2 m KO drum, SS 316L internals',
  'template.save.nameRequired': 'Enter a name.',
  'template.save.replaces': 'A template with this name exists; saving replaces it.',
  'template.save.includes': 'Includes {n} custom part(s) and {m} material grade(s) from this project.',
  'template.save.notEvaluated':
    'The equipment has not been weighed yet, so the custom parts and material grades it uses are not included.',
  'template.save.unavailable': 'Saving templates is not available in this browser.',
  'template.save.save': 'Save template',
  'template.save.cancel': 'Cancel',
  'template.save.saved': 'Saved “{name}”.',
  'template.save.failed': 'Could not save the template: {message}',
} as const;
