# Tonnage — Product Requirements Document

Draft v0.1 · 2026-11-01 · Open Engineering Tools · Author: Shubham

> Canonical living copy: https://claude.ai/artifact/XaA3v9SnoiVMZiPiJeYskG. This file is the in-repo snapshot that every Claude Code thread reads. Keep the two in sync; the repo copy wins for implementation.

## 1. Overview

Tonnage is a free, private, in-browser PWA that turns a static-equipment datasheet or drawing into an auditable fabrication-weight, BOM, MTO and indicative-cost estimate in minutes. It serves EPC estimators and fabrication vendors with one model, one file format and one set of numbers.

| Item | Value |
| --- | --- |
| Name | Tonnage |
| URL | https://tonnage.openengtools.com |
| Repos | `oet-tonnage` (app), `oet-datasets` (community datasets and standard packs) |
| License | MIT (app and datasets), with catalogue attribution notices |
| Platform | Open Engineering Tools (openengtools.com) — no login, no cookies, no telemetry, fully offline-installable |
| Equipment | Pressure vessels (vertical/horizontal), shell-and-tube exchangers, atmospheric tanks, plus spheres, silos/hoppers, jacketed reactors, hairpin exchangers as templates |
| Status | PRD v0.1 — all decisions resolved in the 2026-11-01 interview; no hard release date |

## 2. Problem and users

At bid stage, static-equipment weight drives cost, civil loads and project risk, yet most items get a thumb-rule weight plus a 10–20 % margin because nobody has time to model the details. The same blunder then flows unchanged into the vendor's quote.

**EPC side.** Critical items (reactors, columns, heavy vessels, exchangers, large API 650 tanks) are modelled in PV-Elite/Aspen; the remaining items are estimated from preliminary thicknesses in Excel with no accounting for welded internals (rings, trays, cones, vortex breakers, baffles), welded externals (stiffeners, limpet coils, clips, lugs, trunnions), real support weights, real nozzle construction (flange + neck + blind + bolting + davit) or attached piping. Licensor-supplied drawings with complex internals (helical baffles, domes with holes, curved blades) can hide up to 40 % of fabrication weight and are only computed with ad-hoc spreadsheets. Margins end up either too conservative or insufficient; on exotic materials a small miss wipes out the product margin.

**Vendor side.** Fabricators are short of engineering manpower and prioritise running jobs > high-value enquiries > low-value enquiries. They often quote directly on the EPC's datasheet weight without re-deriving it, so an EPC error becomes a shared project risk.

| Persona | Context | What they need from Tonnage |
| --- | --- | --- |
| EPC static/mechanical engineer | Bid stage, many PDS, hours per item at best | Datasheet → five weights + BOM in <10 min; details that are normally skipped modelled by default; honest allowance |
| EPC procurement/cost engineer | Cross-checks vendor bids, builds cost basis | Material take-off by family × form, project roll-up, indicative cost, revision-stamped PDFs |
| Fabrication vendor estimator | Several enquiries from several EPCs, same project | Open the EPC package, correct it, add missed items, return a revision; ordered-material BOM and plate list |
| Civil/structural (indirect) | Preliminary piling and structure | Empty, operating, hydrotest weights and CG height from the same model |
| Checker/manager (indirect) | Reviews numbers before issue | Every line traceable to a primitive, a dataset row and a formula; maturity visible per item |

## 3. Goals, success criteria, non-goals

Tonnage succeeds when a Detailed-maturity model lands within ±3 % of the final fabrication weight and a plain drum takes under 10 minutes from datasheet to five weights.

**Goals**

1. One model serves EPC and vendor: same file, same numbers, revision-stamped, diffable.
2. Details that are skipped today (internals, externals, supports, nozzle construction, piping, insulation) are modelled by default, not by exception.
3. Any shape on a licensor drawing can be approximated from first principles without CAD and saved for reuse.
4. Every number is auditable: primitive → formula → dataset row with provenance.
5. Margins shrink visibly as modelling maturity rises.

**Success criteria (v1 exit)**

| Criterion | Target | How verified |
| --- | --- | --- |
| Accuracy, Detailed maturity | Modelled fabrication weight within ±3 % of PV-Elite / vendor final weight | Community-contributed real items (anonymised); maintainer cannot supply company data |
| Accuracy, Preliminary maturity | Modelled + allowance brackets the final weight in ≥90 % of cases | Same set |
| Speed | Plain drum: datasheet → five weights in <10 min from cold start | Timed walkthrough on the sample project |
| Bulk entry | 300-row nozzle list pasted from Excel in one action | Test fixture |
| Integrity | Package export → import on another machine → identical PDF hash; v1 packages open in every later version | Automated round-trip test; migration tests |
| Datasets | 100 % of transcribed rows carry provenance; ≥5 % spot-checked against a second source | Dataset test suite |
| Reference cases | Drum, column with trays, BEU/AES exchanger, API 650 tank, licensor reactor with internals — hand-checked expected weights pass | `reference-cases/` in CI |

Adoption signals (GitHub stars, issues from EPC/vendor users, contributed packs) are hoped for, not criteria.

**Non-goals**

- Air coolers (fin-fan) and plate exchangers: enter as custom equipment with a lump weight and maturity tag.
- Floating roofs: v2, or a custom part.
- Full design calculations (nozzle reinforcement, API 650 course design, wind/seismic): only the quick-thickness helper of §15.
- Cloud sync, accounts, collaboration servers: file packages in a user-synced folder are the sharing mechanism.
- 3D CAD or drawing production: the auto-sketch is schematic only.
- Shipping any priced rate card: cost templates are empty.
- Baking a named company standard (e.g. EIL) into the app: standards are community packs.

## 4. Core principles

Every feature is tested against these five rules; a feature that breaks one is out.

1. **Private by construction.** No backend, no account, no cookies, no analytics, no runtime CDN or font fetch. All computation and storage happen in the browser; the only network calls are the app's own static assets for install/update.
2. **One primitive kernel.** Every weight — shell course, dished head, nozzle, saddle, tray ring, tank rafter — is a tree of geometric primitives × thickness × density, or length × kg/m, area × kg/m², volume × kg/m³, or a looked-up fixed weight. Vessel, exchanger and tank builders are guided templates that generate primitives; the custom-part builder exposes the same primitives directly.
3. **Auditable by default.** Each BOM line shows its basis (dimensions, material, density or dataset row and version). Revisions freeze inputs, resolved dataset values and outputs. PDFs carry rev and content hash.
4. **Honest numbers.** Modelled weight and allowance are always separate; maturity is always printed; estimates are labelled estimates; nothing is silently defaulted without being visible and overridable.
5. **Fast at parity with Excel.** Tables, keyboard navigation and Excel paste for every bulk entry; a live panel that recalculates on every keystroke.

