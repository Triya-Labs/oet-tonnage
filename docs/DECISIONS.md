# Tonnage — Architecture decision records

Append-only. One entry per decision that changes shapes, formulas, dependencies or process. Threads add an ADR in the same PR as the change. Format: context → decision → consequences.

## ADR-0001 — Pure TypeScript kernel, no Python in the browser (2026-11-01, accepted)

Context: the owner's habit is Python; Pyodide would allow Pint/handcalcs. Decision: `@oet/tonnage-core` is dependency-free TypeScript; no Pyodide. Consequences: instant startup, live panel on every keystroke, small offline cache; verification discipline carried over via `reference-cases/` and TDD.

## ADR-0002 — pnpm workspace: `packages/core` + `apps/web` (2026-11-01, accepted)

Context: the kernel must run headless (CLI, CI) and in the browser. Decision: two packages in one repo; core publishes nothing externally for now but is importable by path. Consequences: strict import direction (web → core); CLI in core.

## ADR-0003 — UI framework (pending, decide in M0)

Context: PRD leaves it to the implementer. Default proposal: React 18 + TypeScript + Vite + a headless table primitive (TanStack Table) + Zustand store; alternative: SvelteKit (static adapter). Decision rule: pick the one with the strongest editable-grid story and record benchmarks for a 300-row grid. The M0 thread must fill in this ADR with the choice and reasons.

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
