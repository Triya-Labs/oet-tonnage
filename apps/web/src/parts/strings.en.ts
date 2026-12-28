// English strings of the part authoring screen (M4.1a, ADR-0050). Merged in app/i18n.ts.
export const partStrings = {
  'parts.newName': 'New part',
  'parts.params.points': '{name}: {n} points',

  // Errors (say what to change, docs/UI-DESIGN.md §5)
  'parts.error.paramEntry': 'Write each parameter as name=value; "{text}" has no "=".',
  'parts.error.paramEmpty': 'Give {name} a value or remove it.',
  'parts.error.paramTwice': '{name} is given twice.',
  'parts.error.pointsInCell': '{name} is a list of points; edit it in the panel below the table.',
  'parts.error.paramUnknown': 'A {kind} has no {name}; clear it.',
  'parts.error.paramMissing': 'A {kind} needs {names}.',
  'parts.error.inputName': 'Start the name with a letter or _, then letters, digits or _.',
  'parts.error.inputReserved': 'The name {name} is reserved by the expression language; pick another.',
  'parts.error.inputTwice': 'This input name is used twice.',
  'parts.error.number': '"{text}" is not a number',
  'parts.error.primitiveId': 'An id has no colon or space.',
  'parts.error.primitiveTwice': 'This id is used twice in the part.',
  'parts.error.point': 'Line {line}: write a point as x, y.',

  // Kinds (KERNEL §1)
  'parts.kind.plate-rect': 'Plate, rectangle',
  'parts.kind.plate-circle': 'Plate, circle',
  'parts.kind.plate-polygon': 'Plate, polygon',
  'parts.kind.annulus': 'Annulus / ring',
  'parts.kind.cylinder': 'Cylinder',
  'parts.kind.cone': 'Cone frustum',
  'parts.kind.sphere-zone': 'Spherical zone',
  'parts.kind.torus': 'Coil (torus/helix)',
  'parts.kind.revolve': 'Revolve',
  'parts.kind.extrude': 'Extrude',
  'parts.kind.pipe': 'Pipe (dataset)',
  'parts.kind.tube': 'Tube',
  'parts.kind.section': 'Section (dataset)',
  'parts.kind.fixed': 'Fixed weight',
  'parts.kind.area': 'Area × rate',
  'parts.kind.volume': 'Volume × rate',
  'parts.kind.bar': 'Bar (by sizes)',
  'parts.kind.head': 'Dished end',
  'parts.kind.helicoid': 'Spiral blade',

  // Inputs table
  'parts.inputs.label': 'Inputs',
  'parts.inputs.empty':
    'No inputs: every dimension is a number. Add an input (Ctrl+Enter) to make the part scale.',
  'parts.input.name': 'Name',
  'parts.input.nameDescription':
    'Name used in expressions (D, t_shell, n_ribs). Renaming updates every expression.',
  'parts.input.unit': 'Unit',
  'parts.input.unitDescription': 'Unit the value is in. Parts are authored in mm and kg.',
  'parts.input.default': 'Default',
  'parts.input.defaultDescription':
    'Used when nothing else gives a value (no entered value, table row or binding).',
  'parts.input.binding': 'Binds to',
  'parts.input.bindingDescription':
    'Equipment property the input takes its value from where the part is used, e.g. shell.OD. Empty: not bound.',
  'parts.input.value': 'Test value',
  'parts.input.valueDescription':
    'Value in the test harness and where it came from: entered > table > binding > default (KERNEL §15.3).',
  'parts.unit.mm': 'mm',
  'parts.unit.kg': 'kg',
  'parts.unit.count': 'count',
  'parts.unit.deg': 'deg',
  'parts.unit.none': 'none',
  'parts.binding.none': 'Not bound',
  'parts.binding.shell.ID': 'shell inside diameter',
  'parts.binding.shell.OD': 'shell outside diameter',
  'parts.binding.shell.t': 'shell thickness',
  'parts.binding.body.length': 'length between the tangent lines',
  'parts.binding.element.ID': 'element inside diameter',
  'parts.binding.element.OD': 'element outside diameter',
  'parts.binding.element.t': 'element thickness',
  'parts.binding.nozzle.NPS': 'nozzle NPS',
  'parts.binding.equipment.emptyKg': 'equipment empty weight',
  'parts.binding.equipment.operatingKg': 'equipment operating weight',
  'parts.source.entered': 'entered',
  'parts.source.table': 'table',
  'parts.source.binding': 'binding',
  'parts.source.default': 'default',
  'parts.source.tableBasis': 'Table {table}, {key} → row {row}',

  // Primitives table
  'parts.prims.label': 'Primitives',
  'parts.prims.empty': 'No primitives. Add one (Ctrl+Enter): a plate, ring, cylinder, pipe or fixed weight.',
  'parts.prim.id': 'Id',
  'parts.prim.idDescription':
    'Short name, unique in the part; the BOM basis prints it (web.w = 0.3*D = 900).',
  'parts.prim.kind': 'Kind',
  'parts.prim.kindDescription':
    'Primitive shape or rate (PRD §12.1). Changing it keeps the parameters the new kind takes.',
  'parts.prim.qty': 'Qty',
  'parts.prim.qtyDescription':
    'Count, or an expression over the inputs (n_ribs). Negative subtracts: a hole, a cut-out.',
  'parts.prim.params': 'Parameters',
  'parts.prim.paramsDescription':
    'name=value; … in mm (kg, m², m³ for rates). A value can be an expression over the inputs: w=0.3*D; t=max(t_shell, 8).',
  'parts.prim.material': 'Material',
  'parts.prim.materialDescription':
    'Material spec. Empty uses the project form-default for the primitive’s form.',
  'parts.prim.formDefault': 'Form default',
  'parts.prim.note': 'Note',
  'parts.prim.noteDescription':
    'Leads the basis string (rib set: fixed 14 kg) so a checker knows what it is.',
  'parts.prim.weight': 'Weight',
  'parts.prim.weightDescription': 'Kernel weight at the test values, × qty. Hover for the basis.',

  // Saving
  'parts.save.noLibrary': 'The user library is not available yet; save to the project instead.',
  'parts.save.noProject': 'Open a project to save a part into it.',
  'parts.save.failed': 'The part could not be saved.',
  'parts.save.saved.project': 'Saved to this project. Use it from the Attachments or Internals tab.',
  'parts.save.saved.library': 'Saved to your library.',
  'parts.save.overwrites':
    'Saving replaces v{version}, which {n} row(s) of this project use; their weights change. Bump the version to keep them.',
  'parts.save.errors': '{n} error(s): fix them to save.',
  'parts.save.ready': 'Ready to save.',
  'parts.save.bump': 'Bump to v{version}',
  'parts.save.library': 'Save to library',
  'parts.save.project': 'Save to project',

  // Editor frame
  'parts.editor.title': 'Part authoring',
  'parts.editor.unsaved': 'Unsaved changes',
  'parts.editor.undo': 'Undo',
  'parts.editor.redo': 'Redo',
  'parts.editor.close': 'Close',
  'parts.editor.discardTitle': 'Discard the unsaved changes to this part?',
  'parts.editor.keepEditing': 'Keep editing',
  'parts.editor.discard': 'Discard',
  'parts.editor.open': 'New part',
  'parts.editor.openDescription':
    'Author a parametric part (plates, rings, pipes, fixed weights) for this project.',
  'parts.editor.edit': 'Edit part…',
  'parts.editor.editTicked': 'Edit part',
  'parts.editor.editDescription': 'Open a part in the editor. A built-in part is saved as your own copy.',
  'parts.layer.project': 'project',
  'parts.layer.library': 'library',
  'parts.layer.builtin': 'built-in',
  'parts.layer.pack': 'pack',
  'parts.origin.new': 'New part',
  'parts.origin.builtin': 'Built-in part: saving makes your own copy',
  'parts.origin.pack': 'Pack part: saving makes your own copy',
  'parts.origin.library': 'Library part',
  'parts.origin.project': 'Project part',
  'parts.meta.name': 'Name',
  'parts.meta.id': 'Part id',
  'parts.meta.version': 'Version',
  'parts.meta.category': 'Category',
  'parts.meta.tags': 'Tags',
  'parts.tables.label': 'Lookup tables',
  'parts.side.label': 'Preview and test harness',

  // Inspector
  'parts.inspector.none': 'Select a primitive to edit its parameters one by one.',
  'parts.inspector.title': '{id} · {kind}',
  'parts.inspector.optional': 'optional',
  'parts.inspector.label': 'text',
  'parts.inspector.pointsUnit': 'x, y per line (mm)',
  'parts.inspector.pointsHint':
    'One point per line; each coordinate is a number or an expression (R + 10, L/10).',

  // Preview
  'parts.preview.view': 'Preview view',
  'parts.preview.elevation': 'Elevation',
  'parts.preview.plan': 'Plan',
  'parts.preview.aria': 'Schematic of the part primitives, {view}, to scale',
  'parts.preview.notToScale': '{id} (not to scale)',
  'parts.preview.caption':
    'Each primitive to one scale, side by side. Dashed red: a hole (negative qty). Squares: weights without a shape.',
  'parts.preview.empty': 'Nothing to draw yet.',

  // Test harness
  'parts.harness.title': 'Test harness',
  'parts.harness.placeholder': 'default {value}',
  'parts.harness.qty': 'Instances',
  'parts.harness.noBindings': 'No input is bound to the equipment; the part weighs the same everywhere.',
  'parts.harness.total': 'Part weight',
  'parts.harness.basis': 'Basis',
  'parts.diagnostics.title': 'Checks',
  'parts.diagnostics.none': 'No problems found.',

  // Profile editor (M4.1b, ADR-0052)
  'parts.profile.title': 'Profile',
  'parts.profile.table': 'Profile points',
  'parts.profile.empty': 'No points yet: add rows, paste x, y columns, or start from a template.',
  'parts.profile.aria': 'Drawn profile of {id}, to scale',
  'parts.profile.noDrawing': 'The profile is drawn once it has two resolved points.',
  'parts.profile.axis': 'axis',
  'parts.profile.hint':
    'Each coordinate is a number in mm or an expression of the inputs (R + t/2). The drawing uses the test harness values. Paste two columns from a spreadsheet to replace many points at once.',
  'parts.profile.col.n': 'Point number, as labelled in the drawing',
  'parts.profile.col.radius': '{axis}: radius from the axis of revolution, mm (number or expression)',
  'parts.profile.col.coord': '{axis} coordinate, mm (number or expression)',
  'parts.profile.col.value': 'Value',
  'parts.profile.col.valueDescription': 'The point at the test harness values, mm',
  'parts.profile.col.valueBasis': '{a}, {b} at the test harness values',
  'parts.profile.error.negativeRadius': 'A radius cannot be negative; points lie on or right of the axis.',
  'parts.profile.error.expression': 'Not a number or an expression of the inputs.',
  'parts.profile.mode.revolveThin':
    'Thin wall: the points are the mid-surface line, revolved and multiplied by t. The line stays open.',
  'parts.profile.mode.revolveSolid':
    'Solid: no t, so the points close into a section that is revolved. Give t for a thin wall.',
  'parts.profile.mode.closed': 'The points close into a polygon (the last point joins the first).',
  'parts.profile.check.fewPoints': 'Needs at least {min} points; there are {n}.',
  'parts.profile.check.unresolved': 'Point {points} did not resolve at the test harness values; see Checks.',
  'parts.profile.check.negativeRadius': 'Point {points} is left of the axis (negative radius).',
  'parts.profile.check.repeated': 'Point {p} repeats point {before}; remove one.',
  'parts.profile.check.crossing':
    'Segment {a} crosses segment {b}: the weight of a crossed profile is wrong. Reorder or move the points.',
  'parts.profile.textToggle': 'Edit as text',
  'parts.profile.template.open': 'Start from a template…',
  'parts.profile.template.title': 'Profile template',
  'parts.profile.template.pick': 'Template',
  'parts.profile.template.dome-hole': 'Dome with hole',
  'parts.profile.template.knuckle': 'Crown and knuckle',
  'parts.profile.template.cone-cylinder': 'Cone to cylinder',
  'parts.profile.template.about.dome-hole':
    'Spherical dome of mid-surface radius Rc, rim diameter D at z = 0, central hole d (0 for none), n chords.',
  'parts.profile.template.about.knuckle':
    'Torispherical crown Rc with knuckle rk at mid-surface diameter D, straight flange sf below the tangent line, n chords per arc.',
  'parts.profile.template.about.cone-cylinder':
    'Cylinder D for length L, cone of height h down to diameter d, then cylinder d for length l. Use 0 to leave a length out.',
  'parts.profile.template.fieldHint': 'Numbers or expressions of the inputs; the points follow the inputs.',
  'parts.profile.template.apply': 'Replace the profile',
  'parts.profile.template.cancel': 'Cancel',
  'parts.profile.template.applied':
    'Profile replaced by the template ({n} points). Undo restores the previous one.',
  'parts.profile.template.needT':
    'Templates draw a thin wall; give the revolve a thickness t to weigh it as one.',
  'parts.profile.template.count': 'Give a whole number of chords from 1 to 96.',
  'parts.profile.template.reason.positive': '{field} must be more than 0.',
  'parts.profile.template.reason.notNegative': '{field} cannot be negative.',
  'parts.profile.template.reason.holeTooBig': 'The hole d must be smaller than the rim D.',
  'parts.profile.template.reason.rimTooBig': 'The rim D/2 cannot exceed the sphere radius Rc.',
  'parts.profile.template.reason.knuckleTooBig': 'The knuckle rk must be smaller than D/2.',
  'parts.profile.template.reason.crownTooSmall': 'The crown radius Rc must exceed D/2.',
  'parts.profile.template.unresolved':
    '{field} did not resolve at the test harness values; check the inputs.',
} as const;