## 5. Domain model

A project holds equipment; equipment holds line items generated by builder tabs; every line item resolves to primitives and dataset rows. The rule matrix decides which weight buckets each line item lands in.

```
Project (units, rule matrix, allowance matrix, projection table, form-default materials, rate card, doc-number pattern, revisions)
  └─ Sub-category (free taxonomy)
       └─ Equipment (tag, type template, qty, maturity, rev snapshots, doc no.)
            └─ Builder tabs: Elements · Nozzles · Supports · Internals · Piping/coils · Platforms · Insulation/lining · Custom parts
                 └─ Line items (one category tag each) ──► Rule matrix ──► fabrication / empty / operating / shop hydro / site hydro
                      └─ Primitives (geometry × thickness × density; pipe/tube/section from DB; fixed; area; volume; negative qty = hole)
                           └─ Datasets and material library (versioned JSON with source, revision, src_value; user override; reset)
```

Builder tabs are guided templates: they generate and keep in sync the primitives a user could also have built by hand in Custom parts. Nothing computes outside the primitive kernel.

**Entities and stable identity**

| Entity | Key fields | Identity |
| --- | --- | --- |
| Project | name, client, enquiry/job no., unit system, sub-categories, settings (rule matrix, allowance matrix, projection table, plate series, scrap %, rate card, doc-number pattern), project-scoped datasets/parts | UUID; never reused |
| Equipment | tag, service, qty, type template, orientation, unit/area, PDS/P&ID ref, design code label, maturity, working rev, notes | UUID stable across revisions and packages (diff relies on it) |
| Element | type (head, shell, cone, skirt, flat head, flange…), ID/OD, thickness, length, material, position in stack | UUID |
| Line item | category, source (builder tab or custom), primitive tree, material, qty, flags (shop/site, installed-during-test), overrides | UUID; carries basis string for the BOM |
| Primitive | kind, dimensions or expressions, qty (negative = subtraction), material ref | child of line item |
| Part (library) | inputs, lookup tables, primitive tree with expressions, scope (built-in / library / project), reference note/image | UUID + semver; packages snapshot the version used |
| Revision snapshot | frozen equipment state incl. resolved dataset values and outputs, profile, timestamp, label, reason, content hash | immutable |
| Dataset | rows, version, source, provenance per row, user overrides layered on top | name + version |

## 6. Weight buckets and material basis

Five weights are reported for every equipment; each line item lands in them according to its category and the project's rule matrix, overridable per item.

**Default rule matrix (project-editable, exportable in packages)**

| Category | Fabrication | Empty | Operating | Shop hydrotest | Site hydrotest |
| --- | --- | --- | --- | --- | --- |
| Pressure parts (shells, heads, cones, flat heads, girth flanges) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Nozzles (neck, flange, pad, blind, bolting, davit) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Supports (skirt, saddles, legs, base ring, chairs, brackets) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Welded internals (rings, baffles, vortex breakers, support grids) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Welded externals (stiffeners, clips, lugs, trunnions) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Coils / attached piping (shop-fitted) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Lining / weld overlay / cladding | ✓ | ✓ | ✓ | ✓ | ✓ |
| Trays (shop-fitted flag on) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Trays (site-fitted) | – | ✓ | ✓ | – | ✓ |
| Packing, demister (site-added) | – | – | ✓ | – | – |
| Platforms, ladders, handrails | – | – | ✓ | – | ✓ |
| Insulation + cladding | – | – | ✓ | – | ✓ |
| Fireproofing | – | – | ✓ | – | ✓ |
| Loose / operating equipment (agitator, pump, instruments) | – | – | ✓ | – | – |
| Operating liquid (level-based) | – | – | ✓ | – | – |
| Test water (100 % fill) | – | – | – | ✓ | ✓ |
| Anchor bolts | – | – | – | – | – |

Hydrotest water is computed from the modelled internal volume (shell, heads, cones, nozzle necks) at 1000 kg/m³ (editable for seawater/glycol), with an override field. Internals displacement reduces test and operating liquid only when the item is flagged *installed during test*: default off for packing and demisters, on for shop-fitted trays. Exchangers report shell-side and tube-side hydrotest separately (shell-side test with bundle in).

**Material basis.** Every primitive reports *finished* weight (surface or developed area × nominal thickness × density). Where a standard stock formula exists it also reports *ordered* weight: dished-head blanks (blank diameter by head type plus thinning allowance), cone developed blanks, pipe and tube cut from standard lengths, tank plates per course by standard plate length. A project-level scrap/offcut % per material form (plate, pipe, forging, section) covers the rest. Fabrication/empty/operating/hydro weights always use finished weight; ordered weight is a separate BOM and MTO column for procurement.

**Thickness.** The thickness entered is the nominal ordered thickness including corrosion allowance; there is no separate CA field. Weld metal is ignored by default; an optional project % on fabrication weight exists for users who book it.

## 7. Maturity and allowance

Allowance is a function of how much was modelled, not a gut percentage: each equipment carries a manual maturity tag (shown as "Design stage", ADR-0146), and the project's allowance matrix maps category × maturity to a default %.

| Maturity | Meaning | Typical default allowance (project-editable) |
| --- | --- | --- |
| Datasheet only | Main dimensions and thicknesses from PDS; nozzles by list; internals unknown | 15–20 % on fabrication |
| Preliminary | Elements, nozzles, supports and main internals modelled; details by rule | 8–12 % |
| Detailed | Drawing-level model incl. welded internals/externals, piping, custom parts | 3–5 % |
| Vendor-verified | Returned and corrected by the fabricator | 0–2 % |

Rules:

- Maturity is set manually per equipment; the tool only warns (e.g. "no internals modelled on a column tagged Detailed"), it never infers.
- The matrix is category × maturity so an estimator can keep 0 % on pressure parts at Detailed while holding 10 % on internals.
- Per-equipment override of any matrix cell is allowed and shown in the BOM.
- Every output prints three numbers per weight: modelled, allowance, total — the margin is never hidden inside a figure.
- The project summary lists "soft items": equipment at Datasheet/Preliminary maturity sorted by weight, so remaining estimating hours go to the heaviest uncertainty.
- Maturity and allowance flow into costing (§16) so cost uncertainty is reported for free.

## 8. Builder: pressure vessels

A vessel is an ordered element stack along its axis; everything else (nozzles, supports, internals, piping, platforms, insulation, attachments) attaches to elements by elevation and reads their diameters.

