# Tonnage — Architecture decision records

Append-only. One entry per decision that changes shapes, formulas, dependencies or process. Threads add an ADR in the same PR as the change. Format: context → decision → consequences.

## ADR-0001 — Pure TypeScript kernel, no Python in the browser (2026-11-01, accepted)

Context: the owner's habit is Python; Pyodide would allow Pint/handcalcs. Decision: `@oet/tonnage-core` is dependency-free TypeScript; no Pyodide. Consequences: instant startup, live panel on every keystroke, small offline cache; verification discipline carried over via `reference-cases/` and TDD.

## ADR-0002 — pnpm workspace: `packages/core` + `apps/web` (2026-11-01, accepted)

Context: the kernel must run headless (CLI, CI) and in the browser. Decision: two packages in one repo; core publishes nothing externally for now but is importable by path. Consequences: strict import direction (web → core); CLI in core.

## ADR-0003 — UI framework: React 19 + TypeScript + Vite + TanStack Table + Zustand (2026-12-01, accepted)

Context: the PRD leaves the framework to the implementer (PRD §23, risk "Which UI framework": low). Default proposal was React + TypeScript + Vite + TanStack Table + Zustand; the alternative was Svelte. Decision rule: the strongest editable-grid story, with a 300-row grid benchmark recorded.

Benchmark (`docs/adr/0003-grid-bench/`, 300 rows × 12 controlled inputs, headless Chromium, median ms): mount React+TanStack 129, React plain 134, Svelte 136; single-cell edit 8.8 / 6.2 / 1.7; paste of all 300 rows 73 / 76 / 65. Mount and paste are dominated by browser layout, so the frameworks tie. Svelte is faster on a single-cell edit, but every variant is more than ten times inside the 100 ms interaction budget, most of which belongs to the kernel's 50 ms `evaluateEquipment`. Svelte's runtime is about 50 kB gzip smaller, against a 2 MB budget of which the shell uses 151 kB. Neither difference is a stronger reason.

Decision: **React 19 + TypeScript + Vite 8**, with:

- **TanStack Table 9** (`@tanstack/react-table`) as the headless model under the one `EditableTable` (added with M3.1, not before). React is TanStack Table's primary adapter, and TanStack Virtual is available if a table outgrows plain rendering.
- **Zustand 5** for stores: UI preferences now (`src/store/ui.ts`), the open `ProjectDoc` with undo/redo in M3.2. Small, framework-agnostic `getState()` for tests, no provider tree.
- **CSS custom properties** for design tokens (`src/styles/tokens.css`, light default, designed dark under `[data-theme='dark']`) and **CSS Modules** per component. No CSS-in-JS runtime and no inline styles, so the CSP can keep `style-src 'self'`.
- **lucide-react** for the single line-icon set (ISC, tree-shaken, 1.5 px stroke set in CSS).
- **Inter** variable font (OFL-1.1) self-hosted from `@fontsource-variable/inter`, Latin and Greek subsets only (≈67 kB woff2).
- **vite-plugin-pwa 2** with `registerType: 'prompt'` and `injectRegister: false` (registration from our bundle; the update banner lets the user choose when to reload).

Consequences: one ecosystem for grid, testing (Testing Library, Playwright) and contributors; the strict CSP (`default-src 'self'`, no inline script or style) is injected at build time by a Vite plugin because the dev server needs inline scripts; the pre-paint theme script is a static file (`public/theme-init.js`) for the same reason. `EditableTable` should render cells as text and mount one editor on focus, and memoise rows; the benchmark's all-inputs grid is the worst case. React Compiler is not enabled; revisit if profiling in M3 shows avoidable re-renders.

## ADR-0004 — PDF and XLSX libraries: jsPDF + jspdf-autotable + svg2pdf.js; XLSX written in-house over fflate (2026-12-01, accepted)

