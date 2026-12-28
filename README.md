# Tonnage

**Fabrication weight, BOM, MTO and cost estimates for static equipment — free, private, in your browser.**

Part of [Open Engineering Tools](https://openengtools.com). No login, no cookies, no telemetry; everything runs locally and installs as an offline PWA.

> Status: version 1.0.0 is prepared (changelog and release notes in `CHANGELOG.md` and `docs/release-notes/`). The live site goes up when the maintainer tags and deploys (`docs/RELEASE.md`). Roadmap: `docs/ROADMAP.md`.

## What it does

- Models pressure vessels (vertical/horizontal), shell-and-tube exchangers, atmospheric tanks, spheres, silos, jacketed reactors and hairpins from datasheet inputs.
- Computes **fabrication / empty / operating / shop-hydrotest / site-hydrotest** weights — each as modelled + allowance + total — plus bundle weight, CG, liquid volumes.
- Models the details that are usually skipped: nozzle construction (neck, flange, pad, blind, bolting, davit), supports, welded internals/externals, coils and piping, platforms, insulation, lining.
- Lets you build **any custom shape** from parametric primitives (plate, ring, cylinder, cone, sphere zone, torus, revolve, extrude) with spreadsheet-style formulas and sizes from a table, and keep it for all your projects or share it as a file.
- Produces per-equipment A4 PDF reports, XLSX/CSV, project summaries, material take-offs by family × form and spec × form × thickness, and optional rate-card costing.
- Exchanges self-contained `.tonnage.zip` packages between EPCs and vendors, with revision snapshots and a diff view.

## Quick start

Open the app (https://tonnage.openengtools.com once it is live, or run it yourself, see Develop) in a current desktop browser (Chrome or Edge also let a project link to a local file). There is nothing to install or sign in to.

1. On Home, choose **Open sample project** for a modelled example, or **New project**.
2. Press **+** beside a group in the project tree to open the **New equipment** form. Fill in the datasheet values and choose **Create**: the elements, supports and defaults are generated.
3. Work through the tabs (Elements, Nozzles, Supports, Internals, Piping/coils, Platforms, Insulation/lining, Attachments, Settings). The live panel on the right shows fabrication, empty, operating and hydrotest weights as you type, each as modelled + allowance + total.
4. Set the equipment's **maturity** so that the allowance matches how much you have modelled.
5. **Reports** makes the PDF, workbook, BOM and material take-off. **Package** exports a `.tonnage.zip` that opens on any machine, which is also your backup.

**Help** (the question-mark button in the top bar, or the link on Home) explains each tab, the keyboard shortcuts of the tables, revisions, cost, packages and your own data. It is part of the app and works offline; it opens at the page of the tab you are on. The design and data model behind it are in `docs/`.

### Offline use and your data

- Tonnage is an installable PWA. After the first visit the app, the datasets and the report generators are stored in the browser, so it works with no connection. Use your browser's install option if you want it as a desktop app.
- No account, no analytics, no network requests while you work. Projects, your own data and settings live in this browser (IndexedDB and local storage). Clearing site data or using a private window removes them, so export a package of anything you need to keep.
- A new version shows a "reload" banner; it never reloads while you are editing.

## Repository map

| Path | What |
| --- | --- |
| `docs/PRD.md` | Product requirements and the binding decision log |
| `docs/ARCHITECTURE.md` · `DATA-MODEL.md` · `KERNEL.md` | How it is built |
| `docs/DATASETS.md` · `TESTING.md` · `UI-DESIGN.md` · `ROADMAP.md` · `DECISIONS.md` | Datasets, verification, design brief, milestones, ADRs |
| `docs/RELEASE.md` · `CHANGELOG.md` | How a release is prepared, tagged and deployed; what changed |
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

See `CONTRIBUTING.md`. Dataset corrections and standard packs go to `oet-datasets`. Real-world validation cases (anonymised datasheet + as-built weight) are the most valuable contribution — use the "Validation case" issue form (it asks for an anonymised datasheet or `.tonnage.zip`, the as-built weight and its source).

## License

MIT. Catalogue data in `datasets/` is factual data transcribed from public sources with attribution; see each dataset's `source`.
