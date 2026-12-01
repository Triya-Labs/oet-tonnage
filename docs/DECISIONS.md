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

## ADR-0013 — `geometry/`: primitive evaluation contract and the gaps KERNEL §1 left open (2026-12-01, accepted)

Context: M1.2 implements every KERNEL §1 primitive. The table fixes the formulas but not how a primitive receives dataset rows and density, what it reports besides mass, or several parameter details. Decision (spec now in KERNEL §1 and §1.1):

- **Geometry takes resolved numbers.** Expressions are evaluated by `parts/` before geometry runs; density and dataset rows come through a context (`densityKgM3`, `resolvePipe`, `resolveSection`), so `materials/` and `datasets/` plug in without geometry knowing about layers. Provenance from the resolver is passed through for the BOM.
- **Pipe kg/m uses π·ρ·(OD − t)·t·10⁻⁶**, which equals ASME B36.10M's 0.0246615·(OD − t)·t at 7850. KERNEL had the constant rounded to 0.02466 (−0.006 %); the exact form matches the standard's tabulated masses, which the M2 spot-checks compare against.
- **Parameter gaps filled:** `basis` defaults to ID for cylinders and cones (always printed in the basis string); a cone given both `h` and `halfAngle` uses `h`; `sphere-zone` chords are on one hemisphere, and a zone across the equator uses signed `z_top`/`z_bot`; a coil's kg/m is `kgPerM`, else `od` + `wall`, else `nps` + `schedule`, with `halfPipe` a numeric 0/1 flag so it can come from an expression (no new label param); `revolve` sweep defaults to 360° and, without `t`, is a solid of revolution by Pappus (mirrors `extrude`'s solid mode, for forged rings).
- **Cone mean diameter stays (d1+d2)/2 ± t** as KERNEL states. The exact mid-surface offset is ± t / cos α; the mass difference is t·(1/cos α − 1)/Dm: 0.15 % at α = 30° and 0.4 % at 45° for D/t = 100, inside the ±3 % accuracy target. Revisit with a reference case if steep cones show a gap.
- **Results are per-unit and × qty.** `finishedKg`, `areaM2`, `solidVolumeM3` and `lengthM` are signed (× qty) so a line sums them directly; `unitKg` and `kgPerM` are per one. `solidVolumeM3` is the material volume `buckets/` can use for displacement.
- **Basis numbers are formatted without locale calls:** inputs as entered (≤ 3 decimals), computed values to 4 significant figures with thousands grouping. `units/` owns display rounding for the UI; basis strings only need to be recomputable with a calculator.

Consequences: no persisted shape changes. `evaluate/` (M1.10) composes line basis strings from the primitive ones and attaches the material label. Ordered weight for cone blanks and pipe/tube stock lengths is not specified in KERNEL §1 and is tracked as a follow-up.