**8.1 Quick-start form.** New equipment opens one compact form: type, orientation, inside diameter, shell thickness, tangent-to-tangent length, head type and thickness, material form-defaults, support type, design P/T (optional, feeds §15). It generates the default stack, support and insulation entries; everything is editable afterwards.

**8.2 Element stack (Elements tab).** Ordered list bottom→top (vertical) or left→right (horizontal). Element types: hemispherical / 2:1 ellipsoidal / torispherical (crown & knuckle radii) / flat head; shell course(s); cone or toriconical swage; skirt (cylindrical or conical); custom girth flange (pair, with bolting); nozzle-less spool. Each element: ID or OD basis, thickness, length/height, straight flange, material. The tool computes tangent lines, element elevations, inside volume, inside and outside surface areas, CG height, and draws the elevation sketch. Multi-diameter columns and stacked vessels are just longer stacks.

**8.3 Liquid.** Operating liquid entered as level (from bottom tangent line or %) and density; the kernel computes the exact partial volume including heads (vertical) or horizontal segment fill (cylinder + heads). Per-element liquid override for compartmented vessels. Hydrotest per §6.

**8.4 Nozzles (Nozzles tab).** A table, one row per nozzle mark: qty, NPS, rating, flange type (WN / SO / LWN / lap joint), schedule, projection (default from the project projection table by NPS range, e.g. ≤12″ → 200 mm, >12″ → 250 mm; editable per row), inside projection for set-in or internal extension, blind (y/n), bolting (from dataset), reinforcing pad (y/n; OD and thickness default by rule, editable), davit (manways), element it sits on and elevation/orientation (for the sketch). Weight = neck pipe from pipe DB + flange from flange dataset + pad annulus + blind + studs/nuts + davit fixed weight − shell cut-out (project toggle, default on). Excel paste and duplicate-row are first-class. LWN and nozzles in heads use the same composition with a different neck source.

**8.5 Supports (Supports tab).** Generic parametric parts with defaults driven by vessel OD and weight: skirt (cylinder/cone + base ring + anchor chairs or bolt ring + fireproofing area), saddles (web, base plate, ribs, wear plate, count), legs (section from DB + base plates + bracing), lug/bracket supports, ring girder. All dimensions editable; standard packs (§12) can replace defaults with a company table. Anchor bolts are excluded. Fireproofing on skirts is area-based (thickness × density preset), operating only.

**8.6 Internals (Internals tab).** Trays: elevation range + spacing → count (editable); deck weight = cross-section area × kg/m² preset by tray type (sieve / valve / bubble-cap / dual-flow / chimney, downcomer allowance, material); an annulus support ring + bolting bar is auto-added per tray (welded internal). Packing: bed height × area × kg/m³ by packing type; support grid, hold-down grid, distributors/redistributors as kg/m² or fixed-weight items. Demisters: area × kg/m². Vortex breakers, baffles, internal domes, packing support rings: library parts or custom parts.

**8.7 Piping and coils (Piping/coils tab).** Helical internal coil and external half-pipe (limpet) coil: pipe NPS/schedule or half-pipe size, mean diameter, pitch (default pipe OD + 50 mm), turns or covered height → developed length × kg/m; coil fluid optional in operating. Piping list: rows of NPS, schedule, material, straight length, fittings counts (B16.9 LR elbow, tee, reducer, flange pairs) from the fittings dataset; flagged internal/external and shop/site. Conventional jackets are stack elements plus closure rings; dimple jackets are area-based.

**8.8 Platforms (Platforms tab).** Per platform: elevation, angular span, width → area × kg/m² preset (grating + framing type); handrail by kg/m along the edge; ladders by kg/m height plus cage kg/m. Platform clips/brackets welded to the shell are count × fixed weight (welded external). Platforms are operating-only.

**8.9 Insulation and lining (Insulation/lining tab).** Insulation: type (hot/cold), thickness, density, cladding sheet kg/m², applied to selected elements; area computed from outer surface incl. heads with a "+ nozzles/attachments %" field; reported as its own BOM section (type, area m², thickness, density, cladding, kg). Lining/weld overlay/cladding: thickness × density or kg/m² on selected elements (fabrication by default).

**8.10 Attachments and custom (Attachments/custom tab).** Lifting lugs, trunnions, tailing lugs, insulation and pipe-support clips, earthing bosses, nameplate brackets and the rest of the list of attachments: count × a built-in item that takes its sizes from the vessel. Custom parts per §12. Loose/operating items (agitator, mounted pump, instruments) as fixed weights in the operating bucket.

**8.11 Settings tab.** Equipment-level overrides of the rule matrix, allowance cells, form-default materials, shop/site hydrotest segregation, and the quick-thickness helper.

## 9. Builder: shell-and-tube exchangers

An exchanger reuses the vessel builder for shell, channel/bonnet, heads, saddles and nozzles; the exchanger-specific core is tubesheet + bundle, and the key input is the tube count.

**9.1 TEMA configuration.** Front head (A, B, C, N, D), shell (E, F, G, H, J, K, X), rear head (L, M, N, P, S, T, U, W) chosen by letter; the choice sets the default stack (channel + cover, bonnet, kettle enlarged shell as a cone + larger cylinder), tubesheet count and type (fixed, stationary + floating), floating-head cover and backing ring (library parts by shell ID), expansion joint (fixed weight or bellows library part).

**9.2 Tube count.** Inputs: shell ID, TEMA type (sets OTL clearance rule), tube OD, pitch, layout angle (30/45/60/90), passes, impingement and pass-partition lane allowance. The kernel estimates count by an OTL-area method calibrated to published count tables and shows it as an editable value flagged *estimated*. A datasheet count always wins. A tubesheet layout preview draws the grid inside the OTL with pass lanes so the engineer sees the count. U-tubes compute count per leg and bend lengths from the layout.

**9.3 Tubesheets.** Thickness, OD (shell ID + gasket/bolting allowance by type), material (forging/plate); hole deduction = count × hole area × thickness. Clad tubesheets as lining layers. Stationary and floating tubesheets each a line item.

**9.4 Tubes.** Count × effective length × kg/m from the tube dataset (OD, BWG/wall, material); straight or U; tube-side fluid volume from tube ID for operating.

**9.5 Baffles and bundle hardware.** Baffle types in v1: single-segmental (cut %), double-segmental, no-tubes-in-window, full support plates; count from spacing or entered; weight = disc area clipped by the cut chord − tube holes − OTL clearance, × thickness. Tie rods and spacers (count, diameter, length) from pipe/bar data; pass-partition plates (count, height, length, thickness); impingement plate; sealing strips; longitudinal baffle for F/G/H shells. Helical and rod baffles are parametric library parts.

