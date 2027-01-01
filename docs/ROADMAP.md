# Tonnage — Roadmap and milestone acceptance

Status: v0.1. No hard dates. Milestones are sized so that one Claude Code thread can complete one line item in a session and open one PR. A milestone is done when every acceptance check passes in CI and the Overview shows no open thread for it.

Order is deliberate: the kernel and datasets first so that the data model never migrates under the UI; the vessel path end-to-end early so a public beta exists before exchangers and tanks are deep.

## Status

| Milestone | Status | Notes |
| --- | --- | --- |
| M0 Repository bootstrap | Complete | |
| M1 Kernel core | Complete | Includes the body, nozzle and insulation builders (ADR-0022). |
| M2 Datasets | Complete | Maintainer spot-check ticks are deferred to the later verification pass; rows carry honest `verifiedBy` values. |
| M3 Vessel builder end-to-end | Complete | Cloudflare Pages setup (project, secrets, DNS) is deferred to the end of the roadmap; deploy code is merged (ADR-0044). |
| M4 Custom parts and packs | Complete | Acceptance: `reactor-internals` passes from a package authored in the UI (`apps/web/e2e/reactor-internals.spec.ts`, ADR-0054); an installed pack overrides support defaults (`apps/web/e2e/packs.spec.ts`, ADR-0053). `pnpm check` green on `main`. |
| M5 Exchanger builder | Complete | Both reference cases (`exchanger-beu`, `exchanger-aes`) pass and `pnpm check` is green on `main`. Tube-count acceptance restated to the accuracy measured in ADR-0065, accepted by the maintainer 2026-12-02 (#102). |
| M6 Tank builder | Complete | Acceptance: `tank-api650-cone` passes (`pnpm test:ref`, ADR-0075 liquids, hand calculation in `reference-cases/tank-api650-cone/hand_calc.py`); the tank PDF renders the roof, structure and access sections (`TankReport`, ADR-0079; `apps/web/e2e/tank-report.spec.ts`, `reports/tank-tables.test.ts`). `pnpm check` green on `main`. |
| M7 Templates, helper, costing, diff | Complete | Acceptance: all 13 reference cases pass (`pnpm test:ref`, every `hand_calc.py` agrees with its `expected.json`), including the new `sphere-storage`, `silo-hopper`, `jacketed-reactor`, `hairpin-double-pipe`, `custom-lump`, `drum-horizontal-reducer` and `column-two-compartment`; the cost page appears only with a rate card (`apps/web/e2e/cost-pages.spec.ts`, ADR-0092); the diff view shows the seeded +2.30 t vendor delta (`apps/web/e2e/diff-acceptance.spec.ts`, PRD §18). `pnpm check` green on `main` (b974687). Open `needs-human` reviews of M7 defaults (#139, #141, #142, #144, #145, #153, #156, #161, #163) and the ring girder support part (#169) do not block. |
| M8 Polish and release 1.0 | Complete | Acceptance on `main` (118c4fc), `pnpm check` green (3294 unit, 15/15 reference cases, 177 e2e, first visit 1195 kB gz of 2048): the Drafting sheet gallery was checked against UI-DESIGN §3 in light and dark (PR #199, `e2e/m8-q-layout.spec.ts`); switching to Instrument panel or Workshop ticket moves no pane, strip or tab (`e2e/style-instrument.spec.ts`, `e2e/m8-10-workshop.spec.ts`, ADR-0100); all six token sets pass WCAG AA (`apps/web/src/styles/tokens.test.ts`) and axe finds no violation on any route in any style and theme (`e2e/a11y.spec.ts`, ADR-0108); motion stops under `prefers-reduced-motion` (`e2e/motion.spec.ts`, ADR-0103). Also landed: sample project with one equipment of each type (ADR-0105), performance budget (ADR-0109), in-app help and README, validation-case issue form, 1.0.0 changelog via changesets (ADR-0110). Released: the maintainer published `v1.0.0` (52b3def) on 2026-12-26, and the production deploy serves it at `tonnage.openengtools.com` since 2026-12-27. CG in the PDF and workbook (#198) and the open `needs-human` reviews do not block. |
| M9 Simpler for engineers | In progress | Approved by the maintainer 2026-12-28 (ADR-0115). Steps 1 to 8 in order; nothing is released to production without asking him first. Steps 1 to 7 are on `main` and make up version 1.1.0, which the maintainer chose on 2027-01-01 to release ahead of step 8 (the colleague trial). |

Weekly integrator, 2026-12-27 (`main` c00bb34): `pnpm check` green (3471 unit, 187 e2e, first visit 1230 kB gz of 2048) and `pnpm test:ref` 15 of 15. Items done: M0–M8 all line items, including the release: `v1.0.0` was published on 2026-12-26 and `tonnage.openengtools.com` serves it. Staging serves at `tonnage-staging.pages.dev`; its custom domain `tonnage-staging.openengtools.com` does not resolve yet (optional). PRs merged since the previous run: 3 (#212, #218, #219, all docs). Open PRs: 5 from Dependabot (#214–#217 green; #213 fails lint because it includes TypeScript 7, which typescript-eslint does not support yet). Open issues: 43 (41 `needs-human`, almost all "Review: …" default checks; 2 others: #15, #201). No `oet-datasets` tag; `datasets/VERSION` matches its `main` (f91cb56).

## M0 — Repository bootstrap

Items:
1. pnpm workspace, TypeScript strict, eslint/prettier, vitest, Playwright, changesets; `pnpm check` runs green on an empty kernel and a "hello" web shell.
2. UI framework decision recorded in `docs/DECISIONS.md` (ADR-0003) and scaffolded (Vite + PWA plugin, theme tokens, light/dark).
3. CI workflow runs on PRs; branch protection requires it; auto-merge enabled.
4. `scripts/sync-datasets.mjs` pulling `oet-datasets` main into `datasets/` with `VERSION`.

Acceptance: CI green on a trivial PR; `pnpm dev` shows the empty workbench shell with theme toggle; size budget script present.

## M1 — Kernel core

Items (each a thread):
1. `model/`: zod schemas for DATA-MODEL §1–7, UUID v7 ids, `migrate()` scaffold with v1.
2. `geometry/`: all primitive formulas (KERNEL §1) with per-kind fixtures.
3. `geometry/heads`: head geometry, volumes, blank sizes (KERNEL §2) + partial volumes vertical/horizontal.
4. `expr/`: tokenizer, parser, evaluator, printer (KERNEL §10) with 100+ cases incl. errors.
5. `units/`: SI storage, display conversion, rounding table.
6. `materials/`: family/spec/form, form-defaults, equivalents, resolution order.
7. `datasets/`: registry, typed accessors, override layering with provenance (datasets may be stubs until M2).
8. `buckets/` + `allowance/`: rule matrix, flags, liquids, test water, displacement, allowance matrix.
9. `parts/`: Part schema, input binding, lookup tables, expansion to primitives, scopes, pack loader.
10. `evaluate/`: `evaluateEquipment`/`evaluateProject` pipeline, diagnostics, basis strings, EvaluatedLine.
11. `snapshots/` + `package/`: issue revision, content hash, zip read/write, self-containment, project-scoped import, diff.
12. `bin/tonnage-cli`: evaluate a package/case.json and print JSON; `reference-cases/` harness and first two cases (drum, column) with hand calcs.
13. Benchmark: 300-line fixture < 50 ms.

Acceptance: all KERNEL §1–§12 items unit-tested; CLI evaluates `drum-horizontal-cs` within tolerance; determinism and round-trip tests pass.

## M2 — Datasets

Items (threads in `oet-datasets`, then sync):
1. `pipe.b36` generator + input table with provenance; `tube.tema`.
2. `flange.texasflange` extraction pipeline + spot-check sample file; maintainer verifies sample (human step — thread opens a PR with the sample listed).
3. `bolting.b165`, `fitting.b169`.
4. `section.is/eu/us`.
5. `materials`, `stress.sec2d-small`, `heads.blank`.
6. All presets and `rules.supports`.
7. Built-in parametric parts (DATA-MODEL §6 list) authored as Part JSON with tests.
8. Second flange catalogue identified and extracted.

Acceptance: dataset tests green; every transcribed row has `verifiedBy` (sample rows verified by maintainer; the rest by the extraction script cross-check against the second catalogue within tolerance, flagged otherwise); kernel resolves every accessor against real data.

## M3 — Vessel builder end-to-end (public beta candidate)

Items:
1. EditableTable component (UI-DESIGN §4) with keyboard, paste, validation — built once, tested in isolation.
2. Workbench shell: tree, tabs, live panel, responsive rules, store with undo/redo, IndexedDB autosave + backups + persist request.
3. Quick-start dialog + Elements tab + sketch (SVG) + live weights.
4. Nozzles tab (projection table, pad, blind, bolting, davit, cut-out), Supports tab (built-in parametric), Settings tab.
5. Internals tab (trays/packing/demister), Piping/coils tab, Platforms tab, Insulation/lining tab, Attachments tab (library instances, loose weights).
6. Liquid levels, hydrotest, displacement UI.
7. Reports: per-equipment PDF (sections per PRD §19), XLSX, CSV; project summary PDF and roll-up XLSX; project MTO.
8. Package export/import UI; linked local file (FS Access API) with fallback; export reminder; multi-tab lock warning.
9. Revisions: issue revision, snapshot list, PDF hash.
10. Sample project (drum + column) and dismissible tour; Home screen; Settings/datasets/danger zone.
11. PWA: offline precache, update banner, CSP, no external requests; deploy workflow.

Acceptance: e2e "datasheet → five weights < 10 min" scripted; 300-row paste test; round-trip hash test; visual snapshots in both themes; `column-trays-ss` reference case passes via UI-exported package.

## M4 — Custom parts and packs

Items: part authoring UI (primitive list, live preview, profile editor for revolve/extrude, inputs with bindings, test harness); library management (built-in/library/project scopes, promote); lookup table editor + CSV import; pack import; `reactor-internals` reference case.

Acceptance: reference case passes from a package authored in the UI; a pack installs and overrides support defaults.

## M5 — Exchanger builder

Items: TEMA selector and default stack; tube count estimator + layout generator + preview; tubesheets with hole deduction; baffles (4 types); tie rods, partitions, impingement, longitudinal baffle; floating head/backing ring/expansion joint parts; bundle weight; side-wise liquids and hydrotest; `exchanger-beu`, `exchanger-aes` cases; kettle template.

Acceptance: both reference cases pass; tube count against the published table rows with a printed OTL (`tubecount.ch330`) at least as close as measured in ADR-0065 (rows within ±2 % and mean error per pass count: 1 pass 19/42, −0.1 %; 2: 22/41, +0.7 %; 4: 11/41, +2.2 %; 6: 8/40, −5.9 %; 8: 6/33, −6.1 %), checked by `packages/core/test/exchanger/tubecount-table.test.ts`. Accepted by the maintainer on 2026-12-02 (#102) in place of the original "within ±2 % of published table rows", which the table's own scatter makes unreachable.

## M6 — Tank builder

Items: course table with plate count; bottom (annular/sketch/lap/stiffeners/double); roofs (cone self/supported with rafters-girders-columns, dome, flat with stiffeners); curb and wind girders; stairs/ladders/platforms; dip pipes and coils via piping list; `tank-api650-cone` case.

Acceptance: reference case passes; tank PDF renders roof/structure sections.

## M7 — Templates, helper, costing, diff

Items: sphere, silo/hopper, jacketed reactor, hairpin, custom-equipment templates with cases; quick-thickness helper with S table; rate card + cost pages + strip-cost on export; diff view (snapshot vs snapshot, package vs package, project compare); user equipment templates; imperial display pass across all screens and reports.

Acceptance: all remaining reference cases pass; cost page appears only with a rate card; diff shows a seeded 2.3 t delta in e2e.

## M8 — Polish and release 1.0

Items: full sample project (one of each type, ADR-0105); accessibility audit fixes; performance budget check; visual restyle per ADR-0100, one PR each: (1) Drafting sheet tokens and fonts (Plex replaces Inter, six-set token file ready for the other styles, size budget), (2) shell: top bar, project tree, title-block equipment header, numbered tabs, status strip, (3) EditableTable and every tab table as ruled schedules, (4) live panel weight schedule (shared scale, delta after an edit, BOM subtotals at 1920), (5) sketch drafting layer for vessel, exchanger and tank sketches (frame, dimensions, balloons, CG, label collisions), (6) motion layer with reduced-motion e2e, (7) dialogs, Home and Library, (8) reports (PDF and workbook) in Drafting sheet, (9) style setting and the Instrument panel skin, (10) Workshop ticket skin; visual QA pass against UI-DESIGN with refreshed screenshots; docs for users (in-app help + README); community validation issue template live; `CHANGELOG` via changesets; tag v1.0.0 and deploy.

Acceptance (restyle, ADR-0100): every screen in the screenshot gallery matches UI-DESIGN §3 in Drafting sheet, light and dark; the style setting switches all screens to Instrument panel and Workshop ticket without layout change; automated contrast checks find no WCAG AA failures in any of the six token sets; motion stops under `prefers-reduced-motion` in e2e.

## M9 — Simpler for engineers

Colleagues who tried v1.0 praised the app but could not follow datasets, packs, the part editor or supports (ADR-0115, PRD Q31–Q36). The kernel, its formulas and the reference cases stay; the screens around data, supports and custom parts are rebuilt. Steps run in order, one thread per step, and a step may take several PRs. Each step leaves `main` releasable.

1. **Correct the weights.** (a) Shell, heads, cone ends and skirt follow one diameter, and a mismatch between neighbours is a warning. (b) One material choice sets plate, flange, pipe and bolting defaults, and a new skirt is carbon steel. (c) Nozzle sizes read `150 NB`, `DN 50`, `6"`; a size that cannot be read is an error, never a silent default. (d) Leg and lug sizes follow the vessel. (e) Saddle proportions are corrected. (f) One list of checks: table errors and unfinished items count in the status strip.
2. **Supports.** Scale drawing with letters beside a size table; four skirt bases (ring, gussets, anchor chairs, continuous top ring), three bracket types (gussets, top plate, continuous top and bottom rings), ring girder, legs from angle, channel, I-beam or pipe with or without bracing, saddles with ribs and wear plate; a pick list of steel sections; sizes from Tonnage's general table or a company table. (Done: sizes from the load, skirt bases, brackets and leg sections, ADR-0121; support screen, ADR-0122. Laying out and editing the company table is in item 3; until then a pack supplies it.)
3. **Data book.** Every table (flanges, pipes, tubes, bolting, sections, materials, rates, supports) opens in one place, is edited by typing in a cell, and goes out to and comes in from Excel; each changed value shows the built-in one and can be put back; a change applies to this project or to all projects. Adds NPS 60 pipe, bolting above NPS 24 and the missing Indian sections, extracted by script from cited sources. (Done: own support sizes and densities, ADR-0123; the data book page, ADR-0124; Excel out and in, ADR-0125; bolting for large flanges and the missing sizes, ADR-0126; nozzle projection, allowances and cost rates, ADR-0127; one pick list of steel sections, ADR-0128.)
4. **Custom parts.** The weight sheet: pick a shape, type sizes, see kg. 29 shapes plus an own outline, steel sections, spreadsheet-style formulas, parts inside parts. (Done: formulas, shapes and nested parts in the kernel, ADR-0129 to ADR-0131; the sheet, 31 shapes and the outline, ADR-0132.)
5. **Attachments and internals.** The 81-item catalogue, one group per PR (outside, inside, columns, reactors, exchangers with helical and rod baffles, tanks), and the missed-item check (included, not needed, open). (Done: items sized from tables, tied to a nozzle and repeated, ADR-0133; helical and rod baffles, ADR-0134; the item sheet, ADR-0135; attachment sizes in the data book, ADR-0136; the list to add from and the missed-item check, ADR-0137.)
6. **Equipment list.** Project page with weights and totals by sub-category; copy an equipment; paste a list; preliminary thickness from design pressure and temperature; datasheet or bid weight beside ours; wider nozzle paste (service, facing, nozzle number, projection from centreline). (Done: ADR-0138 to 0143.)
7. **Clean up.** Old Library, packs and part editor screens removed; plain words; fewer columns, so Weight and Material stay on a 1366 px screen. (Done: old screens removed, ADR-0144; sizes of an own part from a table, ADR-0145; an engineer's words on every screen, ADR-0146; empty columns left out, Weight and Material pinned, row counts on the tabs, ADR-0147.)
8. **Colleague trial.** The maintainer runs the five-task test in ADR-0115; fixes; release on his word.

Acceptance: (1) each of the five wrong-weight cases gives a right weight or a visible warning, in e2e; (2) every support weight changes between a 600 mm and a 3500 mm vessel, and the published saddle example (1576 mm OD, 346 kg a pair) is matched within 10 %; (3) one flange weight and a whole saddle table can be changed in e2e without leaving the data book; (4) a chimney tray with beams built from nothing matches its hand calculation; (5) every catalogue item has a drawing or a rate, a hand-checked weight, and follows the vessel; (6) 20 equipment and 30 nozzles go in by paste with every size right; (7) no screen shows an id, a version or a code; (8) the maintainer reports the trial passed. Packages from v1.0 still open, and issued revisions keep their weights.

## Issue labels

`milestone:M0..M9`, `area:kernel|datasets|ui|reports|packages|docs`, `type:feature|bug|dataset|validation-case`, `autodrive:ready` (a thread may pick it up), `needs-human` (maintainer decision or verification required).
