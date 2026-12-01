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

## ADR-0004 — PDF and XLSX libraries (pending, decide in M3)

Candidates: PDF — `pdf-lib` (programmatic, no DOM) or `jsPDF` + autotable; XLSX — `exceljs` (styles, widths) or SheetJS CE. Decision rule: client-side only, MIT/Apache license, bundle < 400 kB gz combined, supports embedded SVG→PDF (rasterise via canvas if needed). Record choice and measured sizes.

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

## ADR-0011 — `units/`: display conversion, default rounding and input parsing (2026-12-01, accepted)

Context: M1.5 builds `core/units` (PRD §20, DATA-MODEL §9). The PRD fixes storage (SI), the imperial display units and five rounding steps, but leaves open the remaining steps, the rounding mode, how text is written and what input syntax is accepted. Decision (spec in `docs/KERNEL.md` §13):

- **Exact factors.** Inch 25.4 mm, foot 304.8 mm, pound 0.45359237 kg are the 1959 definitions; area, volume, short-ton and mass-rate factors are derived from them in code, never typed as rounded decimals.
- **Two display-only quantities.** `linearMass` (kg/m ↔ lb/ft) and `arealMass` (kg/m² ↔ lb/ft²) are added for section, coil, grating and cladding rates; they are not in `RoundingTable`, so they use the `units/` defaults and no schema changes. Adding them to the settings table later is non-breaking.
- **Defaults the PRD leaves open** (product impact, revisitable via the "Review:" issue): imperial totals 10 lb; area 0.01 m² / 0.1 ft²; volume 0.001 m³ / 0.01 ft³; density 1 kg/m³ / 0.1 lb/ft³; linear mass 0.01 kg/m / 0.01 lb/ft; areal mass 0.1 kg/m² / 0.01 lb/ft². Each imperial step is within a factor ~4 of the metric one.
- **Rounding mode: half away from zero, decimal-safe.** A relative slack of 8 ε (capped at 10⁻⁶ steps) makes decimal halves that doubles store just below .5 (1.005, 0.285) round as typed. Banker's rounding was rejected: datasheets and calculators round halves up, and checkers compare with a calculator (KERNEL §11).
- **Text is locale-free.** Fixed decimals from the step so columns line up; optional thousands separator; imperial lengths/thicknesses as reduced fractions by default because the PRD's steps (1/16, 1/8 in) are fractions; `—` for non-finite values. No `Intl`, so reports are identical on every machine (KERNEL §12).
- **Parsing is strict rather than clever.** A bare number is in the project's display unit; an explicit unit of the same dimension wins. Thousands separators only in groups of three; a decimal comma is refused with a message (`1,5` could be 1.5 or 15). `ton`/`tons` and `gal` are refused as ambiguous. Feet-inches are accepted for lengths. `parse` returns a result, never throws.

Consequences: the UI binds every numeric input and output through `display`/`parse`; reports use `display` with `thousands`. Changing a default step changes printed numbers only, never stored values or weights.
