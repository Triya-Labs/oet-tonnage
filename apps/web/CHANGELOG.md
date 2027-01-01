# @oet/tonnage-web

## 1.1.0

### Minor Changes

- 74583a7: Build your own part, from the Internals, Attachments and Supports tabs. Pick a shape, type its sizes and see its weight and a picture. Sizes can be formulas as in a spreadsheet (`=Shell ID - 60`), a hole is a piece with a minus quantity, and a part can hold other parts. It is saved in the project as you type, and one button keeps it for all your projects. Bars in a part take the material of its plates.
- c5d1900: The Data book goes out to Excel and comes back. Save this table, all tables or only your changes, edit the workbook, and read it in again: every difference is shown before anything is changed. A company standard can be one Excel file that colleagues read into their own Data book.
- 94cb2c0: Nozzle projections, allowances and cost rates can be changed in the Data book, for this project or as the values new projects start with.
- 54b15f6: New Data book (button in the top bar): every table the app uses, from flange weights to saddle sizes, on one screen. Click a cell and type. Your value turns blue and the built-in one stays beside it, one click away. Say whether a change counts for this project or for all your projects. Add missing sizes, sections and materials; they appear in the pick lists. Support sizes can be replaced by your company's own table, started from the general sizes or blank.
- 7c25b06: Changing the shell diameter now changes the heads, cone ends and skirt that were joined to it, and says what moved. Elements whose diameters do not fit each other show a warning. No weight of an existing project changes.
- 33f6022: Equipment list: a project opens on a page with every item, its size, preliminary thickness, weights and what is still to check. Paste a register from Excel to create many items at once, copy an item, see totals by group, and type the datasheet or bid weight to see the difference from ours in percent. A size can be left open until it is known.
- 9e792c5: Tables show only the columns that say something: empty ones are left out and "More columns" brings them back. The weight and the material stay in view on a small laptop, also in a wide table. Each tab shows how many rows it holds.
- e58eacb: "Add an item" opens one list of 81 attachments and internals for vessels, columns, reactors, exchangers and tanks. The items that are usual on the equipment show as included, not needed or still open, and the list of checks says which are not settled.
- 97f161d: Attachments and internals have a size sheet: each piece drawn to scale, sizes that take a number or a formula, and where the item goes. It replaces the text cell for inputs. The size tables of brackets, guides, davits, hinges, skirt openings, insulation rings and locking collars can be changed in the data book.
- 94cb2c0: Bolting for flanges of 26 to 60 inch, ASME B16.47 Series B nozzles, the missing Indian beams, channels and angles, hollow sections, and STD and XS pipe above 48 inch.
- 7c25b06: Choosing the plate material now also sets matching flanges, pipe and bolting, and keeps the skirt and supports in carbon steel. Nozzle sizes can be typed or pasted as 150 NB, DN 50 or 6", and a size that cannot be read is an error instead of a 2 inch nozzle. No weight of an existing project changes.
- 396ff68: Nozzle lists paste as datasheets write them: Nozzle No., Service, Facing, WNRF, LWNRF, 150# RTJ. The paste asks whether the projection is measured from the shell or from the centreline of the vessel and works out the neck length. A pasted manway gets its blind flange and davit. Service and facing are printed in the nozzle list.
- c92f49e: The strip under the table now counts problems from every tab, including errors only a table shows and pasted cells that were not understood, and says when nozzles or supports are not entered. Click it for the list; each line opens the tab where it is put right.
- 36a9cec: An engineer's words everywhere: no screen shows a table id, a version number or a code any more. The Package menu is now File, Maturity is Design stage, "mod" and "alw" are modelled and allowance. Messages name the item and the table and say what to change. Reports print equipment types, categories and part sources in words.
- 7754229: The Library window, the Standard packs dialog, the first part editor and the rate and stress tables of the Settings tab are gone. The Data book now lists My parts, Settings has My data (save it to a file, read one, company standard files of version 1.0), and a part of your own can take its sizes from a table pasted from Excel. Projects, issued revisions, library files and standard files of version 1.0 open with the same weights.
- 94cb2c0: Steel sections are picked from a list with their weight per length on tanks, spheres and custom parts, and legs can be hollow sections.
- 0cfb912: Supports are now sized for the weight of the vessel full of water, not for its diameter alone. A long or heavy vessel gets heavier saddles, legs, brackets or skirt base, and the reason is given. **Weights change** for built-in supports without typed sizes where the standard size does not carry the vessel. For example the two saddles of a drum of 3200 mm inside diameter weigh 788 kg at 5 m and 1271 kg at 20 m between tangent lines.

  New skirts get one Skirt base with a choice of plain ring, gussets, anchor chairs or a continuous top ring; its anchor bolts follow weight and wind. Brackets can have continuous top and bottom rings. Legs can be any angle, channel or I-beam from the Indian, European or US section tables.