**9.6 Outputs beyond the five weights.** Bundle weight (tubes + tubesheets + baffles + tie rods/spacers + floating head + partition plates) as a separate line for pulling and rigging; shell-side and tube-side operating liquids as separate entries; shell-side and tube-side hydrotest as separate numbers (shell-side test with bundle in).

**9.7 Templates.** Double-pipe/hairpin exchangers are a template over the piping list (pipe DB rows + fittings + return bends). Kettle reboilers are an E/K template with the enlarged shell cone in the stack.

## 10. Builder: atmospheric tanks

One tank builder covers shop-built small tanks and API 650-style field-erected tanks; the difference is which rows the user fills.

| Area | Inputs | Weight basis |
| --- | --- | --- |
| Shell | Course table: height × thickness per course (or one thickness), diameter, material; standard plate length (6/8/10 m) | Course area × t × ρ finished; plate count per course = perimeter ÷ plate length rounded up for ordered weight |
| Bottom | Flat: annular plate width/thickness + sketch plate thickness; lap-weld allowance % (default 5 %, project setting); optional bottom stiffener grid (sections from DB, spacing) for elevated/skid tanks; double bottom option | Area × t × ρ × (1 + lap %) |
| Roof | Self-supported cone (slope), supported cone (rafters, girders, columns from section DB; count by rule-of-thumb spacing, editable), dome (radius), flat plate with stiffeners (section grid); roof plate lap allowance % | Developed area × t × ρ × (1 + lap %) + sections × length × kg/m |
| Curb and wind girders | Top curb angle from section DB; top and intermediate wind girders as a section or built-up (table by tank diameter, editable) | Perimeter × kg/m or plates |
| Nozzles and manways | Same table as vessels (§8.4); shell manways with reinforcing plates; roof nozzles | §8.4 |
| Internal piping | Dip pipes from top nozzles, heating coils, suction/drain piping | §8.7 piping list |
| Access | Spiral stairway + handrail (kg/m along the helix), ladders, roof platforms/handrail | kg/m, kg/m² presets |
| Liquid | Design liquid level and SG; hydrotest to top of shell or to a stated level | §6 |
| Insulation | As §8.9 on shell and roof | §8.9 |

Notes:

- Floating roofs are out of scope for v1; model as a lump weight or a custom part.
- Tank weights follow the same five buckets; "fabrication" for a field-erected tank means shop-fabricated plate and structure weight, with erection excluded.
- Exotic-material small tanks are the case where every row matters; the maturity tag and allowance matrix apply as for vessels.

## 11. Equipment templates

Templates are quick-start forms that generate a default stack and tabs from the same kernel; they add no new physics.

| Template | Generated stack / defaults | New primitive needed |
| --- | --- | --- |
| Vertical vessel / column | Head – shell – head – skirt or legs; trays/packing tabs on | none |
| Horizontal vessel / drum | Head – shell – head on two saddles; horizontal liquid math | none |
| Shell-and-tube exchanger | Per TEMA letters (§9) | none |
| Kettle reboiler | E/K shell with cone + enlarged cylinder | none |
| Hairpin / double-pipe | Piping list rows + return bends + closures | none |
| Storage sphere | Spherical shell element + column/leg supports from section DB + bracing | spherical shell (already in kernel) |
| Silo / hopper / bin | Cylinder + cone bottom (or flat), skirt or legs, roof | none |
| Jacketed / agitated reactor | Vessel + jacket elements + closure rings; agitator and drive as loose weights; nozzle for agitator mount | none |
| Stack / KO drum / filter housing | Vessel template with relevant defaults | none |
| Custom equipment | No builder: a lump weight per bucket, maturity tag, notes — for air coolers, plate exchangers, packaged items | none |

Users can save any equipment as a template (library scope) and start new equipment from it.

## 12. Custom parts and company standards

A part is a named tree of primitives whose dimensions are numbers or small expressions over declared inputs; one saved part scales to any vessel because its inputs bind to equipment properties.

**12.1 Primitives**

| Primitive | Inputs | Weight |
| --- | --- | --- |
| Plate (rectangle, circle, polygon) | dimensions, thickness | area × t × ρ |
| Annulus / ring | OD, ID, thickness | π/4 (OD² − ID²) × t × ρ |
| Cylinder | diameter (ID or OD), length, thickness | π D_mean L t ρ |
| Cone frustum | D1, D2, height or half-angle, thickness | slant area × t × ρ; developed blank for ordered weight |
| Spherical cap / zone with hole | sphere radius, chord diameters, thickness | zone area × t × ρ |
| Torus / helical coil | mean diameter, pitch, turns or height, pipe or half-pipe | developed length × kg/m |
| Revolve | R–Z profile polyline (table or template: dome with hole, knuckle, cone-to-cylinder), sweep angle, thickness | exact surface of revolution × t × ρ |
| Extrude | closed polyline, length, thickness or solid | area × length × ρ |
| Pipe / tube / section from DB | NPS & schedule, tube OD & gauge, section designation; length | length × kg/m |
| Fixed weight | kg | kg |
| Area-based | area, kg/m² | area × rate |
| Volume-based | volume, kg/m³ | volume × rate |

Qty may be negative to subtract (a hole, a cut-out). Each primitive carries material (default from the part or form-default), category tag and an optional reference note/image (a snip of the licensor drawing) so a checker can review it.

**12.2 Inputs and expressions.** A part declares inputs (name, unit, default, optional binding such as `shell.ID`, `shell.OD`, `nozzle.NPS`, `element.t`). Dimensions accept a value or an expression in a deliberately tiny language: `+ − × ÷ ^`, parentheses, `PI`, `sqrt`, `min`, `max`, `round`, `if(cond, a, b)`, comparisons, input references. No loops, no scripting, no user functions; every evaluated expression is printed in the BOM basis string.

**12.3 Sizes from a table.** The sizes of a part can come from a table, one row per vessel size, as company standards print them ("Shell OD up to 2500: ring width 80, thickness 12"). The table is typed on the part's own sheet or pasted from Excel. A size the table gives is not typed any more; above the last row the last row is used, with a warning.

**12.4 Where a part is kept.** A part belongs to the project it was made in; one button keeps it for all projects of this browser. The data book lists both ("My parts") and is where a part is opened or deleted; a part that is in use cannot be deleted. Built-in parts are read-only. Versions are kept in the background: a package and an issued revision hold the part as it was used, so a later change never moves an issued weight.

