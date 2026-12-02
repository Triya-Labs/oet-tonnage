# Tonnage — UI design brief

Status: v0.1. The UI is non-negotiable in quality: technical, beautiful, fluent, modern, and understandable by a non-techy engineer. This brief sets the direction; a thread building UI loads it alongside the PRD §22.

## 1. Direction in one paragraph

Tonnage should feel like a precision instrument, not a SaaS dashboard: calm surfaces, dense but breathable tables, numbers that line up, one accent colour used only for "live" things (the current weight, the active tab, the focused cell), and a sketch that updates as you type. Nothing bounces; things settle. Engineers should recognise the vocabulary of a datasheet and a BOM instantly.

## 2. Layout

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ Top bar: Tonnage ▪ project name ▪ rev ▪ unit toggle ▪ search ▪ ⚙ ▪ Home ▪ Issue│
├──────────────┬──────────────────────────────────────────┬─────────────────────┤
│ Project tree │ Equipment header (tag · service · qty ·  │ Live panel          │
│ ▸ Columns    │   maturity chip · doc no · rev · type)   │ ┌─ sketch ────────┐ │
│   C-101 ●    │ Tabs: Elements Nozzles Supports Internals│ │  (SVG elevation)│ │
│   C-102 ○    │       Piping Platforms Insulation Custom │ └─────────────────┘ │
│ ▸ Vessels    │       Settings                           │ Fabrication  12.4 t │
│ ▸ Exchangers │ ┌─ editable table ─────────────────────┐ │  modelled   11.8    │
│ ▸ Tanks      │ │ mark qty NPS cls type sch proj … kg  │ │  allowance   0.6    │
│              │ │ N1   1   6   150 WN  40  200 … 11.8 │ │ Empty        13.1 t │
│ + equipment  │ │ …                                    │ │ Operating    31.0 t │
│              │ └──────────────────────────────────────┘ │ Shop hydro   29.2 t │
│              │ status strip: 42 rows · 3 warnings       │ Site hydro   33.0 t │
│              │                                          │ CG 6.2 m · soft: 2  │
└──────────────┴──────────────────────────────────────────┴─────────────────────┘
```

- ≤1366 px: tree collapses to a 48 px rail with icons; live panel becomes a right drawer (toggle) or a bottom strip showing the five totals.
- ≥1920 px: live panel widens to show BOM section subtotals under the weights.
- No page-level horizontal scroll ever; tables scroll internally.
- **Home** replaces the editor when no project is open (and via the folder button in the top bar): New project, Import package, search, Recent, All projects, links. **Settings** (gear) is a dialog: appearance and units, profile, datasets, danger zone (ADR-0046). First run: Home offers "Open sample project" (a drum and a tray column, an editable copy) and a six-step dismissible tour (ADR-0047).

## 3. Visual system

- **Type**: one variable sans (self-hosted, subset) for UI; tabular figures (`font-variant-numeric: tabular-nums`) in every numeric cell; monospace only for ids/basis strings.
- **Scale**: 12/13/14/16/20/24 px; tables default 13 px with 28 px rows (dense) and a "comfortable" 34 px option.
- **Colour**: neutral greys (warm-cool neutral, not pure grey); one accent (teal/blue family) for live values, focus, active tab; semantic: warning amber, error red, success green — used only for diagnostics. Dark theme is designed, not inverted: raised surfaces lighter than background, accent slightly desaturated.
- **Density tokens**: spacing 4/8/12/16/24/32; radius 6 (controls) / 10 (panels); borders 1 px hairlines; shadows only for popovers.
- **Motion**: 120–180 ms ease-out for hover/focus/tab switch; live-panel numbers tick (count-up ≤200 ms) when they change; no entrance animations, no parallax.
- **Icons**: one line-icon set, 1.5 px stroke, 18/20 px; every icon has a tooltip; never icon-only for destructive actions.

## 4. Components

- **EditableTable**: header with units; type-ahead selects; inline validation (cell border + message on focus); paste from Excel with a column-mapping dialog on first paste; row actions on hover (duplicate, move, delete); "basis" tooltip on computed cells; keyboard: Tab/Shift-Tab, Enter (edit/commit), Esc, arrows, Ctrl+D duplicate row, Ctrl+Enter new row.
  Built in M3.1 (ADR-0030, `src/components/table/`): Enter or F2 edits; typing over a cell replaces it and arrows then commit and move; Enter commits and moves down, Tab commits and moves right; Space toggles a checkbox; Delete clears; Alt+Up/Down moves a row; Ctrl+Delete deletes it; Ctrl+C copies the focused cell. The paste mapping is remembered per table for the session. Try it at `/lab.html`.
  Without `onChange` the grid is read-only (revision list, diffs).
- **Revisions dialog** (M3.9, ADR-0033): opened from "Revisions" in the equipment header. Issue form (rev, next working rev, prepared by, initials, company, reason), issued revisions with a Verified/Mismatch hash check, print a revision (PDF/XLSX), and compare two of {issued revisions, working state}: changed inputs, per-bucket weights, line changes. Issuing restarts undo.
- **MaturityChip**: Datasheet / Preliminary / Detailed / Vendor-verified with distinct, non-traffic-light colours (grey, blue, teal, green).
- **WeightCard**: label, modelled, allowance, total; total large; a thin bar shows allowance share.
- **Sketch**: SVG elevation; nozzles as ticks with marks; supports; platform bands; insulation hatch; hover highlights the table row and vice versa.
  Built in M3.3 (ADR-0032, `src/sketch/`): elements to scale from the kernel's `bodyLayout`, centre line, dashed tangent lines, skirts in a support tint, invalid elements dashed in the error colour; the caption gives TL–TL and overall length. Insulation (ADR-0041) is drawn as hatched bands under the covered elements, hot and cold hatched differently, with a minimum drawn thickness; nozzles, supports and platforms are drawn when their tabs land.
  Built in M3.3 (ADR-0032, `src/sketch/`): elements to scale from the kernel's `bodyLayout`, centre line, dashed tangent lines, skirts in a support tint, invalid elements dashed in the error colour; the caption gives TL–TL and overall length. Nozzles (tick + mark at elevation/orientation) and supports (saddles, legs, base ring, chairs, lugs) are drawn since M3.4 (ADR-0036); platforms and insulation are drawn when their tabs land.
  Tank sketch (M6.12, ADR-0072, `src/sketch/TankSketch.tsx`): the live panel draws a tank body from the kernel's `tankSketch` — shell courses to scale with their plate-line ids, the bottom plate, the roof (cone, dome or flat), curb angle, wind girders, spiral stairway or ladder with cage. Marks without an entered size are dashed stand-ins and the caption says so; a roof missing its slope or dome radius is drawn flat and dashed. Hover ties each part to its row (`<eq>:course:<i>`, `<eq>:wind-girder:<i>`, `<eq>:stairs`).
  Internals tab (M3.5, ADR-0034): one row per tray set, packing bed or demister; kind-specific columns, unused ones refused on the cell; weight and diagnostics from the kernel; a **Library part** row (ADR-0054) places a part instance (internal dome, vortex breaker, packing support…): Part (parts tagged `internal` and the project's own parts), Inputs (`name=value; …` as on Supports/Attachments), On element, Count (instances) and EL. "New part" / "Edit part…" sit above the table as on Attachments.
  Platforms tab (M3.5, ADR-0045): one row per platform with span, width, grating, handrail and ladder rates; weight from the kernel.
- **Tank tab (M6.10, ADR-0077, `src/builders/TankTab.tsx`)**: only for a tank, and in place of Elements. Tables in the shared EditableTable, top to bottom: Tank shell (ID, plate length, height, plates and weight from the kernel), Courses (height, thickness, from/to elevation, plates per course, finished and ordered weight, material), Bottom (type, annular width and thickness, sketch plate t, lap %, stiffener section and spacing, bottom Ø, weight), Roof (type, thickness, slope or dome radius, lap, stiffener grid for a flat roof, rise, plate area, roof weight), Roof structure (rafters, girders, columns of a supported cone: Fitted fills the count from the IS 803 default stated in the hint, section, count, member length), Curb angle (Fitted prefills the IS 803 minimum for the diameter, shown beside it; never added by itself), Wind girders (elevation, section — empty shows the IS 803 default the kernel uses — built-up parts, weight), Stairway or ladder (Fitted seeds a spiral up the shell; type, height, turns, width, clearance, stringer, kg/m, handrail, cage) and Roof handrail (Fitted, span, kg/m); then the liquids and hydrotest panel. Rows carry the kernel line ids, so hovering one lights the same part of the tank sketch and back. Quick-start has a fourth kind, Tank: diameter, shell height, course height, bottom and top course thickness, plate length, roof type and the roof and bottom plate thicknesses.
- **Tank nozzles, insulation and liquids (M6.11, ADR-0078)**: on a tank the Nozzles tab shows a read-only "On" column (shell course with its thickness, roof, or bottom, from the elevation; "(no elevation)" marks the first-course guess) in place of "On element"; the Insulation tab's "Applies to" becomes "Covers" (shell and roof, shell only, roof only) and the lining table is replaced by a note; the liquid level hints add where a stated level may reach in the roof space and that full is the top of the shell.
- **Exchanger tab (M5, ADR-0058, `src/builders/ExchangerTab.tsx`)**: only for an exchanger. Top: the TEMA selector (front head, shell, rear head with their names), the designation, what the type implies, "Apply TEMA defaults…" (two-step, one undo step: element stack, tubesheets, U-tube flag, floating head parts) and the kernel's TEMA/exchanger warnings; beside it the **tubesheet layout preview** (SVG to scale: shell ID, outer tube limit, pass and bend lanes, impingement plate, tube holes; caption with tubes, holes, OTL and passes; the kernel's message when no layout can be drawn). Below, four tables: Tubes (one row: OD, wall + basis mm/BWG, length, pitch, layout angle, passes, U-tube, datasheet count, estimated count and holes from the kernel with the basis on hover, material), Tubesheets (type, thickness, OD, material), Baffles (one row: type, cut %, count, spacing, thickness, material) and Bundle hardware (tie rods, partition plates, impingement plate, longitudinal baffle, floating head cover, split backing ring, expansion joint; a Fitted tick seeds the sizes). Tube OD, wall and pitch show to 0.01 mm. The live panel adds a **Tube bundle** row under the five weights (the kernel's `EquipmentResult.bundle`: total with modelled and allowance, per unit; never recomputed in the UI). On the Elements tab the liquids panel shows the shell-side and tube-side full volumes (`bodyCompartment` with `side`, the tube side with the dataset resolver), level hints follow each liquid's Side, the hydrotest row sums the per-side test water lines, and the non-editable bundle items appear in the displacement list.
- **QuickStart dialog**: one screen, ≤10 fields, sensible defaults, "Create" produces a complete equipment. A picker of wrapping chips on top lists the registered templates (`src/templates/`, ADR-0081): Vessel, Exchanger, Kettle reboiler, Tank, Stack, KO drum, Filter housing, Custom, and every template M7 adds; each swaps the form below and keeps the dialog. Custom asks for tag, description, a weight per bucket, maturity and notes; its equipment shows a Lump weights tab in place of Elements.
  Exchanger form (ADR-0058): a Vessel | Exchanger | Kettle reboiler switch under the title; tag, TEMA front/shell/rear, shell ID and thickness, tube OD, wall, length, pitch, passes.
  Kettle reboiler form (ADR-0064): shell fixed at K; tag, front/rear, port shell ID, kettle ID, shell thickness, shell length, tube OD, pitch, length, liquid level (weir); creates the kettle stack and a shell-side operating liquid. Opens on this form for a group named like kettles or reboilers.
  Built in M3.3 (ADR-0032): tag, orientation, ID, TL–TL, shell t, heads, head t, plate material, support, insulation thickness; lengths accept units (`6 ft`); Enter creates, Esc cancels; "Blank custom equipment" for lump weights. Every "+ equipment" opens it.
- **Piping/coils tab (M3.5, ADR-0040)**: one table of coils, limpet coils and pipe runs; the Item cell decides which cells apply (a coil has turns and mean diameter, a run has a length and fitting counts), NPS takes fractions, schedules come from the pipe dataset, then developed length, weight and coil-fluid weight from the kernel, then material.
- **Insulation/lining tab (M3.5, ADR-0041)**: two tables, insulation and lining; an "applies to" cell takes element labels, positions, ranges or a type name (`shells`, `heads`), empty = whole body; insulation and cladding pickers fill density and cladding mass from the presets and read "Custom" otherwise; area and weight from the kernel.
- **Attachments tab (M3.5, ADR-0042)**: one table of library parts (lugs, trunnions, clips, custom) and loose weights; the Item cell decides which cells apply, part inputs are one `name=value; …` cell, then element, elevation, loose weight and bucket, then the kernel's row weight with its basis.
- **Tab tables (conventions from the Elements tab, ADR-0032)**: rows are the model's own items; dimensions in datasheet order, then computed kernel values (position, weight with its basis on hover), then material; an optional cell cleared removes the field, a required number cleared becomes 0 and shows its error; a value in a column the row's type does not use is an error ("A shell has no straight flange; clear it."); kernel diagnostics with a field path show on that cell; changing a type drops fields it does not use and fills what it needs.
- **Liquids and hydrotest** (M3.6, ADR-0035, `src/builders/LiquidsPanel.tsx`): under the Elements table, three small tables: operating liquids (where, level mm or %, density, kernel volume and mass; the level cell's hover gives the valid range), the one-row hydrotest (shop/site fill, site level, water density and mass overrides, kernel water), and a read-only list of items that displace liquid. Liquids are part of the Elements tab, not a tab of their own (PRD §22).
- **Standard packs dialog (M4.4, ADR-0053)**: Settings → Standard packs → Manage packs…, or the Library dialog footer. One `EditableTable` of installed packs and the packs the open project references: Use (tick = the project uses the pack; undoable), Select, id, name, version, contents, attribution, licence, Status (Used by project, Project pins vX, Installed, Not installed; hover for why). Footer: Install pack file…; under the table: "Use newly installed packs in the open project" (on by default) and Remove (two-step) on the Select ticks. The import package preview lists the packs it will install.
- **Library dialog (M4.2, ADR-0049)**: top-bar Library button or Settings → Library. One read-only table of parts, materials and dataset overrides across built-in, library and project scopes with a Select tick (Space) as the only editable cell, a Status column (In use, Replaced, Replaces built-in, Project only, Also in library, Differs from library; hover for why), filters (scope, kind, search), Promote to library and Remove from library (two-step) on the ticks, Export library / Import library file in the footer. Settings' danger zone resets the library behind an export prompt and the typed phrase.
- **Part authoring** (M4, ADR-0050, `src/parts/`): "New part" / "Edit part…" above the Attachments and Internals tables open a near full-screen editor: name, id, version, category, tags; an Inputs table (name, unit, default, binding, kernel test value and its source); a Primitives table (id, kind, qty, `name=value; …` parameters, material, note, kernel weight with basis); an inspector with one field per parameter of the selected primitive; for a revolve, extrude or plate-polygon the **profile editor** (M4.1b, ADR-0052): the points as an EditableTable (#, two coordinates that are numbers or expressions, the value at the test harness) beside a to-scale drawing (revolve: axis and dashed mirror half; numbered points, crowded labels skipped; point ↔ row highlight on hover/click; points named in a warning in the error colour), a line saying how the points are read (open mid-surface line / closed section) and the shape checks (too few, unresolved, negative radius, repeated, crossing), "Start from a template…" for a revolve (dome with hole, crown and knuckle, cone to cylinder; fields are numbers or input expressions), and "Edit as text" (one `x, y` per line). Side by side when the inspector is at least 800 px wide, stacked below; on the right the scaled preview (elevation/plan, holes dashed red, rate kinds as tokens), the test harness (bound properties prefilled from the open equipment, instances), the part weight, basis lines and checks. Own undo; Esc or Close asks before discarding; Save to project (and to library once it exists), with a version-bump offer when rows use the version being replaced.
- **Lookup tables (M4.3, ADR-0051)**: a section of the part editor, and Library → tick one part → Edit lookup tables… for tables only. Tables listed on the left (New table, Import CSV…); the open table has name, key input, match (step / exact), the inputs it drives as removable chips with "Add an input…", its rows in EditableTable, a "Try a key" field that shows the row the calculation picks, Export CSV and a two-step Delete. CSV import is an inline step: key column, key input, match, one select per column (skip by default when the header is no input), replace rows or a new table, summary, problems and a preview grid. Own undo/redo; version with "Bump"; Save to library / Save to project; closing with unsaved changes asks.
- **DatasetPicker**: NPS/class/spec selects showing source and version on hover.
- **Diagnostics strip**: counts of warnings; click filters the table.
- **Empty states**: never blank — a one-line hint and a primary action.

## 5. Copy rules

- Plain engineering language: "Projection (mm)", "Shell cut-out deducted", "Prepared by".
- Tooltips explain _why_ a default is what it is ("≤12″ → 200 mm from the project projection table").
- Errors say what to change: "Projection must exceed flange thickness + pad thickness (currently 60 < 89)."
- Never "Oops", never exclamation marks.

## 6. Accessibility

Keyboard-complete (every table op, dialogs, tabs), visible focus rings, WCAG AA contrast in both themes, `prefers-reduced-motion` respected, labels on every input, live-panel updates announced politely.

## 7. Review checklist for UI PRs

- Screenshots at 1366×768 and 1920×1080, light and dark.
- No layout shift on live-panel updates.
- Tables usable with keyboard only.
- No external network requests (check DevTools).
- Sample project renders every tab without warnings.