- 7512a83: Supports have a new screen. Under the list of supports is a scale drawing with letters beside a table of sizes: black sizes follow the vessel, and a size you type turns to colour and can be undone. Pick the skirt base, bracket or leg arrangement with a button, pick the leg section from the Indian, European or US list, and read why the size was chosen. The Inputs column with its `name=value` text is gone from the Supports tab.
- c92f49e: Default saddle and leg sizes now follow the vessel diameter, and brackets the load on them, from published support details. **Weights change** for items that use the built-in supports without typed sizes. Before → after, kg:

  | Shell OD × t, mm | Two saddles | Legs (1.5 m) |
  | ---------------- | ----------- | ------------ |
  | 800 × 8          | 81 → 60     | 209 → 51     |
  | 1200 × 10        | 248 → 90    | 209 → 71     |
  | 1576 × 12        | 514 → 168   | 209 → 100    |
  | 2024 × 12        | 917 → 335   | 209 → 242    |
  | 2500 × 12        | 1505 → 502  | 209 → 217    |
  | 3000 × 12        | 2319 → 714  | 209 → 368    |

  A project saved with the older sizes shows a notice on the Supports tab and a warning until "Use the current sizes" is clicked. Typed sizes and issued revisions do not change.

### Patch Changes

- 396ff68: Preliminary thickness includes full vacuum for steel up to 315 °C, worked out without stiffening rings. Low-pressure drums and columns that are also designed for vacuum come out thicker and heavier than before.
- 36a9cec: An edit made just before the page is closed or reloaded is now saved. It was often lost, and a new project with it.
- 396ff68: Exchangers with a split-ring floating head (AES and the like) get an estimated number of tubes, so their bundle is weighed. The gap between shell and tubes is an estimate; type the number of tubes when the datasheet gives it.
- Updated dependencies [2513dd8]
- Updated dependencies [3dde97a]
- Updated dependencies [74583a7]
- Updated dependencies [54b15f6]
- Updated dependencies [7c25b06]
- Updated dependencies [33f6022]
- Updated dependencies [396ff68]
- Updated dependencies [e58eacb]
- Updated dependencies [97f161d]
- Updated dependencies [94cb2c0]
- Updated dependencies [7c25b06]
- Updated dependencies [396ff68]
- Updated dependencies [802eadb]
- Updated dependencies [36a9cec]
- Updated dependencies [f2b282f]
- Updated dependencies [7754229]
- Updated dependencies [396ff68]
- Updated dependencies [0cfb912]
- Updated dependencies [c92f49e]
  - @oet/tonnage-core@1.1.0

## 1.0.0

### Major Changes

- First stable release of the Tonnage PWA (1.0).

  - Builders and tabs for every equipment type, a live weight panel (shared-scale weight schedule, delta chip, BOM subtotals), sketches with a drafting layer, revisions, compare, cost pages, a thickness helper, a library with parts, lookup tables and standard packs, and imperial display units.
  - Four visual styles, Drafting sheet (default), Instrument panel, Workshop ticket and Professional (plain blue and white, larger type, AAA text contrast, for readers new to engineering software), each in light and dark, chosen from described cards in Settings; motion that stops under `prefers-reduced-motion`; WCAG AA contrast enforced for all eight token sets; an axe sweep over every route, style and theme.
  - PDF, workbook, CSV, BOM and material take-off reports in the Drafting sheet style regardless of the on-screen style.
  - Full sample project with one equipment of each type; in-app Help that works offline; offline PWA with no network requests while you work.
  - First visit under 2 MB gzipped with all four styles; edit-to-live-panel update under 100 ms.

### Patch Changes

- Updated dependencies
  - @oet/tonnage-core@1.0.0
