// In-app help (M8 item H): the dialog chrome and one page per topic. Pages are plain strings so Help works offline
// like the rest of the app and stays type-checked by ../app/i18n. The per-tab pages take their heading and their
// one-line summary from the existing `tab.*` and `tabHint.*` strings; only the longer text lives here.
//
// Page format (rendered by ./HelpDialog): paragraphs are separated by a blank line; a paragraph whose lines all
// start with "- " is a bullet list. No markup beyond that. Copy rules: plain engineering language, no exclamation
// marks (docs/UI-DESIGN.md §5).
export const helpStrings = {
  'help.open': 'Help',
  'help.openTitle': 'Help: how Tonnage works, page by page (works offline)',
  'help.title': 'Help',
  'help.close': 'Close',
  'help.nav': 'Help topics',
  'help.group.start': 'Getting started',
  'help.group.tabs': 'The tabs of an equipment',
  'help.group.work': 'Working with tables and units',
  'help.group.outputs': 'Outputs and data',
  'help.search': 'Filter topics',
  'help.searchPlaceholder': 'Filter topics',
  'help.noTopic': 'No topic matches "{query}".',
  'help.thisTab': 'Help for this tab',
  'help.offline': 'This help is part of the app: it needs no connection.',
  'help.footer.issue': 'Something missing or wrong? Report an issue (opens in a new tab)',
  'help.footer.readme': 'Documentation on GitHub (opens in a new tab)',

  // Getting started
  'help.start.title': 'First steps',
  'help.start.body':
    'Tonnage estimates the weights, bill of materials and material take-off of static equipment from the data you have on a datasheet, and refines them as you add detail. Everything runs in this browser: there is no account and nothing is uploaded.\n\n' +
    'To start:\n\n' +
    '- On Home, choose "Open sample project" for a modelled example, or "New project" for an empty one.\n' +
    '- A new project opens on its equipment list. Paste your list from Excel to enter many items at once, or press Add equipment for one.\n' +
    '- Press the + beside a group in the project tree to open the New equipment form. Fill in the datasheet values and choose Create: the heads, shells and supports are filled in for you.\n' +
    '- Work through the tabs from left to right. The live panel on the right shows the weights while you type.\n' +
    '- Choose Reports for a PDF or workbook, or File to save the project as a file.\n\n' +
    '"Take the tour" on Home walks through the workbench in about a minute. Undo and redo (Ctrl+Z, Ctrl+Shift+Z) cover every edit, so you can try things safely.',

  'help.projects.title': 'Projects, groups and equipment',
  'help.projects.body':
    "A project holds sub-categories (groups), and a group holds equipment. The project tree on the left lists them with each equipment's fabrication weight and design stage.\n\n" +
    'Each equipment has a tag, a service, a quantity, a design stage and a revision label, shown above its tabs. Weights in the live panel are per unit; summaries and reports multiply by the quantity.\n\n' +
    'The kinds of equipment are vertical and horizontal vessels, shell-and-tube exchangers (including kettle reboilers), atmospheric tanks, spheres, silos, jacketed reactors, hairpin exchangers and custom equipment. The New equipment form offers each of them.\n\n' +
    'Projects are stored in this browser and saved on every change; the top bar shows when the last save happened. The folder button returns to Home, where you can search, open or delete projects and open a project file. A project is only as safe as the browser holding it, so save it as a file now and then.',

  'help.equipmentList.title': 'Equipment list',
  'help.equipmentList.body':
    'The first page of a project lists every item with its size, thickness, weight and what is still to check. "Equipment list" at the top of the project tree brings you back to it; the arrow beside a tag opens that item.\n\n' +
    '- Paste from Excel: copy the rows with their headings and paste them. The usual headings and units of a datasheet register are understood (MOC, T/T, design pressure in kg/cm² g, weight in MT), and you see which column goes where before the rows are added.\n' +
    '- Leave the thickness empty and give the design pressure and temperature: a preliminary thickness is worked out and marked with *. Click it to see how. Type a thickness and it is yours; clear it to have it worked out again.\n' +
    '- Pressures: 3.5 / FV means 3.5 and full vacuum, ATM is atmospheric, and 10 / 15 on an exchanger is shell side / tube side. Full vacuum is included for steel up to 315 °C, without stiffening rings; with rings a long shell can be thinner.\n' +
    '- Length is tangent to tangent for a vessel, the tube length for an exchanger and the height of the shell for a tank.\n' +
    '- To copy an item, use the copy button at the end of its row (Ctrl+D) and change the tag.\n\n' +
    '"Weights and comparison" shows all five weights. Type the weight from the client\u2019s datasheet or the vendor\u2019s bid, and the difference from ours is shown in percent. It never changes our weight. Totals by group are under the table.',

  'help.weights.title': 'Reading the weights',
  'help.weights.body':
    'Five weights are reported for every equipment: fabrication, empty, operating, shop hydrotest and site hydrotest. Each item counts in the weights that apply to it (a platform is in the operating and site hydrotest weights but not in the fabrication weight; test water is in the hydrotest weights only). "What counts in which weight" on the Settings tab shows these rules and lets you change them for one equipment.\n\n' +
    'Every weight is shown as three numbers:\n\n' +
    '- Modelled: what the model contains, worked out from the dimensions, thicknesses and tables.\n' +
    '- Allowance: the margin for what is not modelled, from the design stage of the equipment.\n' +
    '- Total: modelled plus allowance.\n\n' +
    'The margin is never hidden inside a figure. Weights are finished weights; the ordered weight (blanks, offcuts, scrap) is a separate column in the BOM and the material take-off. Hover a value to see its basis: the sizes and densities it came from.\n\n' +
    'The live panel also shows the centre of gravity, the liquid volumes and, for exchangers, the bundle weight. The screen, the reports and the saved files all show the same weights.',

  'help.maturity.title': 'Design stage and allowance',
  'help.maturity.body':
    'The design stage says how much of the equipment you have modelled, and sets the allowance:\n\n' +
    '- Datasheet only: main dimensions and thicknesses only; the largest allowance.\n' +
    '- Preliminary: elements, nozzles, supports and the main internals modelled; details by rule.\n' +
    '- Detailed: drawing-level model, including welded internals and externals, piping and custom parts.\n' +
    '- Vendor-verified: returned and corrected by the fabricator; the smallest allowance.\n\n' +
    'You set the stage yourself, above the tabs of the equipment. Tonnage warns about gaps, for example a column tagged Detailed with no internals, but never changes it. The percentages by group and stage are in the Data book, under Allowances. The Allowances on the Settings tab change them for one equipment, and the BOM shows the one that is used.\n\n' +
    'Equipment at the stages Datasheet only and Preliminary are listed as early-stage items in the project summary, heaviest first, so remaining effort goes where the uncertainty is.',

  // Tab pages: heading and summary come from tab.* / tabHint.*
  'help.tab.elements.body':
    'The body of a vessel or exchanger, listed from one end to the other: heads, shells, cones, spools, girth flanges and the skirt. Each row is one element with its diameter, thickness, length and material.\n\n' +
    '- Use the "Add element" selector above the table to add a shell, cone, head, skirt, spool or girth flange. The new row is sized like the nearest shell and placed by rule: a skirt first, a head last, anything else before the closing head.\n' +
    '- Ctrl+Enter adds a shell below the focused row. The Type cell accepts any type you type.\n' +
    '- Thickness is the nominal ordered thickness including corrosion allowance; there is no separate corrosion field.\n' +
    '- In a thickness cell, Alt+Enter opens the quick-thickness helper for preliminary sizing (see Quick thickness).\n' +
    '- Hover a row and the same part of the sketch lights up, and the other way round.\n\n' +
    'Operating liquids and hydrotest are at the end of the tab: a level and a density for each liquid, and the items that displace test liquid.',
  'help.tab.custom.body':
    'For equipment with no body to model, such as air coolers, plate exchangers or packaged items. Type each of the five weights, a description and notes. The design stage and allowance work as for any equipment.\n\n' +
    'These are numbers you bring from elsewhere (a vendor quote, a similar item), so write where they come from in the notes. The Attachments tab can add listed items and loose weights to custom equipment too.',
  'help.tab.exchanger.body':
    'Shown only for shell-and-tube exchangers. It carries what the Elements tab does not: the TEMA type, the tubes, tubesheets, baffles and bundle hardware.\n\n' +
    '- Choose the TEMA type, then "Apply TEMA defaults…" to fill in the shell, channels and heads. You can edit those afterwards on the Elements tab.\n' +
    '- The Tubes section gives the tube count, size and material, and a tubesheet layout preview shows the pattern.\n' +
    '- Baffles are one row for the whole bundle: a count, or a spacing from which the count follows.\n' +
    '- Bundle hardware (tie rods, pass partition plates, impingement plate, longitudinal baffle, floating head cover) is added by ticking Fitted; its sizes start from the shell and tubes and stay editable.\n' +
    '- Shell-side and tube-side hydrotest are reported separately, and the bundle weight is shown on its own.\n\n' +
    'Kettle reboilers and hairpins use the same tab with their own quick-start forms.',
  'help.tab.tank.body':
    'Shown for atmospheric tanks, where it replaces the Elements tab. It has sections for the shell courses, the bottom, the roof, the curb angle, wind girders, stairway or ladder and the roof handrail.\n\n' +
    '- Courses are rows of height, thickness and material from the bottom up; plate counts and areas are computed.\n' +
    '- The roof is a self-supported or supported cone, a dome or a flat roof; a supported cone roof also has its structure (rafters, girders, columns).\n' +
    '- A list of checks appears above the sections when the model notices something about the tank.\n' +
    '- The liquids and hydrotest panel at the end sets the operating level and the test fill.\n\n' +
    'Hover a row to light the same part of the sketch. The tank report prints the roof, structure and access sections.',
  'help.tab.nozzles.body':
    'One row per nozzle mark: quantity, NPS, pressure class, flange type, schedule, projection, the element it sits on, and whether it has a pad, a blind flange or a davit. Neck, flange, pad, blind and bolting weights come from the pipe, flange and bolting tables and are added to the pressure parts.\n\n' +
    '- Paste the nozzle list from Excel with its headings: the first paste asks you to check which column is which, and this is remembered for the session.\n' +
    '- Sizes in NB or inches, ratings such as 150# and flange types such as WNRF or LWNRF are read as they are.\n' +
    '- If the list gives the projection from the centreline of the vessel, say so when asked. The app takes off the outside radius; on a head it takes off the height of the head above its tangent line.\n' +
    '- A pasted manway gets a blind flange and a davit, unless the list has columns for them.\n' +
    '- Duplicate a row with Ctrl+D for a nozzle of the same size on another mark.',
  'help.tab.supports.body':
    'Saddles, legs, brackets, a skirt base or a ring girder. Add a row and pick the support; its sizes come from tables of common standard details, by the vessel diameter and the weight on it when full of water.\n\n' +
    '- Below the list is a scale drawing with letters and a table with the same letters. Click another row to see its sizes.\n' +
    '- Black sizes are automatic and follow the vessel. Type over any of them: it turns to colour and stays as typed until you press Undo.\n' +
    '- Pick the arrangement with the buttons: anchor chairs or a continuous top ring on a skirt base, continuous rings on brackets, bracing on legs. Legs can be any angle, channel, I-beam or pipe in the lists.\n' +
    '- Why this size says what load the support carries and which size was used. The ratings are estimates for a realistic weight, not a strength calculation.\n\n' +
    'To use your company standard instead, press the link to the table of sizes. It opens in the Data book, where you type your sizes or read them from Excel.',
  'help.tab.internals.body':
    'Trays, packing, demisters and listed items such as a vortex breaker or an internal dome. Click a row to see its sizes under the table.\n\n' +
    '- Shop fitted: clear it for trays or internals fitted on site; they then leave the fabrication and shop hydrotest weights.\n' +
    '- In test: tick it for an item installed during the hydrotest, so that it displaces test water.\n' +
    '- For trays, give the lowest and highest tray elevation and the spacing; the count follows unless you enter it.',
  'help.tab.piping.body':
    'Helical coils, limpet coils and pipe runs, from the pipe tables. Each row is a pipe size and schedule with its length (or pitch, turns and height for a coil), the element or elevation it sits at, and whether it is fitted in the shop.\n\n' +
    'Hairpin exchangers are modelled here as piping rows with return bends and closures.',
  'help.tab.platforms.body':
    'Platforms, ladders, cages and handrails by elevation. By default they count in the operating and site hydrotest weights and not in the fabrication weight ("What counts in which weight" on the Settings tab can change that). Paste elevations from Excel, or add a row per platform with its elevation, the angle it spans around the shell and its width.\n\n' +
    'The grating weight comes from the type of grating you pick. Give a ladder height and a ladder weight per metre to add a ladder, and a cage weight to add its cage.',
  'help.tab.insulation.body':
    'Insulation with its cladding, and lining, weld overlay or cladding of the pressure parts. An insulation row says what it applies to, hot or cold, the insulation material, thickness and density, the cladding, and an extra percentage of area for nozzles and attachments; the area and weight are computed.\n\n' +
    'By default insulation counts in the operating and site hydrotest weights. Lining and overlay are applied in the shop and count in every weight.',
  'help.tab.attachments.body':
    'Parts placed on the equipment, and loose weights such as an agitator or instruments. A part row names the part; its sizes follow the vessel. A loose weight is a number you enter.\n\n' +
    'To make your own, press Build your own part. Pick a shape, type its sizes and see its weight. A size can be a formula, as in a spreadsheet: =Shell ID - 60. For a hole, add the piece that is cut out with a minus quantity. Give a size a name when several pieces use it. The part is kept in this project; Save for all my projects keeps it for the others too. The same button is on Internals and Supports.',
  'help.tab.settings.body':
    'What is different for this equipment only: its usual materials, the allowances, what counts in which weight and the nozzle rules. An empty cell uses the project value. Press Ctrl+Delete on a row to go back to the project values.\n\n' +
    'Nozzle projections, allowances, cost rates and allowable stresses belong to the whole project. The links at the end of this tab open their tables in the Data book.',

  // Working with tables and units
  'help.dataBook.title': 'Data book: every number the app uses',
  'help.dataBook.body':
    'The Data book (button in the top bar) holds the tables behind every weight: flanges, pipes, exchanger tubes, bolting, steel sections, materials, support sizes and weights by area, volume or length. It also holds the nozzle projections, allowances and cost rates of your project.\n\n' +
    '- Click a cell and type. Your value turns blue, and the built-in one stays beside it as "was". Click it, or empty the cell, to put it back.\n' +
    '- "My changes apply to" says where a change counts: only in this project, or in all your projects. For nozzle projections, allowances and cost rates, "All my projects" are the values new projects start with; projects you already have keep theirs.\n' +
    '- Add row adds a size or an item that is missing. It then appears in the pick lists of the tabs.\n' +
    '- "Put all back" returns the whole table to the built-in values.\n\n' +
    'Supports have general sizes that follow the vessel and the load. To use your company standard, open its table under Supports and choose "Make my own table from these sizes" or "Make a blank table to fill in". Each row serves vessels up to the diameter you type. The app then takes your sizes as they are and does not change them for the load. A cell you leave blank uses the general size.\n\n' +
    'Save to Excel gives one sheet per table, laid out as on the screen. Change it, then use Read from Excel. You see every difference first and decide. A blank cell leaves the value as it is, and the unit is read from the column head. "Only my changes" makes one file with your company values that a colleague can read into their own data book.\n\n' +
    'Values for all your projects stay in this browser. A project you send to someone takes along the values it uses.',
  'help.tables.title': 'Editing tables and the keyboard',
  'help.tables.body':
    'Every tab is a table you can drive from the keyboard, much like a spreadsheet.\n\n' +
    '- Arrow keys move between cells. Tab and Shift+Tab move right and left.\n' +
    '- Enter or F2 edits the focused cell; Enter commits and moves down, Tab commits and moves right, Esc cancels.\n' +
    '- Typing over a cell replaces it. Space toggles a checkbox. Delete clears a cell.\n' +
    '- Ctrl+Enter adds a row, Ctrl+D duplicates the row, Alt+Up and Alt+Down move it, Ctrl+Delete removes it.\n' +
    '- Ctrl+C copies the focused cell. Ctrl+V pastes from Excel, one cell or a block of rows.\n' +
    '- Empty columns that are rarely needed are left out. "More columns" under the table shows them all, and pasted values bring their columns with them.\n' +
    '- Ctrl+Z undoes and Ctrl+Shift+Z redoes, across the whole project.\n\n' +
    'Pick lists accept type-ahead. A cell with a problem is outlined and the message is shown when it has focus. Hover a column header for what the column means, and a computed cell for its basis.',
  'help.units.title': 'Units and rounding',
  'help.units.body':
    'Everything is stored and computed in SI units (mm, m², m³, kg, kg/m³). The Metric and Imperial buttons in the top bar change how the open project is shown: inches, feet, pounds and short tons, with the unit in every column header. Switching changes no stored value and no weight.\n\n' +
    'The default for new projects is set in Settings. Each project keeps its own choice once created. NPS and pressure class are never converted.',
  'help.helper.title': 'Quick thickness',
  'help.helper.body':
    'A sizing aid for Datasheet-only equipment. In a shell or head thickness cell, press Alt+Enter, enter the design pressure, design temperature, joint efficiency and corrosion allowance, and Tonnage calculates the required thickness and rounds it up to your plate series.\n\n' +
    'It covers internal pressure only, to ASME VIII-1 formulas. It does not check nozzle reinforcement, external pressure, flanges, supports, wind or seismic loads, and it is not a design calculation. Add any liquid head to the design pressure yourself.\n\n' +
    'The allowable stress comes from the allowable stress table in the Data book (public vendor values, which you can change) or from a value you type. Applying the thickness marks the cell as calculated and can raise the design stage to Preliminary. The calculation is printed at the end of the report.',

  // Outputs and data
  'help.reports.title': 'Reports and workbooks',
  'help.reports.body':
    'The Reports menu makes files in this browser from the weights on screen; nothing is uploaded.\n\n' +
    '- Weight report (PDF): an A4 report of the selected equipment with header, sketch, weight summary, BOM by section, nozzle schedule, material take-off and appendix.\n' +
    '- Workbook (Excel) and BOM as one table (CSV) for the same equipment.\n' +
    '- Project summary (PDF) and project workbook: every equipment with its five weights, design stage, totals by group and the early-stage items.\n' +
    '- Material take-off (PDF or Excel): by material and form for managers, and by grade, form and thickness or NPS for procurement.\n\n' +
    'Each report prints the revision, the profile you set in Settings as "Prepared by", the tables used and a check number, so a vendor can confirm that a PDF belongs to the project file received. Reports always use the same layout, whatever theme or style the screen uses.',
  'help.cost.title': 'Cost estimate',
  'help.cost.body':
    'Tonnage ships with no prices. To get an indicative cost, open Cost rates in the Data book and add your own: material rates per kg for each material and form, fabrication rates per kg for each kind of equipment, and amounts or percentages for items such as NDT, PWHT, painting, transport and overhead. The currency is any text; nothing is converted.\n\n' +
    'Material rates are applied to the ordered weight plus scrap, fabrication rates to the fabrication weight. The cost page appears in reports only when the project has cost rates, and every page is marked as an estimate. The uncertainty shown is the allowance divided by the modelled weight, which follows the design stage.\n\n' +
    'The rates belong to the project. Tick "Leave out the cost rates" when you save a file, or "Leave out the costs" for a report, to send weights only.',
  'help.revisions.title': 'Revisions',
  'help.revisions.body':
    'Issuing a revision keeps the entries, the table values used and the weights of one equipment, stamped with your name, the time, the revision label and a reason. Use it when you send something out: for enquiry, for approval, vendor return.\n\n' +
    '- Open Revisions in the equipment header, enter the revision and the next one you go on working in, and issue it.\n' +
    '- Issued revisions cannot be edited or deleted. Each one is checked for changes whenever the list is shown.\n' +
    '- You can print a PDF or workbook of any issued revision, and compare two revisions, or a revision with the present state, item by item.\n\n' +
    'Undo starts again after an issue, because the issue itself is not undoable. Your name and company come from the profile in Settings.',
  'help.packages.title': 'Project files and comparing',
  'help.packages.body':
    'A project file (.tonnage.zip) holds a project or some of its equipment, with every part and table value it uses, its revisions and, if you like, its cost rates. It gives the same weights on any computer, so it is what an estimator and a vendor send each other, and the safe copy of your work. All of this is in the File menu.\n\n' +
    '- Save as a file: choose the whole project or selected equipment, and tick "Leave out the cost rates" to send weights only.\n' +
    '- Open a file: it opens as a new project or is added to the open one. Equipment you already have can be updated or added as separate copies. Nothing is added to your own data for all projects unless you choose it. The app tells you when a file was changed after it was saved.\n' +
    '- Keep a file up to date (Chrome and Edge): every change is also written to a file you choose, for example in a synced folder.\n' +
    '- Compare two files: pick two files, or the open project and a file, and see which equipment were added, removed or changed, with the change of each weight and of each item.\n\n' +
    'A reminder appears when a project has not been saved as a file for a few days.',
  'help.library.title': 'My parts, my data and company standards',
  'help.library.body':
    'What you make or change can count for one project or for all your projects.\n\n' +
    '- My parts, first in the Data book, lists the parts you built or received. Open one to change it, or press Use in all my projects. A part that is still used somewhere cannot be deleted; the app says where.\n' +
    '- My data, in Settings, saves everything you keep for all projects to one file, and reads such a file on another computer.\n' +
    '- A company standard is best kept as one Excel file. Fill the tables of the Data book, press Save to Excel, and let colleagues use Read from Excel.\n\n' +
    'A company standard file made for the first version of Tonnage can still be read in Settings, under My data. Tick it for each project that follows it. If a project follows a standard that this browser has not read, the list of checks says so and the general sizes are used.\n\n' +
    'A project you send to someone takes along the parts and values it uses.',
  'help.offline.title': 'Offline use, privacy and your data',
  'help.offline.body':
    'After the first visit everything Tonnage needs, tables and reports included, is stored in the browser, so it works with no connection. Your browser may offer to install it; the app does not need that. When a new version is ready a banner offers to reload, and it never reloads while you are editing.\n\n' +
    'There is no account, no analytics and no network request while you work. Projects, your own data and the settings are kept in this browser. That means:\n\n' +
    '- Clearing site data, or using a private window, removes them. Save projects as files to keep a copy outside the browser.\n' +
    '- A project is not on another computer until you open its file there.\n' +
    '- Settings → Danger zone wipes everything after you confirm it; save your files first.\n\n' +
    'Reports and revisions keep a record of the tables they were made with. If a value in a table is wrong, use "Report an issue" (it opens GitHub in a new tab).',
} as const;