**12.5 Company standards.** The app ships general sizes and no company standard. A company standard is one Excel file: the support and attachment tables of the data book, filled once and read in by colleagues (§13, Q33), plus a file with the parts of one's own (Settings, My data). The pack files of v1.0 (`.json`, with or without CSV tables) can still be read there and are ticked per project; projects that use one keep their weights.

**12.6 The custom part sheet.** Pick a shape, type its sizes, see the weight and a scale picture (Q34). Sizes take a number or a spreadsheet-style formula over the vessel's sizes and named sizes; an outline drawn from corners covers any other shape; a finished part can be a piece of a bigger one. Shipped built-in parts are the catalogue of attachments and internals (Q35).

## 13. Datasets

Datasets are the largest quality risk in the tool, so each one is a versioned JSON file with provenance, is computed rather than transcribed wherever possible, and is maintained in a community repo.

| Dataset | Coverage | Basis | Source |
| --- | --- | --- | --- |
| Pipe | NPS ⅛″–60″, all B36.10/B36.19 schedules: OD, wall, ID, kg/m | Computed from OD and wall (0.02466 (OD − t) t for steel; density per material) | ASME B36.10M / B36.19M dimensions |
| Tube | OD 12.7–50.8 mm (½″–2″), BWG/wall series: kg/m | Computed | TEMA / vendor tube tables for dimensions |
| Flanges | ASME B16.5 (½″–24″, Class 150–2500) and B16.47 Series A and B (26″–60″): WN, SO, LWN, lap joint, blind: kg | Transcribed; multiple selectable catalogues (first: Texas Flange public catalogue), typical weight note ±5 % | Catalogue PDFs, automated extraction + manual spot-check |
| Bolting | Stud and nut weights by diameter × length; bolt count and size per flange size/class | Computed from stud/nut dimensions × density; count/size table transcribed | ASME B16.5/B16.47 bolting tables |
| Fittings | ASME B16.9 LR elbows, tees, reducers, caps by NPS × schedule: kg | Transcribed | Vendor catalogue |
| Sections | IS (ISMB/ISMC/ISA), European (IPE/HEA/HEB/UPN), US (W/C/L), flats, pipes as sections: kg/m | Transcribed/computed | Published section tables |
| Presets | Tray kg/m² by type/material; packing kg/m³ by type/size/material; grating/platform kg/m²; handrail, ladder, cage kg/m; demister kg/m²; dimple jacket kg/m²; fireproofing and insulation densities | Editable defaults, clearly marked approximate | Engineering practice; user-overridable |
| Support rules | Generic dimension rules for skirts, saddles, legs, chairs, base rings by OD/weight class | Formula defaults | Neutral rules of thumb; packs replace |
| Head blanks | Blank diameter and thinning allowance by head type and forming method | Formula | Published head-forming practice |
| Allowable stress (small) | Common specs at a few temperatures, for §15 only | Transcribed | ASME Sec II D |
| Materials | §14 | — | ASME Sec II D densities |

Rules:

- Every row carries `source`, `source_revision`, `verified_by`, `date`, `note`; imperial catalogue values are normalised to kg at import with the original kept in `src_value`.
- A test suite spot-checks ≥5 % of transcribed rows against a second source; computed datasets are tested against formula fixtures.
- The UI shows the source note on hover and prints dataset versions in the PDF footer.
- Users override any row (layered, never destructive) and reset per dataset to default; overrides export with packages.
- Datasets live in `oet-datasets` with a contribution guide so corrections and alternative catalogues arrive as pull requests.
- Nothing is transcribed from memory; extraction is from the catalogue document and spot-checked by a person.

## 14. Material library

Materials are organised family → spec, each spec tagged with product form and density, so a column in 316L is set in three clicks and the MTO rolls up by family.

| Family | Example specs (form) | Density kg/m³ (default) |
| --- | --- | --- |
| Carbon steel | SA-516 Gr.70 (plate), SA-105 (forging), SA-106 Gr.B (pipe), SA-179 (tube), SA-193 B7 / SA-194 2H (bolting), SA-234 WPB (fitting), IS 2062 (plate/section) | 7850 |
| LTCS | SA-516 Gr.70N, SA-350 LF2, SA-333 Gr.6, SA-334 Gr.6, SA-320 L7 | 7850 |
| Low-alloy Cr-Mo | SA-387 Gr.11/22 (plate), SA-182 F11/F22, SA-335 P11/P22, SA-213 T11/T22, SA-193 B16 | 7850 |
| Stainless 304 type | SA-240 304/304L, SA-182 F304L, SA-312 TP304L, SA-213 TP304L, SA-193 B8 | 8000 |
| Stainless 316 type | SA-240 316/316L, SA-182 F316L, SA-312 TP316L, SA-213 TP316L, SA-193 B8M | 8000 |
| Stainless 321/347 | SA-240 321/347 and matching forging/pipe/tube | 8000 |
| Duplex / super-duplex | SA-240 S31803/S32205, S32750; SA-182 F51/F53; SA-790 pipe; SA-789 tube | 7800 |
| Nickel alloys | Monel 400, Inconel 600/625, Incoloy 800/825, Hastelloy C-276 (SB specs by form) | 8100–8900 per spec |
| Titanium | SB-265 Gr.2 (plate), SB-338 (tube) | 4510 |
| Copper alloys | Admiralty brass, 90/10 Cu-Ni tubes | 8500–8900 |
| Aluminium | SB-209 5083/6061 | 2700 |
| Cast iron / castings | SA-216 WCB, cast iron | 7850 / 7200 |

Rules:

- Built-ins are read-only with reset; users add their own specs (EN, IS, JIS) and list equivalent/alias names so a datasheet "SS316L" or "CS" resolves to the project's chosen spec.
- Form-defaults: the project sets one default spec per form (plate, forging, pipe, tube, bolting, section, casting); equipment can override those defaults; any line item can override again.
- Density is per family with per-spec override; the BOM basis string prints the density used.
- Material-wise MTO (§19) groups by family × form for managers and by spec × form × thickness/NPS for procurement; the rate card (§16) keys on family × form with spec-level override.
- User-added specs and overrides travel with packages (§18).

## 15. Quick-thickness helper

The helper gives a preliminary ASME VIII-1 thickness for shells, dished heads and cones only, so an item can move from "Datasheet only" to "Preliminary" without leaving the tool; it is loudly labelled preliminary and never replaces design software.