Decision rule (M0): client-side only, MIT/Apache licence, < 400 kB gz combined, SVG → PDF possible. Measured on 2026-12-01 (esbuild, minified ESM, browser platform, `gzip -9`; jsPDF's optional `html2canvas`/`dompurify`/`canvg` external):

| Candidate | Version | Licence | min | gz | Notes |
| --- | --- | --- | --- | --- | --- |
| jsPDF + jspdf-autotable + svg2pdf.js | 4.2.1 / 5.0.9 / 2.9.0 | MIT | 539 kB | **169 kB** | TTF embedding with glyph subsetting built in; vector SVG via svg2pdf.js; deterministic bytes with `setCreationDate` + `setFileId` |
| jsPDF alone | 4.2.1 | MIT | 418 kB | 134 kB | |
| pdf-lib | 1.17.1 | MIT | 432 kB | 179 kB | last release 2021; standard-14 fonts are WinAnsi only (no ρ, →, ⇒ in basis strings) |
| pdf-lib + @pdf-lib/fontkit | 1.17.1 / 1.1.1 | MIT | 1,371 kB | 548 kB | needed for Unicode TTF; over budget alone |
| exceljs | 4.4.0 | MIT | 947 kB | 270 kB | last release 2023; pulls `uuid` < 11 (npm audit: moderate) |
| SheetJS CE (`xlsx` on npm) | 0.18.5 | Apache-2.0 | 287 kB | 95 kB | npm build frozen at 0.18.5 with high-severity advisories (fixed builds only from the vendor CDN, not the registry); CE writes no cell styles |
| In-house XLSX writer over `fflate` | — | MIT | — | ≈ 4 kB | `fflate` is already in the kernel (packages, ADR-0019) |

Decision:

- **PDF: jsPDF + jspdf-autotable + svg2pdf.js** (169 kB gz). Text uses **Inter 4.001** (OFL-1.1, the UI font) regular and bold, subset by `scripts/fonts/subset-pdf-font.py` (fontTools) to Latin-1, Latin Extended-A, Greek, general punctuation, super/subscripts, currency, letterlike, arrows, math operators and geometric shapes (≈ 49 kB TTF each, ≈ 31 kB gz); jsPDF subsets again per document, so a one-page PDF is ≈ 15 kB. The sketch SVG (M3.3) is drawn as vectors by svg2pdf.js. Metadata dates and the file id are fixed from the report date, so the same report gives the same bytes.
- **XLSX: written in-house** (`apps/web/src/reports/xlsx/`): SpreadsheetML parts (workbook, sheets, shared styles: bold header, number formats `0`, `0.0`, `0.00`, column widths, frozen header row) zipped with `fflate`, deterministic like packages. It covers PRD §19 (summary, BOM, nozzle schedule, MTO, roll-up sheets) without a 95–270 kB dependency, an unpatched registry build or a style-less writer.
- **CSV**: plain, RFC 4180 quoting, UTF-8 with BOM (Excel opens it as UTF-8).
- Generators are dynamic imports (`reports/*` lazy chunks) loaded when the user asks for a report; they are not in the initial bundle (`pnpm size`). Total for all three: ≈ 236 kB gz incl. fonts.

Consequences: three new runtime dependencies of `apps/web` (none in the kernel), added with the renderers in the follow-up PRs of M3 item 7. jsPDF's optional dependencies (`html2canvas`, `dompurify`, `canvg`, used only by `html()` / `addSvgAsImage`) are aliased to an empty module so they never ship. No `eval`/`new Function` in the chosen code (CSP stays `script-src 'self'`). Rejected: pdf-lib (Unicode needs fontkit, over budget; unmaintained), exceljs (size, stale dependency tree), SheetJS CE (registry build has open advisories; no styles), rasterising the sketch (vectors are sharper and smaller).

## ADR-0005 — Schema validation with zod, UUID v7 ids, semver for parts/datasets (2026-11-01, accepted)

Consequences: every persisted document validated on read; migrations are zod-to-zod; ids sortable by creation time.

## ADR-0006 — Fixed expression grammar (2026-11-01, accepted)

Grammar in `docs/KERNEL.md` §10. Adding a function or operator requires a new ADR and a basis-string printer update. No user-defined functions, no loops, no string ops.

## ADR-0007 — Datasets vendored from `oet-datasets`, never edited in-app repo (2026-11-01, accepted)

Consequences: corrections flow through the datasets repo; `datasets/VERSION` pins the upstream commit; CI checks match.

## ADR-0008 — Autodrive merge policy (2026-11-01, accepted)

Context: the owner wants minimal human involvement. Decision: PRs opened by threads auto-merge (squash) when CI is green and the PR touches no `needs-human` path (`datasets/**` transcribed rows, `docs/PRD.md`, `.github/workflows/**`, `LICENSE`); those need a maintainer approval. A weekly review thread summarises merged work and open risks. Consequences: branch protection enforces CI; `CODEOWNERS` routes the protected paths; threads must keep PRs small and reversible.

## ADR-0009 — M0 toolchain and versions (2026-12-01, accepted)

Context: M0 sets the toolchain every later thread inherits. Decision:

- **pnpm 9** pinned through `engines.pnpm` (`^9.12.0`, `engine-strict` in `.npmrc`), not the `packageManager` field: the CI workflow's `pnpm/action-setup` also pins `version: 9`, and the action refuses to run when both are set. Changing the workflow is a protected path (ADR-0008); if the maintainer later drops `version:` from the workflow, `packageManager` can come back.
- **TypeScript 6.0** (`~6.0.3`), not 7: `typescript-eslint` 8 supports TypeScript below 6.1. Revisit when typescript-eslint supports 7.
- **ESLint 10** flat config at the root with `typescript-eslint` and the React Hooks rules; **Prettier 3** is part of `pnpm lint` (`prettier --check`), and `pnpm format` fixes. Markdown and protected paths are excluded from Prettier.
- **Vitest 5** with one root config listing each package's project (`core` in Node, `web` in jsdom).
- **Playwright 1.65** e2e against `vite preview` of the production build, Chromium only. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` points it at a preinstalled browser. `pnpm screenshots` produces the four UI-PR screenshots.
- Kernel purity is enforced by the compiler and linter: `packages/core/tsconfig.json` has `types: []` and `lib: ["ES2022"]` (no Node or DOM typings in `src/`), and ESLint bans `window`, `process`, `Date.now` and `Math.random` there. The CLI and tests type-check separately with Node typings.

Consequences: dependency bumps that cross these lines (TypeScript 7, pnpm 10) need this ADR updated in the same PR.

## ADR-0010 — Schema v1: the model/ shapes and the gaps the data model left open (2026-12-01, accepted)

Context: M1.1 turns `docs/DATA-MODEL.md` §1–7 into zod schemas (`packages/core/src/model/`). That document left several types undefined (`MaterialSpec`, `RateCard`, `RoundingTable`, `ThicknessHelperRecord`, `SectionArray`/`SectionGrid`, the kind-specific fields of internals, piping and platforms, `Diagnostic`, `EquipmentResult`) and a few shapes that cannot work as written. Everything persisted becomes v1 now, before any user data exists, so this is the cheapest moment to settle them. Decision rule: follow DATA-MODEL literally; where it is silent or contradicts KERNEL/PRD, pick the stricter shape that the PRD needs, because loosening a schema later is non-breaking and tightening is a migration.

Decision:

- **zod 4 API via `zod/v4`.** The installed `zod@3.25` ships the v4 API at that subpath, and `zod@4` keeps it, so Dependabot's zod 4 bump needs no code change. No new dependency.
- **Ids vs refs.** App-created entities use canonical lowercase UUIDs (any RFC 9562 version accepted on read; v7 minted by `uuidV7(ms, 10 random bytes)` / `createIdFactory({ now, randomBytes })`, so the kernel never reads the clock). References to externally authored things (specs, families, dataset rows, presets, sections, packs, parts) and builder-derived ids (`<rowId>:flange`) are non-empty strings.
- **Bodies carry `kind`** (`vessel` | `exchanger` | `tank` | `custom`). `ExchangerBody` extends `VesselBody`, so an untagged union would parse an exchanger as a vessel and drop its bundle fields. `BODY_KIND_BY_TYPE` fixes the kind per equipment type, and `vessel-vertical`/`-horizontal` also fix `orientation`.
- **Rule matrix rows = categories + `tray-site`.** PRD §6 has an editable row for site-fitted trays and KERNEL §8 reads it, but `Category` has no such value.
- **Ratios are fractions 0 … 1** everywhere (`*Pct` fields and matrix cells), matching KERNEL §9's allowance fractions; schemas cap them at 1 so a percentage typed as 18 is rejected.
- **Primitive params accept point lists** (`[x, y]` / `[r, z]` pairs of numbers or expressions) for `plate-polygon`, `extrude` and `revolve`, which KERNEL §1 needs and `Record<string, number | string>` cannot express.
- **`MaterialForm` adds `fitting`** (PRD §14 lists SA-234 WPB as a fitting form; the piping list needs a form default for it).
- **Overrides are cell-level.** `allowanceOverride` is category → maturity → fraction, both partial (KERNEL §9 reads `[cat]?.[maturity]`); `settingsOverride` takes the rule matrix row by row and excludes the fields that have their own override (`allowanceMatrix`, `formDefaults`) or are project-only (`rateCard`, `rounding`).
- **`RoundingTable` is partial** over named quantities, steps in each system's display unit; missing quantities use `units/` defaults, so adding a quantity later is non-breaking.
- **Units for the thickness helper record:** MPa and °C.
- **`EquipmentResult` is loose** (unknown keys kept) with `equipmentId`, `lines`, `weights` (modelled/allowance/total per bucket) and `diagnostics` fixed; `evaluate/` (M1.10) adds the rest and records it here.
- **Structure, not completeness.** Schemas validate types, ranges and structural invariants; missing dimensions for an element type and dangling `elementId`s are builder diagnostics, so a half-entered row never stops a project loading.
- **`migrate()` returns a result** instead of throwing, refuses documents from a newer schema, and validates after migrating. `reference-cases/fixtures/schema/v1/project.json` is the archived v1 document every future migration is tested against.

Consequences: `docs/DATA-MODEL.md` is updated to these shapes. Changing any of them now needs a v2 migration, a fixture and an ADR. The defaults themselves (rule matrix, allowance matrix, rounding, scrap and lap fractions) are not part of the schema; `buckets/`, `allowance/` and `units/` own them.

## ADR-0011 — Expression language semantics (2026-12-01, accepted)

Context: KERNEL §10 fixes the grammar (ADR-0006) but leaves the semantics a user will hit open: how `-2^2` reads, float equality in `if()`, how `round` breaks ties, what "max depth 32" counts, function arity, and the basis text. M1.4 implements `packages/core/src/expr/`; these choices are now part of what every saved part means, so they are recorded here. Decision rule: follow the grammar literally; where it is silent, pick the reading a spreadsheet user expects and the stricter option (loosening later is non-breaking).

Decision:

- **Grammar literally.** `factor := unary ('^' unary)?`, so unary minus binds tighter than `^`: `-2^2 = 4` (as in Excel), `2^-1 = 0.5`. A second `^` without parentheses (`2^3^2`) is a parse error asking for `a^(b^c)` or `(a^b)^c`. `+5` (unary plus), implicit multiplication (`2x`, `2(3)`) and `**` are errors with a hint.
- **Comparisons only as the first argument of `if()`**, exactly one (`if(a > b > c, …)` is an error), and that argument must be a comparison (`if(x, …)` is an error). `if` evaluates only the taken branch, so `if(n == 0, 0, 1/n)` is clean.
- **Comparison tolerance.** `==` holds when `|a − b| ≤ 1e-9 · max(1, |a|, |b|)`; `!=` is its negation; `<`/`>` are strict and not equal; `<=`/`>=` are less/greater or equal. So `0.1 + 0.2 == 0.3` is true, and `1 == 1.000001` is false.
- **Functions and arity.** `sqrt abs floor ceil round` take one argument, `min max` two or more, `if` three. `round` is half away from zero (`round(-2.5) = -3`, spreadsheet ROUND), not JS `Math.round`. Names are case-sensitive; `PI` is the only constant. Functions, `if` and `PI` are reserved and cannot be input names (`EXPR_RESERVED_NAMES`; `parts/` enforces it).
- **Depth** counts parentheses, function calls and unary minus; 32 levels pass, 33 fail. `+ -` and `* /` chains are stored flat, so a 500-term sum is depth 0 and nothing recurses per term.
- **Errors never throw.** Parse errors are one diagnostic with the 0-based source span (`start`, `end`) and a 1-based column in the message. At evaluation, unknown input names are reported up front (even in an untaken branch, since they are typos); division by zero, square root of a negative, a non-real power and overflow give one diagnostic each and `NaN`, and `NaN` then propagates without further reports (`NaN^0` stays `NaN`). The value is finite or `NaN`, never ±∞ or −0, and is `NaN` exactly when a diagnostic was raised.
- **Printer.** Canonical ASCII (`×÷−` normalised), `+ -` and comparisons spaced, `* / ^` tight, the user's parentheses kept; it reparses to the same tree. Substituted values and results print at 10 significant figures (no float noise, no locale); negative substituted values are bracketed so `x^2` with x = −3 prints `(-3)^2`. The basis line is `name = expression = substituted = value`, dropping a step equal to the one before (`w = D_shell/2 + 50 = 3000/2 + 50 = 1550`, `t = 12`).

Consequences: changing any of these changes the value of saved parts, so it needs a new ADR (as ADR-0006 already requires for grammar changes) and a note in the part library's changelog.

## ADR-0012 — `units/`: display conversion, default rounding and input parsing (2026-12-01, accepted)

Context: M1.5 builds `core/units` (PRD §20, DATA-MODEL §9). The PRD fixes storage (SI), the imperial display units and five rounding steps, but leaves open the remaining steps, the rounding mode, how text is written and what input syntax is accepted. Decision (spec in `docs/KERNEL.md` §13):

- **Exact factors.** Inch 25.4 mm, foot 304.8 mm, pound 0.45359237 kg are the 1959 definitions; area, volume, short-ton and mass-rate factors are derived from them in code, never typed as rounded decimals.
- **Two display-only quantities.** `linearMass` (kg/m ↔ lb/ft) and `arealMass` (kg/m² ↔ lb/ft²) are added for section, coil, grating and cladding rates; they are not in `RoundingTable`, so they use the `units/` defaults and no schema changes. Adding them to the settings table later is non-breaking.
- **Defaults the PRD leaves open** (product impact, revisitable via the "Review:" issue): imperial totals 10 lb; area 0.01 m² / 0.1 ft²; volume 0.001 m³ / 0.01 ft³; density 1 kg/m³ / 0.1 lb/ft³; linear mass 0.01 kg/m / 0.01 lb/ft; areal mass 0.1 kg/m² / 0.01 lb/ft². Each imperial step is within a factor ~4 of the metric one.
- **Rounding mode: half away from zero, decimal-safe.** A relative slack of 8 ε (capped at 10⁻⁶ steps) makes decimal halves that doubles store just below .5 (1.005, 0.285) round as typed. Banker's rounding was rejected: datasheets and calculators round halves up, and checkers compare with a calculator (KERNEL §11).
- **Text is locale-free.** Fixed decimals from the step so columns line up; optional thousands separator; imperial lengths/thicknesses as reduced fractions by default because the PRD's steps (1/16, 1/8 in) are fractions; `—` for non-finite values. No `Intl`, so reports are identical on every machine (KERNEL §12).
- **Parsing is strict rather than clever.** A bare number is in the project's display unit; an explicit unit of the same dimension wins. Thousands separators only in groups of three; a decimal comma is refused with a message (`1,5` could be 1.5 or 15). `ton`/`tons` and `gal` are refused as ambiguous. Feet-inches are accepted for lengths. `parse` returns a result, never throws.

Consequences: the UI binds every numeric input and output through `display`/`parse`; reports use `display` with `thousands`. Changing a default step changes printed numbers only, never stored values or weights.

## ADR-0013 — `geometry/`: primitive evaluation contract and the gaps KERNEL §1 left open (2026-12-01, accepted)

Context: M1.2 implements every KERNEL §1 primitive. The table fixes the formulas but not how a primitive receives dataset rows and density, what it reports besides mass, or several parameter details. Decision (spec now in KERNEL §1 and §1.1):

- **Geometry takes resolved numbers.** Expressions are evaluated by `parts/` before geometry runs; density and dataset rows come through a context (`densityKgM3`, `resolvePipe`, `resolveSection`), so `materials/` and `datasets/` plug in without geometry knowing about layers. Provenance from the resolver is passed through for the BOM.
- **Pipe kg/m uses π·ρ·(OD − t)·t·10⁻⁶**, which equals ASME B36.10M's 0.0246615·(OD − t)·t at 7850. KERNEL had the constant rounded to 0.02466 (−0.006 %); the exact form matches the standard's tabulated masses, which the M2 spot-checks compare against.
- **Parameter gaps filled:** `basis` defaults to ID for cylinders and cones (always printed in the basis string); a cone given both `h` and `halfAngle` uses `h`; `sphere-zone` chords are on one hemisphere, and a zone across the equator uses signed `z_top`/`z_bot`; a coil's kg/m is `kgPerM`, else `od` + `wall`, else `nps` + `schedule`, with `halfPipe` a numeric 0/1 flag so it can come from an expression (no new label param); `revolve` sweep defaults to 360° and, without `t`, is a solid of revolution by Pappus (mirrors `extrude`'s solid mode, for forged rings).
- **Cone mean diameter stays (d1+d2)/2 ± t** as KERNEL states. The exact mid-surface offset is ± t / cos α; the mass difference is t·(1/cos α − 1)/Dm: 0.15 % at α = 30° and 0.4 % at 45° for D/t = 100, inside the ±3 % accuracy target. Revisit with a reference case if steep cones show a gap.
- **Results are per-unit and × qty.** `finishedKg`, `areaM2`, `solidVolumeM3` and `lengthM` are signed (× qty) so a line sums them directly; `unitKg` and `kgPerM` are per one. `solidVolumeM3` is the material volume `buckets/` can use for displacement.
- **Basis numbers are formatted without locale calls:** inputs as entered (≤ 3 decimals), computed values to 4 significant figures with thousands grouping. `units/` owns display rounding for the UI; basis strings only need to be recomputable with a calculator.

Consequences: no persisted shape changes. `evaluate/` (M1.10) composes line basis strings from the primitive ones and attaches the material label. Ordered weight for cone blanks and pipe/tube stock lengths is not specified in KERNEL §1 and is tracked as a follow-up.

## ADR-0014 — `materials/`: library layering, name lookup and resolution order (2026-12-01, accepted)

Context: M1.6 builds `core/materials` (PRD §14, Q16). The PRD fixes family → spec × form, density per family with per-spec override, form-defaults project → equipment → item, and that datasheet names such as "SS316L" or "CS" resolve to the project's chosen spec. It leaves open where families live, how user specs combine with built-ins, how names are matched, what an ambiguous or wrong-form name does, and what happens when a spec is missing. Decision (spec in `docs/KERNEL.md` §14):

- **Families are dataset rows, not persisted shapes.** `MaterialFamily` (`id`, `name`, `density?`, `aliases?`, `provenance?`) is a runtime type with a zod schema in `materials/`; `datasets/` hands over the override-layered `materials` rows and M2 item 5 maps them onto it. No schema version change. A family may lack a density (nickel alloys); its specs then carry one.
- **Specs layer builtin ← library ← project by id.** A same-id spec in a higher layer replaces the lower one, which is how a user overrides a built-in's density without editing it (reset = delete the copy), and keeps the built-in's place in lists. Packs carry no specs (DATA-MODEL §6 `Pack` has none).
- **Normalised matching, deliberately modest.** Case, whitespace, hyphens/dashes, underscores and dots are ignored; nothing else (no "Gr" stripping, no fuzzy matching) because a wrong silent match changes density and cost. Users add aliases for anything else.
- **Equivalents are same-family specs of the requested form.** "Equivalent/alias names" (PRD §14) are the `aliases` field; when a spec name matches only other forms and its family has a spec of the requested form, that one is used with an info diagnostic. Family names ("CS") resolve the same way. Cross-family equivalence (SA-516-70 ≡ IS 2062 grade) is not modelled; list it as an alias.
- **Ties prefer the effective form-default**, then the highest layer, then listing order with a warning. This is what "resolves to the project's chosen spec" means.
- **An explicit spec id is never substituted.** Used with a different form, it warns (`material.form-mismatch`) but keeps the user's pick.
- **Unknown item spec warns and falls back to the form-default** rather than weighing 0, because a real density is far closer than nothing and the BOM basis names the spec actually used. An unknown project default is an error and leaves the primitive without density, so geometry reports it and the line weighs 0. Diagnostics about a default appear only when the default is used, so one broken default does not flood unrelated lines.
- **Default form per primitive kind** when neither primitive nor builder sets one: plate for plate/shell kinds, pipe for pipe and coils, tube, section, forging for solid revolve/extrude, none for rate kinds.

Consequences: builders and `evaluate/` call `createMaterialResolver` once per equipment and `materialGeometryContext` per primitive; the rate card and MTO key on `familyId`/`form`/`specId` from `ResolvedMaterial`. The defaults above (separator set, kind → form) have product impact and are revisitable via a "Review:" issue.

## ADR-0015 — `buckets/` + `allowance/`: what KERNEL §8–9 left open (2026-12-01, accepted)

Context: M1.8 implements the rule matrix, liquids, test water, displacement and the allowance matrix. KERNEL §8 gives the formulas but not where volumes come from, how shop and site test water (which differ) fit lines that land in buckets, what "site-fitted" means outside trays, or how displacement relates to a liquid level. Decision (spec now in KERNEL §8.1 and §9):

- **Defaults are code, frozen.** `DEFAULT_RULE_MATRIX` (PRD §6 row for row; bolting on the nozzle row, coil and piping on the coils/attached piping row) and `DEFAULT_ALLOWANCE_MATRIX` (KERNEL §9) are frozen objects equal to the archived v1 fixture; new projects copy them.
- **Absent `shopFitted` = shop-fitted.** PRD §6 makes "Trays (shop-fitted flag on)" the default row, so only an explicit `false` selects `tray-site`. Builders set `false` for site-fitted items.
- **Site-fitted mask for other categories.** A line with `shopFitted: false` outside the `tray-site` row drops out of `fabrication` and `shopHydro`; the PRD only lists a site row for trays, but site-installed piping, coils or lining cannot be in the shop's fabrication weight or shop test. The per-line bucket override still wins. (Product impact: flagged for review.)
- **Liquids are ordinary line items** of `volume` primitives (+gross, −displaced at the same density), or one `fixed` primitive for a water weight override. Mass, basis, the negative-mass floor and the BOM line come from `geometry/` with no special case, and a checker sees the displaced volume as its own primitive.
- **Shop and site test water are separate lines**, each with a bucket override that keeps it to its own hydrotest bucket, so they can differ (shop excludes site-fitted items; site may be filled to a level) while the `test-water` rule row still switches each bucket. No schema change: `bucketOverride` already exists on `LineItem`.
- **Volumes come from a caller-supplied compartment resolver** (`fullVolumeM3`, `levelRangeMm`, `volumeAtLevelM3`), like `geometry/`'s dataset resolvers. `buckets/` does no geometry; `geometry/heads` (M1.3) and the exchanger builder plug in. `levelPct` is a fraction of the compartment's level range.
- **Displacement is level-aware when the caller knows where an item is.** KERNEL §8 subtracts every flagged item from the operating liquid; for a column with shop trays (flag on by default) that would subtract all the tray steel from the sump liquid. A displacer may carry `levelRangeMm`, and counts by its submerged fraction at the level; without one it counts whole, as KERNEL §8 states. Material volume is the geometry `solidVolumeM3`, else `finishedKg / ρ` for rate primitives (tray decks).
- **Exchanger hydrotest buckets carry both sides full.** PRD §9.6 asks for shell-side and tube-side numbers; they are separate lines, and each hydrotest bucket sums them, which is the conservative (heaviest) test weight. The governing single-side test is max(shell, tube) and can be reported by `evaluate/` from the lines. (Product impact: flagged for review.)
- **No rounding** in sums or allowance; `units/` rounds at display time.

Consequences: no persisted shape changes. `evaluate/` (M1.10) builds displacers from evaluated internals, supplies the compartment resolver, calls `resolveBuckets` and `allowancePct` per line and `weightTriples` for `EquipmentResult.weights`.

## ADR-0016 — `datasets/`: registry, natural keys and override layering (2026-12-01, accepted)

Context: M1.7 builds the kernel's dataset access. DATASETS §3 names the layer order and a `resolve(name, key)` with provenance but leaves open how files reach a kernel that does no I/O, how keys are spelled, what an override may change, and what a snapshot records. The first real files (`pipe.b36`, `tube.tema` 1.0.0 in oet-datasets) fix the pipe and tube columns. Decision (spec now in DATASETS §3):

- **The caller loads, the kernel indexes.** `createDatasetRegistry` takes one loader per dataset name and calls it once (cached, retried after a failure); the web app passes dynamic imports so datasets stay separate chunks, the CLI passes file reads. The kernel validates and indexes what it is given and reports problems as diagnostics.
- **Keys are per group and canonical.** Each group (`pipe`, `tube`, `flange`, `bolting`, `fitting`, `section`, `preset`, `materials`) registers its key columns and the numeric columns every row needs. Key parts are normalised by kind (fraction, schedule, integer, label, exact text) before matching, so `1.25`/`"1 1/4"`/`"1-1/4"` and `40`/`"Sch 40"` meet, and override keys written by hand still find their row. Matching is on nominal labels; tubes given as OD in mm match the dataset's `odMm` column (±0.001 mm) instead of converting mm to inches. `flange`, `fitting` and `section` value columns (`massKg`, `kgPerM`) are the contract the M2 dataset threads build to; `bolting` columns are left to M2 item 3.
- **Fixed layer order, sparse overrides.** builtin ← pack ← library ← project ← item regardless of how layers are passed; later wins within a layer, with a warning on overlap. An override changes only the columns it names, may add a row, and a dataset may consist of overrides only (project-scoped catalogues arriving in packages). Key and provenance columns cannot be overridden; required numeric columns must stay numeric. Rejected overrides are diagnostics on the resolver; the rest still apply.
- **Provenance is per row.** `{ layer: top layer that changed the row, datasetVersion (when a builtin row underlies it), rowId: canonical key, source: dataset name }`, plus a per-column layer trace for the UI's source hover. Basis strings print it as `pipe.b36 v1.0.0 row 6|40 (project override)`; KERNEL §11's example changed from `texasflange … row 6-150-WN` to this form so the printed row id is the key an override uses.
- **Snapshots freeze what was served.** The resolver records each row it returns (without item values, which live on the item) for `Snapshot.resolved.datasetRows`, and the versions of their datasets for `datasetVersions`.
- **Accessors return dimensions, not masses.** `pipe` takes no material (ARCHITECTURE §6 listed one): geometry applies density (ADR-0013). Spec, alias and density resolution belong to `materials/` (ADR-0014), which reads the `materials` rows through `rows('materials')`.

Consequences: no persisted shape changes (`DatasetOverride` is used as defined in ADR-0010). `evaluate/` creates one resolver per evaluation from the project's `scoped.datasetOverrides`, library and pack layers, and passes `geometryResolvers()` to geometry. Adding a dataset group means adding its layout to `DATASET_GROUPS` and DATASETS §3.

## ADR-0017 — `parts/`: input precedence, table semantics, labels, layers and versions (2026-12-01, accepted)

Context: M1.9 builds `core/parts` (PRD §12, DATA-MODEL §6). The schema (ADR-0010) fixes the shapes, but not how a table "drives an input", what wins when an input is entered, bound and table-driven at once, which text params are expressions, what a failed expression does to a primitive, how scopes and packs layer, or what happens when a pinned version is gone. Decision (spec in `docs/KERNEL.md` §15):

- **Tables drive inputs, nothing else.** Every value name of a table must be an input of the part; expressions reference inputs only, so `parseExpression(src, { names: inputs })` catches typos at save time, as the expr thread recommended. The alternative (table values as extra expression variables) needs a second namespace and makes a pack table able to inject names a part never declared.
- **Precedence entered > table > binding > default.** A value the user typed always wins (PRD §8.5 "all dimensions editable"); a company table beats the generic binding (a saddle-thickness table over "t = shell t"); a missing binding falls back to the default with a warning. Tables are resolved in dependency order; conflicts and cycles are save-time errors and are ignored at expansion.
- **Step tables below the first row use the first row with a warning; exact misses keep the lower-precedence value with an error.** Product impact, flagged for review: the first row is closer to a sensible size than the generic default, but it hides an out-of-range vessel unless the warning is read.
- **Labels.** `basis`, `schedule` and `designation` are verbatim; `nps` is verbatim unless its text is an expression naming a declared input, so a neck can follow `nozzle.NPS` while `"1 1/2"` stays a label. No new param syntax.
- **A failed expression keeps its text.** The expression diagnostic names the cause on the derived primitive, and geometry's `param-unresolved` makes the primitive weigh 0, as for any other unresolved param (KERNEL §1.1). Substituting 0 or the default would produce a plausible but wrong weight.
- **Layers builtin ← pack ← library ← project**, the dataset order of ARCHITECTURE §6; the supplying layer decides precedence (`Part.scope` is informational, so a promoted copy works without editing the original). Same id + version in a higher layer shadows the lower one (reset = delete the copy), like material specs (ADR-0014).
- **Pack tables replace part tables by name** (KERNEL §4 "packs replace them"); a replacement keyed on a non-input is refused for that part, unknown value names are dropped with a warning. Basis lines and provenance name the pack and row.
- **A missing pinned version uses the highest available version with a warning.** Built-in parts will be revised between app versions; refusing would make every older project weigh 0 on those lines. Issued revisions are not affected (snapshots carry their parts). Product impact, flagged for review.
- **Compile once, expand many.** `findPart` caches the compiled part per library, so a 300-line evaluation parses each expression once.

Consequences: no persisted shape changes. `evaluate/` (M1.10) builds one `createPartLibrary` per evaluation from the built-ins, the project's packs, the user library and `scoped.parts`, calls `findPart` + `partLineItem` per instance with the binding values the builders know, feeds the primitives to `geometry/`, and puts the basis lines and provenance on the `EvaluatedLine`; `equipment.*Kg` bindings need a second pass. Primitive `qty` stays a number: a count from an input (anchor chairs = bolt count, saddle ribs by width) needs `qty` to accept an expression, which is a schema change tracked as a follow-up.

## ADR-0018 — `evaluate/`: pipeline shape, builder registry, result fields (2026-12-01, accepted)

Context: M1.10 builds the one entry point (ARCHITECTURE §3) over `model/`, `geometry/`, `materials/`, `datasets/`, `buckets/`, `allowance/` and `parts/`. The element-stack, nozzle, tray, piping, platform, insulation, exchanger and tank builders belong to M3–M6, so the pipeline must work and be honest before most of them exist. ADR-0010 left `EquipmentResult` loose for this item to settle. Decision (spec in `docs/KERNEL.md` §16):

- **Context once, equipment many.** `createEvaluationContext(project, env)` builds the material and part libraries and the dataset override layers once; `evaluateEquipment(ctx, equipment)` takes the equipment separately so the UI can evaluate the edited copy of the open equipment without rebuilding the project; `evaluateProject` loops and rolls up. A fresh dataset resolver per equipment gives each snapshot exactly the rows it used. Of the installed packs, only those the project references in `scoped.packs` are used, so a pack the user installed for another project never changes this one's weights.
- **Builders are a registry by section.** Builders return finished lines or part references; evaluate/ expands parts itself (step 4), so every part, from a builder or the user, is expanded, bound, versioned and recorded the same way. Later milestones add a section's builder without touching the pipeline. A section with rows but no builder is one `evaluate.builder-missing` warning with a count, so a partial weight is never shown as complete; the alternative (silently skipping) would make the M3 live panel lie.
- **Volumes come from the body builder.** Liquids and computed test water need inside volumes (heads geometry, M1.3; element stack, M3). Until a body builder supplies `compartments`, they are skipped with `evaluate.volume-missing` instead of reporting `liquid.compartment-missing` errors on every vessel; a `waterWeightOverride` still produces test water.
- **Custom lumps are per-bucket totals.** `CustomBody.lump` gives one `fixed` line per bucket, locked to that bucket by a bucket override, category `loose` (so the maturity allowance applies to vendor lump weights). Product impact, flagged for review.
- **Loose attachments.** `bucket: 'operating'` follows the `loose` rule row; `'empty'` adds `{ empty: true }` on top of it (an item that ships with the equipment). Product impact, flagged for review.
- **Equipment-weight bindings use a second pass with totals.** Parts bound to `equipment.emptyKg` / `operatingKg` (anchor bolts, skirt sizing) are expanded after everything else with the first pass's totals including allowance, the figure a support designer is given. They do not displace liquid. Product impact, flagged for review.
- **Basis strings.** A multi-primitive line prints each primitive's basis prefixed by its local id and the line sum (`web: …; base: … ⇒ 85.06 kg`); dataset-sourced primitives append `[dataset vX row key (layer override)]` (KERNEL §11). Part input and expression lines go to `EquipmentResult.parts` for the PDF appendix rather than into the one-line basis.
- **`EquipmentResult` gains `primitives` and `parts`, both optional,** and stays loose. `primitives` carry each primitive's signed measures and resolved material, which `outputs/` needs for the MTO (family × form, spec × form × thickness/NPS) without re-evaluating; `parts` carry the appendix. Optional fields are additive: every v1 document still parses, so no migration is needed. Keeping unknown keys lets a snapshot from a newer app (CG, bundle weight) survive a round trip through an older one.
- **Roll-up.** Equipment weights are per unit; `ProjectResult.totals` and per-sub-category totals multiply by `qty`. Soft items (PRD §7) are datasheet/preliminary equipment sorted by fabrication total × qty, the weight the estimate is priced on. Product impact, flagged for review.
- **Maturity warnings** are a small fixed set (no nozzles; no supports on vessels and exchangers, at detailed/vendor-verified). More rules (no internals on a column) need builders that know what a column is.

Consequences: `EquipmentResultSchema` adds optional `primitives` and `parts` (no migration; v1 fixtures parse). `snapshots/` (M1.11) takes `EquipmentEvaluation.resolved` for `Snapshot.resolved` and `datasetVersions`. The CLI (M1.12) calls `evaluateProject` with datasets from `datasets/` and the built-in parts; the `drum-horizontal-cs` case additionally needs heads geometry (M1.3) and element-stack, nozzle, saddle and insulation builders, which plug into `DEFAULT_BUILDERS`.

## ADR-0019 — `snapshots/` + `package/`: hashing, package layout, project-scoped import (2026-12-01, accepted)

Context: M1.11 builds issue revision, the content hash, `.tonnage.zip` read/write, self-containment, project-scoped import and diff (PRD §17–18). DATA-MODEL §7–8 fixed the snapshot and manifest shapes but not how the hash is computed, which files a package carries, or how an import merges. (ADR-0020 is the parallel M1.3 heads thread's.) Decision (spec in `docs/KERNEL.md` §17–18):

- **Hashing in the kernel.** SHA-256 is implemented in `snapshots/hash.ts` (FIPS 180-4, constants computed from primes, tested against FIPS vectors and `node:crypto` across every padding boundary). WebCrypto's digest is async and a browser/Node global, which the kernel rules exclude; a hash library would be a new runtime dependency. Canonical JSON is RFC 8785 style (sorted keys, no whitespace, ECMAScript numbers), so the hash is reproducible by any JCS implementation.
- **What the snapshot hash covers.** `{ inputs, resolved, result }`, each normalised through its schema, **without the rate card**. Cost is not part of the weight record, and PRD §16/§18 have the EPC send packages with cost stripped; including the rate card would make every stripped revision fail verification. Metadata (rev, reason, profile, times) is outside the hash so a relabel does not "change" a revision; the dataset rows themselves are inside it. Product impact (what a printed hash attests), flagged for review.
- **Package layout.** One `project.json` for both kinds (an equipment package carries a trimmed project rather than a separate `equipment.json`, so settings and scoped data travel with the same shape and the same `migrate()`); user-library parts, referenced packs, pack/library dataset overrides of used rows and library material specs travel as side files; built-in parts and vendored datasets do not (they ship with every app; `datasetVersions` records what was used). The zip is deterministic (sorted entries, fixed local-time timestamp, level 6) and the manifest hash covers every file by its own SHA-256, so any change after export is detected.
- **Self-containment = evaluate and collect.** Export evaluates the exported equipment with the sender's environment and packages exactly what was used (`result.parts[].layer`, `resolved.datasetRows`, `result.primitives[].material`, form-defaults, `imageAssetId`s). Missing packs or asset bytes are warnings, not failures, so an export is never blocked.
- **Landing.** Packaged library parts and specs become project-scoped copies; pack and library overrides collapse per row (pack ← library ← project, the resolver's order) into project overrides; packs are handed back to the caller rather than installed, so nothing reaches the recipient's global library (PRD §18). The recipient's working weights equal the sender's; provenance layer labels read `project`.
- **Import into an existing project.** `merge` (same id → new revision): working state replaced, missing revisions appended by snapshot id, nothing ever overwritten (conflicts keep the target's copy with a warning). `copy`: new ids via a caller-supplied factory, references inside the equipment follow, revisions stay with the original. The target's settings and scoped data win conflicts. Product impact (merge semantics), flagged for review.
- **Rev labels.** After issue the working rev advances by `nextRevLabel` (number +1 keeping width; letters like spreadsheet columns; else `-1`), overridable per issue; reusing an issued label for the same equipment is refused. Product impact, flagged for review.
- **Diff** compares results by line id (builders derive line ids from stable row ids) with exact equality; there is no tolerance because the kernel is deterministic. Cost deltas wait for rate cards (M7).

Consequences: no schema change, no migration (shapes are DATA-MODEL §7–8 as written; the manifest schema is new and lives in `package/`). Kernel gains `snapshots/` and `package/` exports. The web app (M3.8/M3.9) calls `issueRevision`, `exportPackage`, `readPackage` → `landPackage` → `importEquipment`, and the diff functions; the CLI (M1.12) can read packages with `readPackage`.

## ADR-0020 — `geometry/heads`: finished head geometry, blanks, partial volumes and the vessel compartment (2026-12-01, accepted)

Context: M1.3 implements KERNEL §2. The table gives inside depth, area and volume, but not how the finished mass of a dished head is computed from its thickness, which diameter the blank approximations use, where the blank and thinning factors live, or how a builder gets a liquid compartment for a whole vessel. The torispherical blank row asked the implementer to encode the commonly published approximation. (ADR-0019 is left to the parallel `snapshots/` thread.) Decision (spec in `docs/KERNEL.md` §2.1):

- **Finished volume is exact for the offset surface.** The outside surface is the inside offset by t along its normal; the offset area is quadratic in the offset (Steiner, leading term 2π by Gauss–Bonnet), so Simpson over inside, mid and outside areas is exact. A cheaper (R + t, h + t) ellipsoid for the outside was rejected: it under-weighs a 2:1 head's shell by about 3.4 % at first order. The mid-surface area is reported as the area, as `cylinder` does with Dm.
- **Blank rules as KERNEL states, on the inside diameter, as options.** 2:1 ellipsoidal 1.24·D + 2·sf, torispherical D + D/42 + 2·sf + (2/3)·rk (the flanged-and-dished approximation widely printed in head-maker tables), hemispherical by area × (1 + thinning), flat D + 2·sf, ordered t = t / 0.9 rounded up to the plate series. Published variants differ: some use OD, some add t or a fixed trim, factors of 1.16 to 1.25 appear for 2:1 heads. KERNEL defines D as the inside diameter, so that stays; the difference is about 2t × factor on Db and affects ordered weight only, never the five weights (PRD §25 risk: "Head blank / thinning formulas vary by former"). Product impact, flagged for review.
- **No settings field.** Blank factors are a `HeadOptions.blank` argument with frozen defaults, not new `ProjectSettings` fields: the PRD puts head blanks in a formula dataset (`heads.blank`, M2 item 5), and dataset overrides already give project-level edits with provenance. Adding settings now would be a persisted shape change that the dataset makes redundant.
- **Partial volumes.** Vertical: closed forms for the sphere cap, ellipsoid segment and torispherical crown + knuckle (exact integral of the torus section). Horizontal: closed forms for hemispherical and 2:1 heads; torispherical by 20-point Gauss–Legendre on 8 panels per interval, split at the crown/knuckle junction and where the section radius equals the level offset, with a z = z_b + v² substitution that removes the square-root edge. The result agrees with closed forms to 10⁻⁹ where they exist, far inside KERNEL's 0.1 %.
- **Whole-vessel compartment in geometry.** `vesselCompartment` returns a structural `buckets/` `Compartment` from an ordered stack of heads (ends only), cylinders and vertical cones, with the level datum `buckets/` documents (vertical: bottom tangent line; horizontal: bottom of the inside diameter). The future element-stack body builder maps `Element`s to segments and adds the compartment to its output. Horizontal cones and heads in mid-stack (internal dished partitions) are refused with `geometry.stack-invalid` until a case needs them.
- **No primitive kind for heads.** A head line can be emitted with existing kinds (`volume` with ρ from the resolved material for the dish, `cylinder` for the straight flange) by the body builder; a dedicated `head` primitive kind would be a schema change and is left until custom parts need dished heads by type.

Consequences: no persisted shape changes. `geometry/` exports `headGeometry`, `headVolumeFromApexM3`, `headHorizontalVolumeM3`, `circleSegmentAreaMm2`, `vesselCompartment`, `DEFAULT_HEAD_BLANK`. The element-stack body builder (needed by `drum-horizontal-cs`) uses them for head lines, ordered weight and `compartments`. The M2 `heads.blank` dataset should carry the five `HeadBlankFactors` per head type and forming method.

## ADR-0021 — `tonnage-cli` and the reference-case harness (2026-12-01, accepted)

Context: M1.12 turns the placeholder CLI into the headless evaluator that runs `reference-cases/` in CI (ARCHITECTURE §2, TESTING §2). TESTING §2 fixed the case layout and the expected weights but not which number of a bucket is compared, what happens to diagnostics, where the CLI gets material families before the `materials` dataset ships (M2 item 5), or what `eval` prints. Decision:

- **I/O stays in `bin/`.** `bin/env.ts` reads the vendored `datasets/*.json` (sorted; `packs/` and other files ignored; an unreadable file is `cli.dataset-unreadable`), a material catalogue file and the input; the kernel gets parsed JSON only (KERNEL §12). Input is a `case.json` through `migrate()` or a `.zip` through `readPackage` → `landPackage`, whose packs go to `env.packs`.
- **Material catalogue file** `{ families, specs, version?, source? }` (`MaterialFamilySchema`, `MaterialSpecSchema`): `eval --materials <file>`; `ref` uses the nearest `materials.json` from the case directory up to the directory it was given (and its parent when given a single case). Until the `materials` dataset ships there is no other source of family densities; after it ships the CLI should read it from `datasets/` and the reference catalogue should go. Built-in parts likewise come only from `scoped.parts` until M2 item 7.
- **`eval` output.** Pretty JSON of the `ProjectResult` (weights per unit, totals × qty) with the loaded `datasetVersions`, and load/package diagnostics ahead of the project's; `--summary` keeps the five weights per equipment, totals and diagnostics. Exit 0 = no error diagnostics, 1 = evaluated with errors (the JSON is still printed, the weights are incomplete), 2 = usage or unreadable input.
- **`ref` is strict; a case it cannot fully check fails.** Compared: each bucket's `total` (modelled + allowance, per unit; what the live panel shows) within `tolerancePct` of the expected value. A case fails on: any error diagnostic; any warning whose code is not in `allowWarnings` (so a missing builder, which is a warning, cannot pass as a lighter drum); a missing `README.md`; not exactly one equipment; two evaluations that differ (KERNEL §12); an `expected.json` with a missing weight, an unknown key (`strictObject`, so a misspelt key is never silently unchecked), or `bundleKg` / `cgMm`, which TESTING §2 reserves but the kernel does not compute yet.

Consequences: no persisted shape changes; `expected.json` gains the optional `allowWarnings`. `pnpm test:ref` runs `tonnage-cli ref ../../reference-cases` with the vendored datasets. The `drum-horizontal-cs` case lands when the element-stack, nozzle, saddle and insulation builders are on `main`.

## ADR-0022 — Element-stack body, nozzle and insulation builders (2026-12-01, accepted)

Context: the M1 acceptance case `drum-horizontal-cs` needs the vessel element stack, nozzles, saddles and insulation evaluated, but no M1 roadmap line owns those builders (ADR-0018 left them to M3). Heads geometry (ADR-0020) exists; builders get no material resolver, so they cannot turn a head's material volume into a mass themselves; `LineItem` has no field for dataset rows a builder looked up; and ordered weight has no path from a primitive to `EvaluatedLine.orderedKg`. (ADR-0021 is taken by the parallel CLI thread.) Decision (spec in `docs/KERNEL.md` §1, §16.6):

- **Solid `volume` primitive.** A `volume` without `kgPerM3` is a solid of the primitive's material: V·ρ, `solidVolumeM3` = V, optional `areaM2` (reported) and `orderedVolumeM3` (→ `orderedKg`). A head is one such primitive with `headGeometry`'s dish + straight-flange solid volume and blank volume. Rejected: a `head` primitive kind (a schema change for something custom parts do not need yet, ADR-0020); a `volume` + `cylinder` pair (the blank covers dish and flange together, so ordered weight could not be split); a revolve polyline (approximate); passing materials into `BuilderContext` (builders would weigh, against ARCHITECTURE §3). No persisted shape change: params are a record, and the existing rate form keeps its meaning. Its default form is `forging` (a solid body), like a solid revolve; the head builder asks for `plate`.
- **Ordered weight.** `PrimitiveGeometry.orderedKg` and `EvaluatedLine.orderedKg` = Σ (primitive ordered ?? finished), set only when a primitive has one. `PrimitiveResult.orderedKg` is a new optional result field for the MTO; v1 results without it still parse (as `primitives` in ADR-0018), so no migration.
- **Primitive notes in the basis.** A primitive's `note` leads its basis (`rib set: fixed 10.5 kg`), so a head line reads as a head and an insulation line states its gross area and extra %. Custom-part notes now show in BOM bases too.
- **Builder-supplied provenance.** A built line item may carry `provenance` by primitive id; evaluate/ appends `[describeProvenance]` to that primitive's basis and adds it to the line, exactly as for geometry's pipe and section rows. Flange, blind, bolting and davit weights are `fixed` primitives with their dataset row named.
- **Nozzle defaults (product impact, review issue).** Flanges from `flange.texasflange` (PRD §13 first catalogue) until a project setting chooses the catalogue; `createNozzleBuilder({ flangeCatalogue })` selects another. Bolting only when a blind is fitted (the joint the vessel supplier closes; mating piping bolting is piping weight). Every nozzle gets a pad by the pad rule unless `pad: false`, as DATA-MODEL §4 states (no NPS threshold exists in `padRule`). Neck length = projection + element t + inside projection per KERNEL §3 (the flange hub is not subtracted). LWN: catalogue weight only. Bolting columns `count`, `studKg`, `nutKg` (the shape the M1.7 fixture already used) are the contract for M2 item 3; davit preset column `massKg`.
- **Element-stack conventions.** Elements are additive along the axis (a head's straight flange is its own length), skirts are `support` and outside the liquid envelope, girth flanges are reported unsupported, a per-element liquid uses that element alone. Exchanger elements are built; the bundle and side compartments wait for M5.
- **Insulation area.** Outside surface offset by the insulation thickness, per KERNEL §5 (the cladding surface), dished heads by the exact offset area of ADR-0020; empty element list = everything but skirts and girth flanges.
- **Registry.** `DEFAULT_BUILDERS` moves to `evaluate/defaults.ts` (no import cycle) and gains `body: elementStackBodyBuilder`, `nozzles`, `insulation`. Saddles remain part instances through `supportsBuilder`; the built-in saddle part is M2 item 7.

Consequences: no persisted input shape changes, no migration. `drum-horizontal-cs` can be evaluated with a project-scoped saddle part and fixture or real datasets. Deferred: lining, trays/packing/demisters, piping, platforms (M3), pack projection tables and pad rules in the nozzle builder, a project setting for the flange catalogue (schema change), liquid volume for sphere shells (M7).

## ADR-0023 — Bolting mass from stud and nut dimensions (2026-12-01, accepted)

Context: ADR-0022 had the nozzle builder read precomputed `studKg` and `nutKg` from `bolting.b165`. oet-datasets' rules say computed datasets, bolting mass by name, store dimensions only, and PRD §13 says bolting is "computed from stud/nut dimensions × density". The real `bolting.b165` 1.0.0 (oet-datasets PR #5) therefore carries `count`, `boltDia`, `boltDiaMm`, `studLenMm` (raised face), `nutAfMm`, `nutHMm` per `nps|cls`. Builders get no material resolver (ADR-0022), so they cannot multiply by ρ themselves. Decision (KERNEL §3, §16.6):

- **Studs and nuts are solid `volume` primitives** (ADR-0022's density kind) of the bolting material (form `bolting`, `materialOverride.bolting` or the form default): stud V = π/4·d²·L, a full-diameter rod (threads ignored, so studs err a little heavy); heavy hex nut V = (√3/2·AF² − π/4·d²)·H with basic AF and H. evaluate/ multiplies by ρ, so SA-193 B8 studs weigh as stainless. The nut formula is within 2.5 % of Engineers Edge's printed nut weights from 5/8 in to 4 in (oet-datasets `verification/bolting.b165.json`). Each primitive's note gives the sizes, so the basis can be recomputed.
- **Weight catalogues still work.** A row with `count`, `studKg`, `nutKg` and no dimensions (a pack or company table, or a project override) gives `fixed` primitives as before. A row with neither is `dataset.value-missing`; a non-positive size or a nut no wider than its bore is `dataset.value-invalid`; the bolting line is left out in both cases.
- `DATASET_GROUPS.bolting.values` stays empty: either column set is valid, and the builder reports what is missing.

Rejected: storing `studKg`/`nutKg` in the dataset (against the oet-datasets rule and fixes the density at carbon steel); a stud mass from the thread stress area (no source for it in the dataset; the difference is a few % on a minor line). No persisted shape changes, no migration. The synthetic test fixture changes to dimension columns; the `studKg`/`nutKg` fixture remains as `BOLTING_KG`.

## ADR-0024 — Part primitive qty from an expression; schema v2 (2026-12-01, accepted)

Context: `Primitive.qty` was a number in schema v1, so a part could not take a count from its inputs. KERNEL §4's built-in parts need one: a skirt's anchor chairs (count by OD class), a saddle's ribs by width, a lug set (issue #21). ROADMAP M2 item 7 builds on this. Decision (DATA-MODEL §6, KERNEL §15.1, §15.4):

- **`PartPrimitiveSchema`** = `PrimitiveSchema` with `qty: ParamScalar`: a number, or an expression over the part's inputs (`n_chairs`, `2*n_ribs`, `-n_bolts` for holes). Only primitives inside a `Part` (scoped parts, snapshots' `resolved.parts`, packs, packages) widen; `LineItem.primitives`, `builtUp` and every evaluated result keep a numeric `qty`.
- **Compile.** `compilePart` parses a string qty against the declared inputs; a problem is reported at `primitives.<i>.qty` (`CompiledPart.qty` holds the parsed expression per primitive).
- **Expand.** `expandPart` evaluates the qty over the resolved inputs (after tables, so a table can drive the count), adds a basis line `<id>.qty = n_chairs = 8`, and multiplies by the instance qty. A qty that fails to evaluate is an error on the derived primitive (path `qty`) and the primitive gets qty 0, so it weighs nothing (a primitive has no unresolved-qty state for geometry/ to report). Any finite value is allowed, as for a numeric qty.
- **Schema v2.** `CURRENT_SCHEMA_VERSION` = 2 with a no-op migration v1 → v2: every v1 document is a valid v2 document. The bump makes a v1 app refuse a v2 document as `newer-version` instead of failing on an expression qty. Archived fixture `reference-cases/fixtures/schema/v2/project.json` (a scoped part with `qty: "n"` and `"2*n"`); the v1 fixture keeps migrating.

Rejected: folding the count into a dimension (`w: "w*n"`), which breaks the basis a checker recomputes; a separate `count` input on `PartInstance`, which the user would have to type and a table could not drive; leaving the schema version at 1 (a loosened field an older app cannot read is a shape change, kernel rules).

## ADR-0025 — Built-in parametric parts: location, ids and loading (2026-12-01, accepted)

Context: ROADMAP M2 item 7 ships the PRD §12.6 parts as Part JSON. ARCHITECTURE §1 already places built-in parts with the datasets ("vendored from oet-datasets"), and M2 items are oet-datasets threads followed by a sync. Decision:

- **Where.** oet-datasets `parts/<name>.json`, one part per file, generated by `scripts/parts/generate.py` from `scripts/parts/templates/`. KERNEL §4 rule values (saddle count, arc, widths, minimum plate thickness, base ring proportions, anchor-chair count by OD class) are read from `rules.supports` by the script, never typed; the saddle chord table is sin(arc/2) computed by it. `scripts/parts/REVIEW.md` lists every default and its source; defaults with no public source are reviewed in oet-datasets #18 (needs-human, non-blocking). `pnpm sync:datasets` now copies `parts/` to `datasets/parts/`.
- **Ids and versions.** `builtin.<file name>`, scope `builtin`, semver per part (1.0.0); snapshots pin the version used, so a later edit never changes an issued revision.
- **Sets.** Counted supports are one instance per set with the count as an input driving expression quantities (ADR-0024): `builtin.saddle-set` (n_saddles = 2), `builtin.anchor-chairs` (n_chairs by OD class table, keys 0.001 mm above each "≤ OD" bound), `builtin.leg-set`, `builtin.support-lugs`, `builtin.lifting-lug`, `builtin.trunnion`. The skirt shell stays a body element (ADR-0022); its base ring and chairs are parts.
- **Loading.** The CLI's `loadDatasetsDir` parses `datasets/parts/*.json` with `parsePart` into `env.parts.builtin` (a refused part is `cli.part-invalid`, the rest still load). The web app will load the same folder in M3.
- **Interpretations recorded for review.** KERNEL §4 "web plate (width 0.3·OD…)" is read as the web's mean height, the web running horn to horn (chord = sin(arc/2)·OD); base plate = chord × saddle width (= wear plate width); ribs on both sides at ≤ 500 mm. Pipe legs/davit/trunnion use pipe rows (NPS an input, schedule a label: Sch 40 legs and bracing, XS davit and trunnion).

Rejected: authoring parts in `packages/core` (built-ins would version with the app instead of with the data, and packs already carry Part JSON in oet-datasets); one part per saddle with `PartInstance.qty` as the count (the count then could not come from a rule or table). No persisted shape change.

## ADR-0026 — Material catalogue and head blank factors from the vendored datasets (2026-12-01, accepted)

Context: `materials` 1.0.0 and `heads.blank` 1.0.0 (oet-datasets #10) are vendored into `datasets/` (#43). Until now the CLI read families and specs from `reference-cases/materials.json` (ADR-0021) and every head used `DEFAULT_HEAD_BLANK` (ADR-0020). Issue #38. Decision:

- **Materials.** `materialCatalogFromDataset(index)` (materials/) maps the dataset's rows onto `MaterialFamily` / `MaterialSpec` (`scope: 'builtin'`, `datasetVersion`, `source: 'materials'`), in file order (the picker's catalogue order, not the key-sorted `resolver.rows`). Aliases are "; "-separated text; an empty density means "family density" for a spec and "no single value" for a family. Rows it cannot map are left out with `material.dataset-row-invalid` (warning). `createEvaluationContext` uses it when `env.materials` is omitted, so the app and the CLI need only pass `datasets`; an explicit `env.materials` (CLI `--materials`, a case-local `materials.json`) still wins. Dataset overrides of `materials` rows are not applied; project specs stay in `scoped.specs` (KERNEL §14.1).
- **Head blanks.** The body builder reads the `heads.blank` row of each head type through the dataset resolver (so pack/library/project overrides apply), passes its numeric factor columns as `HeadOptions.blank`, and appends the row's provenance to the head's basis. Without the dataset or row it keeps `DEFAULT_HEAD_BLANK` silently. Group `heads` (key `type`, label) was registered with the sync.
- `reference-cases/materials.json` is deleted; `ref` still honours a case-local `materials.json`.

Consequences: no persisted shape change. Weights are unchanged: the 1.0.0 rows equal the PRD §14 densities and `DEFAULT_HEAD_BLANK` (`drum-horizontal-cs` unchanged). Snapshots now list the `heads.blank` rows used in `resolved.datasetRows`. Supersedes the material-catalogue bullet of ADR-0021.

## ADR-0029 — Report models in `outputs/` (2026-12-01, accepted)

Context: M3 item 7 (reports). ARCHITECTURE §3 step 8 puts BOM sections, nozzle schedule and MTO groupings in the kernel; the web renderers (PDF, XLSX, CSV) must never compute (rules/web.md). Decision (KERNEL §19):

- `outputs/` regroups an evaluation into report models and only sums: `bomSections` (PRD §19.4 order by line category; anchor bolts with supports, trays and packing with internals, fireproofing with insulation; subtotals finished and ordered), `nozzleSchedule` (projection the builder used, pad as built, studs and bolting kg, weight = nozzle + bolting line), `insulationRows`, `equipmentMto` / `mergeMto`, `equipmentReport`, `projectReport`, `documentNumber`.
- **MTO**: every primitive with a resolved material on a line not in `liquid`, `test-water`, `anchor-bolt`; manager view family × form, procurement view spec × form × size (plate `t`, a dished head the nominal thickness of its element, pipe NPS + schedule, tube OD + wall, section designation); ordered = `orderedKg ?? finishedKg` (as the line's), holes subtract; scrap = ordered × the resolved `scrapPct[form]`; procurement = ordered + scrap; material-less primitives sum to `unassignedKg` so nothing is hidden. Project MTO = Σ equipment MTO × qty.
- **Header**: doc number from the project pattern (`{PROJ}` = job no. → enquiry no. → name; an empty `{AREA}` drops one separator), rev, dataset versions; the content hash is the snapshot's, or for the working state the hash a snapshot issued now would carry (`snapshotContentHash` of the evaluation), so a PDF can be matched with a package (PRD §17).
- Not yet in the model: CG height (no kernel quantity yet), bundle weight and shell/tube-side split (M5), cost page (M7).

Consequences: no persisted shape change; models are derived at report time, not stored in `ProjectResult`.

