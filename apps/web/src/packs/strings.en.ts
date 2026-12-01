// English UI strings for the standard packs dialog and its Settings entry (M4 item 4, ADR-0053). Merged in
// ../app/i18n.ts; same copy rules (docs/UI-DESIGN.md §5).
export const packStrings = {
  'packs.title': 'Standard packs',
  'packs.intro':
    'A standard pack is a company or project standard as data: lookup tables that replace the built-in defaults of parts (support dimensions, chair counts…) and parts of its own. Install a pack once in this browser, then tick Use for each project that follows that standard.',
  'packs.noProject': 'Open a project to choose which packs it uses.',
  'packs.loading': 'Reading installed packs…',
  'packs.unavailable': 'Packs cannot be stored in this browser: {reason}',
  'packs.problems': '{count} stored packs could not be read and are not used: {list}',
  'packs.table': 'Installed standard packs',
  'packs.empty': 'No packs installed. Install a pack file from oet-datasets or your company.',
  'packs.col.use': 'Use',
  'packs.col.useHint':
    'Tick to use this pack in the open project; its tables then replace the built-in defaults.',
  'packs.col.select': 'Select',
  'packs.col.selectHint': 'Tick packs, then remove them from this browser.',
  'packs.col.id': 'Id',
  'packs.col.name': 'Name',
  'packs.col.version': 'Version',
  'packs.col.contents': 'Contents',
  'packs.col.attribution': 'Attribution',
  'packs.col.license': 'Licence',
  'packs.col.status': 'Status',
  'packs.contents': 'Tables {tables} · parts {parts}',
  'packs.status.used': 'Used by project',
  'packs.status.usedHint':
    'The open project uses this pack: its tables replace part tables of the same name.',
  'packs.status.used-other-version': 'Project pins v{pinned}',
  'packs.status.used-other-versionHint':
    'The project was set up with another version; the installed one is used and the result carries a warning. Untick and tick Use to pin the installed version.',
  'packs.status.installed': 'Installed',
  'packs.status.installedHint': 'Installed in this browser; not used by the open project.',
  'packs.status.missing': 'Not installed',
  'packs.status.missingHint':
    'The project references this pack but it is not installed here, so its tables are not used. Install it, or untick Use to stop referencing it.',
  'packs.install': 'Install pack file…',
  'packs.installHint':
    'A pack .json file (DATA-MODEL §6): lookup tables, parts and an attribution. Pick its table .csv files with it.',
  'packs.installed': 'Installed {name} v{version}.',
  'packs.installedUsed': 'Installed {name} v{version}; the open project now uses it.',
  'packs.replaced': 'Installed {name} v{version} in place of v{previous}.',
  'packs.same': '{name} v{version} is already installed.',
  'packs.installFailed': 'Not installed: {reason}',
  'packs.warnings': '{count} warnings: {list}',
  'packs.useOnInstall': 'Use newly installed packs in the open project',
  'packs.selected': '{count} selected',
  'packs.remove': 'Remove ({count})',
  'packs.removeConfirm': 'Confirm remove ({count})',
  'packs.removeWarning':
    'Projects that use a removed pack keep their reference and report it as not installed; their supports fall back to the built-in defaults.',
  'packs.removed': 'Removed {count} pack(s) from this browser.',
  'packs.cancel': 'Cancel',
  'packs.failed': 'The packs could not be changed: {reason}',
  'packs.close': 'Close',
  'packs.counts': 'Installed {installed} · used by this project {used}',
  'packs.open': 'Standard packs…',

  'settings.packs': 'Standard packs',
  'settings.packsHint':
    'Company or project standards as data (support dimensions, chair counts…), installed in this browser and used per project.',
  'settings.packs.open': 'Manage packs…',
  'settings.packs.counts': 'Installed {count}',

  'import.packsInstall':
    'Standard packs in the package that are not installed here will be installed: {list}.',
  'import.packsKept': 'Pack {id}: v{installed} is installed here and kept (the package has v{version}).',
} as const;