- Inputs: design pressure, design temperature, allowable stress S (from a small built-in Sec II D table for common specs at a few temperatures, user-editable, or typed), joint efficiency E, corrosion allowance, head type.
- Formulas: UG-27 (cylinder, circumferential stress), UG-32 (ellipsoidal, torispherical, hemispherical), Appendix 1-4 for cones; result + CA rounded up to the project plate-thickness series (default 6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32, 36, 40, 45, 50 mm; editable; mill-tolerance option for pipe-made shells).
- Output writes into the element's thickness field with a "from helper" flag and prints the calculation line in the BOM appendix.
- Not provided: nozzle reinforcement, external pressure, flanges, supports, wind/seismic, tank course design, any VIII-2 or EN 13445 method.

## 16. Costing

Costing is a rate card applied to the finished and ordered weights the model already produces; the tool ships with an empty template and no prices.

| Rate-card block | Keyed on | Applied to |
| --- | --- | --- |
| Material rate (currency/kg) | family × form, spec-level override | ordered weight |
| Fabrication rate (currency/kg) | equipment class × family (e.g. CS drum, SS column, exchanger bundle, tank) | fabrication weight |
| Lump sums and percentages | NDT, PWHT, painting, insulation, testing, documentation, transport, overhead & profit % | per equipment or project |

Rules:

- Currency is a free label; no exchange rates.
- Output: per-equipment cost breakdown and project roll-up, every page marked "estimate"; cost uncertainty derived from the allowance matrix (§7).
- Rate cards are project data; the package exporter has a "strip cost data" checkbox so an EPC can send weights without rates.
- Vendor-grade man-hour build-ups are out of scope.

## 17. Revisions, audit, numbering, profile

"Issue revision" freezes an immutable snapshot of the equipment — inputs, resolved dataset values, library part versions, outputs — stamped with the local engineer profile, timestamp, rev label and reason.

- Working state continues as the next working rev; snapshots are listed per equipment and can be viewed, exported and diffed (§18).
- PDFs and XLSX print the rev they were generated from, the dataset versions and a content hash so a vendor can confirm a PDF matches the package received.
- Engineer profile: name, initials, company, role, contact — local, editable, used only to stamp "prepared by"; the tool never asserts "checked/approved by".
- Document numbering: a project-level pattern with placeholders (`{PROJ}-{AREA}-{TAG}-WT-{REV}`), auto-filled per equipment, editable.
- No field-level keystroke log; revision snapshots are the audit unit.

## 18. Packages and the EPC ↔ vendor exchange

The package is the unit of exchange: a self-contained zip that opens correctly on any machine because it snapshots every custom dataset, part and override it references.

**Export.** At project or equipment level. Contents: manifest (schema version, app version, dataset versions, sender profile, revision stamps, content hash), equipment data, referenced project-scoped datasets, library parts (pinned versions), overrides, rate card unless "strip cost data" is ticked, embedded reference images, optionally the generated PDFs.

**Import.** Referenced custom data lands as project-scoped copies; nothing enters the recipient's global library unless they explicitly promote it. Stable equipment and line-item IDs are preserved. Importing an equipment package into an existing project offers merge (same ID → new revision) or add-as-copy.

**Diff view.** Compare two snapshots or packages of the same equipment (EPC rev 0 vs vendor return): per-bucket weight delta, per-line additions/removals/changes highlighted, cost delta when both carry rate cards. The project view can compare a project package against a returned package equipment by equipment.

**Scenario.** EPC estimator models 40 items with a company support pack and projection table → exports project package without rates → three vendors import, each adds missed items, corrects thicknesses, issues a revision, returns an equipment or project package → EPC diffs each return against rev 0 and sees "vendor B added 2.3 t of internals".

**Forward compatibility.** Schema is versioned; every later version carries forward migrations so a v1 package always opens. Package files use a stable extension (`.tonnage.zip`) and plain JSON inside for inspectability.

## 19. Outputs

Every equipment produces one sectioned A4 report plus data files; the project produces a summary and an MTO roll-up.

**Per-equipment PDF (A4 portrait)**

1. Header: tag, service, qty, client/enquiry, doc no., rev, maturity, prepared by, date, dataset versions, content hash.
2. Auto-generated elevation sketch with nozzle marks, supports, platforms and insulation extent.
3. Weight summary: fabrication / empty / operating / shop hydrotest / site hydrotest, each as modelled + allowance + total; bundle weight (exchangers); CG height; liquid volumes; shell-side vs tube-side where relevant.
4. BOM by section with subtotals: pressure parts; nozzle schedule (mark, qty, NPS, rating, type, projection, pad, blind, bolting, weight); supports; welded internals; welded externals/attachments; coils and piping; platforms and ladders; insulation (type, area m², thickness, density, cladding, kg); lining; loose/operating items; liquids. Every line carries a basis string (e.g. "Ø3000 ID × 12 × 4500 L, SA-516-70, 7850") and the buckets it lands in.
5. MTO page: material × form → finished and ordered weight; plate list by spec and thickness; pipe list by spec, NPS and schedule; tube and section lists.
6. Optional cost page from the rate card, marked estimate.
7. Appendix: custom parts expanded to primitives with evaluated expressions; quick-thickness calculation lines; rule-matrix and allowance cells in force.

**Other formats**

| Output | Format |
| --- | --- |
| Per-equipment workbook | XLSX: summary, BOM, nozzle schedule, MTO, cost sheets |
| Project roll-up workbook | XLSX: summary sheet (five weights, maturity, totals by sub-category) + one sheet per equipment + project MTO |
| Flat BOM | CSV |
| Project summary | PDF: equipment list with five weights, maturity, totals by sub-category, soft-items list |
| Project MTO | PDF/XLSX: by family × form (manager view) and by spec × form × thickness/NPS (procurement view) |
| Package | `.tonnage.zip` (§18) |

Weights print in kg in BOMs and in tonnes (2 decimals) on summaries; imperial projects print lb and short tons.

## 20. Units and rounding

Everything is stored and computed in SI (mm, m², m³, kg, kg/m³); imperial is a display layer chosen per project, with the global default setting the initial value.

- Imperial display: in, ft, lb, lb/ft³; weights in lb and short tons; conversion on every input field and output column with the unit in each header; NPS and class never convert.
- Datasets stay metric with converted display; `src_value` preserves catalogue originals.
- Rounding rules are a settings table: thickness 0.1 mm / 1⁄16 in, lengths 1 mm / ⅛ in, item weights 1 kg / 1 lb, totals 10 kg, summaries in t to 2 decimals.
- Density presets convert with the unit system; user-typed densities are stored in SI.

## 21. Persistence, data safety, offline, updates

