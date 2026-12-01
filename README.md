# Tonnage

**Fabrication weight, BOM, MTO and cost estimates for static equipment — free, private, in your browser.**

Part of [Open Engineering Tools](https://openengtools.com). No login, no cookies, no telemetry; everything runs locally and installs as an offline PWA.

> Status: pre-release. Follow `docs/ROADMAP.md`. Public beta at https://tonnage.openengtools.com once M3 lands.

## What it does

- Models pressure vessels (vertical/horizontal), shell-and-tube exchangers, atmospheric tanks, spheres, silos, jacketed reactors and hairpins from datasheet inputs.
- Computes **fabrication / empty / operating / shop-hydrotest / site-hydrotest** weights — each as modelled + allowance + total — plus bundle weight, CG, liquid volumes.
- Models the details that are usually skipped: nozzle construction (neck, flange, pad, blind, bolting, davit), supports, welded internals/externals, coils and piping, platforms, insulation, lining.
- Lets you build **any custom shape** from parametric primitives (plate, ring, cylinder, cone, sphere zone, torus, revolve, extrude) with a tiny expression language and lookup tables, and save it to a library or a shareable standard pack.
- Produces per-equipment A4 PDF reports, XLSX/CSV, project summaries, material take-offs by family × form and spec × form × thickness, and optional rate-card costing.
- Exchanges self-contained `.tonnage.zip` packages between EPCs and vendors, with revision snapshots and a diff view.

## Repository map

| Path | What |
| --- | --- |
| `docs/PRD.md` | Product requirements and the binding decision log |
| `docs/ARCHITECTURE.md` · `DATA-MODEL.md` · `KERNEL.md` | How it is built |
| `docs/DATASETS.md` · `TESTING.md` · `UI-DESIGN.md` · `ROADMAP.md` · `DECISIONS.md` | Datasets, verification, design brief, milestones, ADRs |
| `docs/AUTODRIVE.md` · `prompts/` | How development runs autonomously with Claude Code |
| `packages/core` | `@oet/tonnage-core` — the calculation kernel |
| `apps/web` | The PWA |
| `datasets/` | Vendored from [`oet-datasets`](https://github.com/shubhs650/oet-datasets) |
| `reference-cases/` | Hand-checked worked examples run in CI |

## Develop

```
pnpm install
pnpm dev
pnpm check
```

## Contribute

See `CONTRIBUTING.md`. Dataset corrections and standard packs go to `oet-datasets`. Real-world validation cases (anonymised datasheet + as-built weight) are the most valuable contribution — use the "Validation case" issue template.

## License

MIT. Catalogue data in `datasets/` is factual data transcribed from public sources with attribution; see each dataset's `source`.
