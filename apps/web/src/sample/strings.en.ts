// Sample project strings (ADR-0105): the Home text, and one short note per tab on the sample equipment.
// The notes say what to look at; they never quote a weight (the kernel computes every number).
export const sampleStrings = {
  'sample.label': 'Sample note',
  'sample.hide': 'Hide sample notes',
  'sample.show': 'Show sample notes',
  'sample.note.V-101.elements':
    'Horizontal drum: two 2:1 heads and a shell, listed end to end. Change a thickness and watch the five weights move.',
  'sample.note.V-101.nozzles':
    'Seven nozzle marks. Projection and reinforcing pad come from the project rules in Settings, not from typed values.',
  'sample.note.V-101.supports': 'Saddle supports sized from the vessel, from a part kept in this project.',
  'sample.note.V-101.insulation':
    'An insulation layer on the shell; see the Insulation/lining table for what it covers.',
  'sample.note.C-101.elements':
    'Tray column in stainless steel: the material defaults are overridden for this equipment only, the rest of the project is carbon steel.',
  'sample.note.C-101.internals': 'Trays and a packed section, each weighed from its own inputs.',
  'sample.note.C-101.platforms': 'Platforms with grating and handrail, weighed from the platform presets.',
  'sample.note.R-301.elements':
    'Jacketed reactor: the jacket is an element of the stack, with its closure ring and fluid; the jacket fluid shows in the operating weight.',
  'sample.note.R-301.attachments':
    'Agitator and drive are loose weights: entered values, since there is no dataset for a vendor agitator.',
  'sample.note.E-201.elements':
    'Shell, channel and heads of a floating-head exchanger. Tubes, tubesheets and baffles are on the Exchanger tab.',
  'sample.note.E-201.exchanger':
    'TEMA AES with a datasheet tube count, baffles from the spacing and a floating head with backing ring. The bundle weight has its own line.',
  'sample.note.E-301.elements':
    'Kettle reboiler: port shell, cone and enlarged kettle shell. Built by the Kettle quick-start from its default inputs.',
  'sample.note.E-301.exchanger':
    'U-tube bundle inside the kettle. The shell-side liquid level is measured from the bottom of the kettle shell.',
  'sample.note.E-401.piping':
    'A hairpin is a piping list: inner pipe, return bend, flanges and bolted pairs, outer pipe as the annulus, closures and crossover.',
  'sample.note.E-401.elements':
    'No body elements: the whole weight is on the Piping/coils tab, with each fluid on the side it runs.',
  'sample.note.T-301.tank':
    'Atmospheric tank: courses, bottom, roof structure, wind girder and stair are sections of this one tab, and the liquids panel is here too.',
  'sample.note.TK-501.elements':
    'Storage sphere on columns with X-bracing. The shell is one element; columns and bracing are part of the sphere body.',
  'sample.note.S-401.elements':
    'Silo: hopper cone first, then cylinder and flat roof. The stored solid is the operating contents.',
  'sample.note.S-401.supports': 'A leg set with bracing, as a built-in part you can open and edit.',
  'sample.note.AC-101.custom':
    'Custom equipment: a lump weight per bucket from a vendor quote, with its maturity setting the allowance.',
} as const;