IndexedDB is the working copy; a package file in the user's own (often OneDrive/SharePoint-synced) folder is the system of record.

- Autosave to IndexedDB on every change; rolling backups of the last N saves per project; `navigator.storage.persist()` requested when the first project is created.
- Optional "link project to a local file/folder" via the File System Access API (Chrome/Edge): every save also writes the `.tonnage.zip` package there, giving teams de-facto sharing through their synced folders. Firefox/Safari fall back to download-on-demand.
- Non-nagging banner when a project has not been exported for X days (default 7).
- Multi-tab: last-writer-wins with a visible lock warning when the same project is open twice.
- Fully offline-installable PWA: all assets precached; no runtime CDN, font or analytics requests; Home and Report-issue are plain links to openengtools.com and the GitHub repo.
- Updates: the service worker checks on load and shows "new version available — reload"; it never forces a reload mid-edit.
- Schema carries a version; forward migrations run on open so any older project or package loads; migrations are tested against archived fixtures from every released version.
- Danger zone in settings: wipe all data, delete my data (what the user keeps for all projects), each with typed confirmation and a forced export prompt first.
- Universal settings: light (default)/dark theme, default unit system, profile, and "My data": how much the user keeps for all projects, saving it to a file and reading one. Values themselves are changed in the data book.

## 22. UI and UX

The UI is a three-pane workbench whose live panel never leaves the screen: an engineer watches 2.3 t appear as they add the internals they used to ignore.

**Layout**

| Pane | Content |
| --- | --- |
| Left: project tree | Project → sub-category → equipment; each node shows total weight and a maturity badge; drag to reorder, duplicate, move between sub-categories; search |
| Centre: equipment editor | Tabs — Elements · Nozzles · Supports · Internals · Piping/coils · Platforms · Insulation/lining · Attachments/custom · Settings; each a dense editable table with keyboard navigation (Tab/Enter/arrows), Excel paste, row duplicate, column defaults, inline validation |
| Right: live panel | Auto sketch (elevation, nozzles marked, supports, platforms, insulation), five weights as modelled / allowance / total, bundle weight, CG, liquid volumes, soft-items list, rev label; updates on every keystroke |

**Responsive.** ≤1366 px laptops: right panel becomes a collapsible drawer or bottom strip, tree collapses to icons; large monitors: panels widen, tables show more columns; no horizontal page scroll; touch-usable but keyboard-first.

**Home.** Project list with search and recents, import package, new project (template picker: blank, from sample, from package), link to openengtools.com, report issue on GitHub. Universal settings and datasets live behind a gear icon, not in the tree.

**First run.** A read-only sample project with one of each equipment type, fully modelled and annotated per tab; a 60-second dismissible tour; the sample can be duplicated as a template. No empty-screen start.

**Quick-start.** "New equipment" opens one compact datasheet form that generates the stack and defaults; details follow in tabs.

**Visual language.** Technical, modern, calm: a restrained palette with one accent, consistent iconography (line icons, one weight), monospace-tabular numerals in tables, subtle hover/focus/row-highlight transitions (120–180 ms), no decorative animation. Light theme default, dark theme first-class. Every control has a tooltip in plain engineering language; every computed value shows its basis on hover. Error states are inline and specific ("projection must exceed flange thickness + pad thickness").

**Accessibility and i18n.** Keyboard-complete, WCAG AA contrast, focus rings; English only in v1 with strings externalised for later languages.

## 23. Technical constraints

The calculation kernel is a dependency-free TypeScript package with its own tests; the UI is a thin shell over it, and nothing runs outside the browser.

