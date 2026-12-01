# Tonnage — Datasets

Status: v0.1. Datasets are authored and reviewed in the separate `oet-datasets` repository and vendored into `datasets/` here by `scripts/sync-datasets.mjs`. Never hand-edit `datasets/` in this repo; open a PR in `oet-datasets`.

## 1. File format

Every dataset is one JSON file:

```json
{
  "name": "flange.texasflange",
  "version": "1.0.0",
  "kind": "transcribed",                    // or "computed" | "preset"
  "source": "Texas Flange catalogue C v5 (public PDF)",
  "sourceUrl": "https://texasflange.com/wp-content/uploads/2019/06/catalog-c-v5.pdf",
  "sourceRevision": "2019-06",
  "license": "Factual data transcribed from a public catalogue; attribution required",
  "unitsIn": "lb",                          // original units
  "units": { "mass": "kg", "length": "mm" }, // normalised units
  "note": "Typical catalogue weights; vendors vary ±5 %",
  "columns": ["nps", "cls", "type", "massKg", "srcValue", "verifiedBy", "verifiedOn"],
  "rows": [
    ["6", 150, "WN", 11.8, "26 lb", "ssp", "2026-11-10"]
  ]
}
```

Rules:

- `rows` are arrays in `columns` order (compact; thousands of rows).
- Transcribed datasets keep `srcValue` (original text) and `verifiedBy`/`verifiedOn` per row. Computed datasets store only inputs (e.g. OD, wall) and let the kernel compute mass.
- `name` is `<group>.<catalogue>` for multi-catalogue groups (`flange.texasflange`, `flange.<other>`); a project chooses the catalogue per group.
- Semver: patch = corrections to values, minor = added rows, major = column/shape change (requires kernel migration).

## 2. Dataset inventory and acquisition plan

| Name | Kind | Build method | Acceptance |
| --- | --- | --- | --- |
| `pipe.b36` | computed | Script generates NPS ⅛″–60″ × all B36.10M/B36.19M schedules from published OD and wall tables; the script's input table is itself transcribed with provenance | 20 spot rows vs a second published table; kg/m within 0.5 % |
| `tube.tema` | computed | OD ½″–2″ × BWG 8–22 from the BWG gauge table | gauge table spot-checked |
| `flange.texasflange` | transcribed | PDF → text extraction (pdfplumber) → parse tables → JSON; human spot-check 5 % | 5 % spot rows match; row count matches catalogue |
| `flange.<second>` | transcribed | Second public catalogue chosen in M2 (issue #: dataset-second-catalogue) | same |
| `bolting.b165` | computed + transcribed | Stud/nut dims per size (transcribed) → mass computed; bolt count/size per NPS×class (transcribed from B16.5/B16.47 tables as published in catalogues) | spot-check |
| `fitting.b169` | transcribed | Public vendor catalogue | spot-check |
| `section.is`, `section.eu`, `section.us` | transcribed | Published tables | spot-check |
| `preset.trays`, `preset.packing`, `preset.platform`, `preset.handrail`, `preset.ladder`, `preset.demister`, `preset.dimple`, `preset.insulation`, `preset.fireproofing`, `preset.davit`, `preset.otl-clearance` | preset | Engineering practice ranges; every value marked approximate | reviewed by maintainer; wide tolerances documented |
| `rules.supports` | preset | Generic rule-of-thumb tables by OD class | reviewed |
| `heads.blank` | preset | Blank diameter and thinning factors by head type/forming | reviewed with citation |
| `stress.sec2d-small` | transcribed | Few common specs × few temperatures | spot-check |
| `materials` | transcribed | Family/spec/form/density | reviewed |

Transcription work is done by Claude Code threads following `oet-datasets/CONTRIBUTING.md`: extract from the PDF with code, never type values from memory, and generate the spot-check sample for a human to verify. A dataset PR is not merged until its spot-check rows carry `verifiedBy`.

## 3. Runtime access (kernel)

- `core/datasets/registry.ts` lists datasets with lazy loaders; the UI code-splits by dataset.
- Override layering order: builtin → pack → library → project-scoped → item. `resolve(name, key)` returns `{ value, provenance: { layer, version, rowId, source } }`.
- Overrides are stored as sparse rows keyed by the dataset's natural key (e.g. `nps|cls|type`), never as full copies.
- Datasets record `version`; snapshots store `datasetVersions` and resolved row values.

## 4. Tests

- `packages/core/test/datasets/*.test.ts`: schema validation of every file; uniqueness of keys; monotonic sanity (e.g. flange mass increases with class and NPS); computed formulas against fixtures; spot-check rows vs a second-source fixture file in `oet-datasets/verification/`.
- CI fails if any transcribed row lacks `verifiedBy`, or if `datasets/VERSION` doesn't match a tagged `oet-datasets` release.

## 5. Standard packs

A pack (`packs/<id>/pack.json` + CSV tables) carries lookup tables, parametric parts and projection/pad rules. Format in `docs/DATA-MODEL.md` §6. The app ships none; the first community pack (EIL-based) is maintained in `oet-datasets/packs/eil/` once contributed. Packs install into the user library and can be project-scoped by packages.