- **Kernel package** (`@oet/tonnage-core`): primitives, expression evaluator, dataset access with override layers, material resolution, weight buckets and rule matrix, allowance, snapshots, package serialisation and migrations, diff. Pure functions, deterministic, runnable headless in Node for CLI regression over `reference-cases/`.
- **UI**: a single-page PWA (framework at the implementer's discretion — React, Svelte or Vue; it does not change the product); computes on every edit, so kernel evaluation of a 300-line equipment must stay well under 50 ms.
- **No Pyodide / no Python in the browser**: startup size and worker round-trips conflict with the live panel and the offline footprint.
- **Testing**: TDD on the kernel; every primitive formula and every dataset has fixtures; `reference-cases/` holds hand-checked worked examples (drum, column with trays, BEU/AES exchanger, API 650 tank, licensor reactor with internals) run in CI; package round-trip and migration tests against archived fixtures from every release; dataset provenance and spot-check tests.
- **Rendering**: sketches as SVG from the kernel's geometry; PDF generated client-side; XLSX generated client-side.
- **Browser support**: Chrome and Edge (current and previous) as primary; Firefox and Safari supported with download fallbacks where the File System Access API is absent.
- **Performance budget**: initial load under 2 MB gzipped including datasets (datasets lazy-loaded per family where large); interaction to live-panel update under 100 ms.
- **Security/privacy**: no network calls after install except update checks; no third-party scripts; CSP locked down; all data in the user's browser or their chosen folder.
- **Repos**: `oet-tonnage` (app + kernel, MIT), `oet-datasets` (datasets, packs, contribution guide, MIT with catalogue attributions); CI on GitHub Actions.

## 24. Release plan

v1 ships every module in this PRD (per the owner's decision; no hard date); validation comes from the community rather than from the maintainer's employer data.

**Build order inside v1** (so that something usable exists early and the data model never migrates):

1. Kernel: primitives, expressions, materials, buckets, allowance, snapshots, package format, migrations, reference-case harness.
2. Datasets: computed sets first (pipe, tube, bolting, sections, head blanks), then transcribed (flanges, fittings), presets, materials — all with provenance and tests.
3. Vessel builder end-to-end with live panel, nozzles, supports, internals, piping, platforms, insulation, PDF/XLSX.
4. Custom parts authoring, library, lookup tables, standard-pack import.
5. Exchanger builder (tube count, layout preview, tubesheets, baffles, bundle).
6. Tank builder.
7. Templates (spheres, silos, reactors, hairpins, custom equipment), quick-thickness helper, costing, diff view.
8. Sample project, tour, polish, accessibility pass, performance budget check.

**Validation.** Public beta on tonnage.openengtools.com with a feedback template in GitHub issues asking for (anonymised) datasheet + as-built weight pairs; accuracy targets in §3 are evaluated on what the community contributes.

**Later versions.** Floating roofs; additional catalogues and packs; more languages; a "compare three vendor returns" project view; optional export to Triya CAD 2D for drawing starts.

## 25. Open questions and risks

The two largest risks are dataset accuracy and the absence of a maintainer-owned validation set; both are mitigated by community process rather than by the app.

| Risk / question | Impact | Mitigation |
| --- | --- | --- |
| Dataset transcription errors (flanges, fittings) propagate silently | High | Provenance per row, 5 % spot-check tests, multi-catalogue selection, community PRs, source shown on hover |
| No in-house validation set (professional confidentiality) | High | Community-contributed anonymised pairs via an issue template; textbook/vendor-published examples as `reference-cases/` baseline |
| Full scope in v1 with no date delays first feedback | Medium | Build order in §24 makes the vessel path usable early; public beta before all modules are complete |
| Tube-count estimate disagreements with thermal design | Medium | Datasheet count always wins; estimate flagged; layout preview makes the basis visible |
| Head blank / thinning formulas vary by former | Medium | Project-editable factors; reported as ordered weight only, never in civil weights |
| Expression language creeping toward scripting | Medium | Fixed grammar; features added only with a BOM-printable basis |
| Company standards (EIL etc.) requested in-app | Low | Pack format; packs maintained outside the app |
| IndexedDB eviction / IT policies wipe browser data | High | Linked local file, backups, persist request, export reminder |
| Which UI framework | Low | Implementer's choice; product unaffected |
| Second catalogue for flange cross-check | Open | Identify a second public forging catalogue before transcription starts |

## Appendix: decision log (interview of 2026-11-01)

| # | Decision | Choice |
| --- | --- | --- |
| Q1 | Calculation paradigm | One unified primitive kernel; builders are templates over it |
| Q2 | Weight-bucket assignment | Category tag × editable rule matrix, per-item override; test water auto-computed |
| Q3 | Library parts | Parametric inputs + tiny expression language + lookup tables |
| Q4 | Material basis | Finished weight everywhere + ordered weight where deterministic + scrap %; nominal thickness incl. CA; weld metal optional % |
| Q5 | EPC ↔ vendor exchange | Self-contained project and equipment packages, project-scoped imports, diff view |
| Q6 | Margins | Maturity tag (manual, with warnings) × category allowance matrix; modelled/allowance/total always separate |
| Q7 | Nozzles | Composed from datasets with project projection table, pad rule, blind/bolting/davit, shell cut-out deduction (toggle, default on) |
| Q8 | Exchangers | Tube count estimated with override + layout preview; bundle weight; side-wise liquids and hydro; helical/rod baffles as library parts |
| Q9 | Tanks | Shop-built + API 650 basics (courses, lap allowance, rafters, girders, stairs); plate count; floating roofs later |
| Q10 | Costing | Rate-card costing, empty template, no default rates, strip-cost-data on export |
| Q11 | Revisions/audit | Frozen snapshots with resolved dataset values, PDF hash, local profile, pattern-based doc numbers |
| Q12 | Custom parts UX | Primitive list + live 2D preview + revolve/extrude profile primitives; built-in / library / project scopes |
| Q13 | Supports | Generic parametric defaults + standard-pack format; EIL as first community pack; anchor bolts excluded; fireproofing area-based, operating only |
| Q14 | Vessel body/liquid | Ordered element stack with computed geometry, level-based liquid, per-element override; insulation and lining as layers; horizontal = same stack |
| Q15 | Outputs | Sectioned PDF + MTO + cost page; XLSX, CSV, package; project summary; insulation as its own BOM section |
| Q16 | Materials | Family → spec × form with form-defaults, user specs and equivalents; MTO by family×form and spec×form×thickness |
| Q17 | Design calcs | Quick-thickness helper only (shell/heads/cones), small S table |
| Q18 | Internals/platforms | Rate-based with auto-count and auto support rings; displacement toggle: packing off, shop trays on |
| Q19 | Coils/piping | Helical and limpet coils, piping list with B16.9 fittings, jackets; limpet pitch default OD + 50 mm |
| Q20 | Units | SI internal, imperial display per project, rounding table, tonnes on summaries |
| Q21 | Persistence | IndexedDB + backups + linked local file + persist + export reminder; non-forcing updates; versioned schema with migrations |
| Q22 | UI | Three-pane workbench, tabbed tables with Excel paste, live panel, responsive; home with settings behind a gear; datasheet quick-start |
| Q23 | Name | Tonnage — tonnage.openengtools.com |
| Q24 | Release line | All three equipment types in v1; no hard date |
| Q25 | Depth bar | Everything in this PRD in v1 |
| Q26 | Datasets | Compute where possible, transcribe with provenance and tests, community `oet-datasets` repo, multi-catalogue; normalise to kg with `src_value` |
| Q27 | Equipment coverage | Vessels, exchangers, tanks + sphere/silo/reactor/hairpin templates; air coolers and plate exchangers as custom lump items; qty field per equipment |
| Q28 | Engine/license | Pure TypeScript kernel + SPA, no Pyodide; MIT |
| Q29 | Success criteria | Accuracy ±3 % at Detailed, <10 min drum, package integrity, dataset provenance; adoption a hope not a criterion; validation set from community |
| Q30 | Structure/onboarding | Free taxonomy with seed, rich equipment header, sample project + tour, user templates |

Added 2026-12-28 after the first colleague trial, approved by the maintainer (ADR-0115). Where an earlier row or section differs, these rows win; each section above is rewritten by the M9 step that changes it.

| # | Topic | Decision |
| --- | --- | --- |
| Q31 | Words and concepts | The user meets three things only: a drawing with a size table (supports), a weight sheet (custom parts) and one data book (all tables). Ids, versions, bindings, scopes and packs stay internal. Amends Q3, Q12 |
| Q32 | Automatic and typed values | An automatic size is black, a typed one is blue and stays when the vessel changes; one click puts the automatic size back; the source of a size is stated in one line; a change of diameter lists what moved and what did not |
| Q33 | Supports | Skirt base, bracket, leg and saddle arrangements as offered by PV Elite; every size follows the vessel. Named standards still do not ship: the app offers an empty table laid out like the EIL standard, filled once by an engineer who holds it and shared as Excel. Anchor bolts are shown for reference, not weighed. Replaces the pack format of Q13 for users |
| Q34 | Custom parts | Shape list, sizes, spreadsheet-style formulas, steel sections, parts inside parts. Replaces the part editor of Q12; stored parts keep working |
| Q35 | Attachments and internals | A catalogue per equipment type with a missed-item check: each usual item is included, not needed or open |
| Q36 | Bid-stage work | Equipment list with paste, copy and totals; preliminary thickness from design pressure and temperature, marked preliminary; datasheet or bid weight beside ours with the difference in percent |
