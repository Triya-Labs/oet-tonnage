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
| `bolting.b165` | computed | Bolt count, diameter, raised-face stud length per NPS×class and heavy hex nut AF/H, extracted from public B16.5/B18.2.2 tables (≥ 2 sources agree); dimensions only, the kernel computes stud and nut mass with the bolting material density (ADR-0023) | spot-check |
| `bolting.b1647a`, `bolting.b1647b` | computed | The same columns for ASME B16.47 Series A and Series B flanges, NPS 26–60, class 150–900; three public sources, at least two agreeing (oet-datasets `scripts/bolting.b1647/SOURCE.md`; ADR-0126) | script cross-check; not checked by a person |
| `fitting.b169` | transcribed | Public vendor catalogue | spot-check |
| `section.is`, `section.eu`, `section.us` | transcribed | Published tables | spot-check |
| `section.is-hollow` | transcribed | Square and rectangular (IS 4923) and round (IS 1161) hollow sections from a maker's table: `SHS 100X100X5`, `RHS 100X50X4`, `CHS 114.3X4.5` | every mass against its dimensions within 0.6 % |
| `preset.trays`, `preset.packing`, `preset.platform`, `preset.handrail`, `preset.ladder`, `preset.demister`, `preset.dimple`, `preset.insulation`, `preset.fireproofing`, `preset.davit`, `preset.otl-clearance` | preset | Engineering practice ranges; every value marked approximate | reviewed by maintainer; wide tolerances documented |
| `support.saddle-std`, `support.leg-std`, `support.lug-std`, `support.skirt-chair-std` | transcribed | Support sizes of common US standard details by shell OD, load or bolt size; dimensions only (oet-datasets `scripts/supports.std/SOURCE.md`) | sheets agree; not checked by a person |
| `support.saddle`, `support.leg`, `support.lug`, `support.skirt-base` | transcribed | Load-rated support sizes from published state standards (oet-datasets `scripts/supports.dims/SOURCE.md`) | printed masses; not checked by a person |
| `attach.*-std` | transcribed | Attachment sizes of the same standard details: pipe supports and guides, davits, hinges, skirt openings, insulation rings (oet-datasets `scripts/supports.std/SOURCE.md`); give the default sizes of attachments (KERNEL §5.1) | sheets agree; not checked by a person |
| `rules.supports` | preset | Generic rule-of-thumb tables by OD class | reviewed |
| `preset.dimple` | preset | `DIMPLE JACKET 16/14/12 GA`, `INFLATED JACKET 20/18 GA`: jacket sheet thickness `tMm` (dimensions only: no maker prints a kg/m²; the kernel weighs area × t × ρ, ADR-0097). Gauges at least two of Mueller, DCI, Holloway offer; thickness = median of Mueller, Delta T PLATECOIL and the Wikipedia gauge table (`tMmLo`/`tMmHi`) (oet-datasets `scripts/preset.dimple`) | `verifiedBy script:preset.dimple` (readings of ≥ 2 publishers within 8 %); embossed-panel cross-check in its REVIEW.md |
| `preset.ladder` | preset | `STEEL FIXED LADDER`, `STEEL LADDER CAGE` kg/m: median of ladder-catalogue weight slopes (Cotterman, Tri-Arc) and a member-size calculation (UFGS 05 51 33 sizes); range in `kgPerMLo`/`kgPerMHi` (oet-datasets `scripts/preset.ladder`) | script cross-check of three estimates; wide cage spread flagged in its REVIEW.md |
| `rules.tank` | transcribed | IS 803:1976 tank rules (law.resource.org scan, three readings kept where ≥ 2 agree): top curb angle by diameter (`dMaxMm`, `section`), wind girder Z = 0.059·D²·H (cm³) and its limits, open-top curb angles, supported cone roof rafter spacing (outer 2000, inner 1750 mm), one centre column up to `dMaxMm`, girder and rafter length guides (1.1.0), gangway/handrail/toe board and stair geometry; no spiral-stair kg/m exists in any public source (oet-datasets `scripts/tank.is803`) | script cross-check (OCR consensus) |
| `preset.wind-girder` | transcribed | IS 803:1976 Table 7 section modulus of wind girders, details A–F (angles by IS 808 label, formed plate by `bMm`), `zCm3Shell5` / `zCm3Shell6`; same pipeline as `rules.tank` | script cross-check (OCR consensus) |
| `heads.blank` | preset | Blank diameter and thinning factors by head type/forming | reviewed with citation |
| `stress.sec2d-small` | transcribed | Few common specs × few temperatures | spot-check |
| `tubecount.ch330` | transcribed (test fixture) | Published tube-count table (shell 8.07–42 in, 5/8–1 in tubes, □/Δ pitch, 1–8 passes, OTL per shell on page 1) from a scan, four OCR readings, count kept where ≥ 2 agree and it fits the lattice bound (oet-datasets `scripts/tubecount.ch330`); for the M5 ±2 % tube-count check, not read by evaluation (ADR-0061) | script cross-check; licence basis under review (oet-datasets #22) |
| `materials` | transcribed | Family/spec/form/density | reviewed |
| `parts/*.json` (built-in parts) | parametric `Part` JSON (DATA-MODEL §6, schema v4) | `scripts/parts/generate.py` from templates; KERNEL §4 rule values read from `rules.supports`; vendored to `datasets/parts/`, loaded as the `builtin` part layer (ADR-0025) | every part loads with no diagnostics; a hand-derived weight test per part (`packages/core/test/parts/builtin.test.ts`); defaults without a source in a needs-human review issue |

The `*-std` tables were first merged under other ids and renamed on 2026-12-28 before any release. Their source is a copyrighted industry standard that is not named, at the maintainer's request; no size changed. A revision issued on the test site before that keeps the old id in its recorded rows, which nothing looks up again.

Transcription work is done by Claude Code threads following `oet-datasets/CONTRIBUTING.md`: extract from the PDF with code, never type values from memory, and generate the spot-check sample for a human to verify. A dataset PR is not merged until its spot-check rows carry `verifiedBy`.

## 3. Runtime access (kernel)

`packages/core/src/datasets/` (ADR-0016). The kernel does no I/O: the caller hands it parsed JSON.

- **Registry.** `createDatasetRegistry({ '<name>': () => Promise<json> })` takes one loader per dataset (the web app a dynamic `import()`, so each dataset is its own chunk; the CLI a file read). `load(names?)` calls each loader once, caches it, and returns an index of the requested datasets plus diagnostics (`dataset.load-failed`, `-name-mismatch`, `-not-registered`). `buildDatasetIndex(files)` does the same for files already in hand.
- **Validation on load.** Shape per §1 (`dataset.invalid`); a registered group (`-unknown-group`); key and required value columns present (`-missing-column`); units, if declared, `kg` and `mm` (`-units`). Bad rows are dropped one by one (`-row-length`, `-bad-key`, `-duplicate-key` (first row wins), `-bad-value`); a transcribed row without `verifiedBy` is kept with a `-unverified-row` warning.
- **Natural keys.** Each group (the name before the first `.`) has fixed key columns; a key is the canonical spelling of each part joined with `|`, and the same normaliser runs on dataset rows, override keys and lookups (`datasetKey(name, parts)`):

  | Group | Key columns | Required numeric columns | Default dataset |
  | --- | --- | --- | --- |
  | `pipe` | `nps` (fraction), `schedule` | `odMm`, `wallMm` | `pipe.b36` |
  | `tube` | `odIn` (fraction), `bwg` (integer) | `odMm`, `wallMm` | `tube.tema` |
  | `flange` | `nps`, `cls` (integer), `type` (label) | `massKg` | — (catalogue chosen per project) |
  | `bolting` | `nps`, `cls` | — (read by `evaluate/nozzles`: `count` + `boltDiaMm`, `studLenMm`, `nutAfMm`, `nutHMm`, or `studKg`, `nutKg`; ADR-0023) | `bolting.b165` to NPS 24, else `bolting.b1647a` / `bolting.b1647b` (ADR-0126) |
  | `fitting` | `kind` (label), `nps`, `schedule` | `massKg` | `fitting.b169` |
  | `section` | `designation` (label) | `kgPerM` | — (all `section.*` searched by name) |
  | `preset` | `key` (label) | — | — (`preset.<group>`) |
  | `rules` | `key` (label) | — (read with `row('rules.supports', key)`; `odMaxMm`, `value`, `unit` pass through) | — (`rules.<group>`) |
  | `support` | `key` (label; may contain `|`, e.g. `concrete|120`) | — (source of the built-in saddle, leg, bracket and skirt base sizes, ADR-0119; read by the load check, KERNEL §4.2) | — (`support.<table>`) |
  | `attach` | `key` (label) | — (attachment sizes, KERNEL §5.1) | — (`attach.<table>`) |
  | `heads` | `type` (label: `head-hemi`, `head-ellip`, `head-tori`, `head-flat`) | — (`HeadBlankFactors` columns, read by the body builder; null = not used by that rule, ADR-0026) | `heads.blank` |
  | `stress` | `spec` (label), `temp` (label as printed: `RT`, `100 C`, `200 F`) | `stressMPa` (`tempC`/`tempF` upper bounds, `uns`, `form` pass through; PRD §15 helper only) | `stress.sec2d-small` |
  | `materials` | `id` (exact text) | — (interpreted by `materialCatalogFromDataset`, ADR-0026) | `materials` |
  | `tubecount` | `shellIdIn` (label as printed: `8.07`, `12.00`, `13-1/4`), `odIn` (fraction), `pitchIn` (fraction), `layout` (label: `triangular`, `square`), `passes` (integer) | `count`, `shellIdMm`, `odMm`, `pitchMm` (`otlMm` passes through; null in the file where the source is illegible, so not served; ADR-0061) | `tubecount.ch330` |

  Fractions are multiples of 1/16 written `1/8`, `1-1/4`, `6` (from `1.25`, `"1 1/4"`, `6"`…); schedules drop a `Sch` prefix and upper-case (`sch 80s` → `80S`); integers drop `#`/`Class`; labels upper-case and collapse whitespace (`ismb  200` → `ISMB 200`). Keys are nominal labels; nothing is unit-converted. A new group needs an entry in `DATASET_GROUPS` (and this table).
- **Override layering.** `createDatasetResolver(index, layers)` with `layers = [{ layer: 'pack' | 'library' | 'project', overrides: DatasetOverride[] }]`. Order is fixed, builtin ← pack ← library ← project ← item, whatever the array order; within a layer, later overrides win (`dataset.override-duplicate` warning when they overlap). Overrides are sparse: only the columns they name change. An override may add a row the builtin dataset lacks, and a dataset may exist only as overrides (a project-scoped catalogue such as `flange.mycompany`). Rejected overrides are diagnostics on the resolver: `-override-unknown-dataset`, `-override-bad-key`, `-override-bad-column` (a key column, a provenance column, or not a column of the dataset), `-override-bad-value` (a required numeric column given text). The item layer is one row's own values, passed per lookup as `{ item }`.
- **Lookups.** `row(name, key)` and `rows(name)` (every layered row, sorted by key) return `{ dataset, key, values, provenance: { layer, datasetVersion?, rowId, source }, layers }`, where `layer` is the top layer that changed the row, `datasetVersion` is present when a builtin row underlies it, `rowId` is the key, `source` the dataset name, and `layers` lists which layer/override supplied which columns. Typed accessors: `pipe(nps, schedule)` and `tube(odMm | odLabel, bwg)` → `{ od, wall }` mm; `flange(catalogue, nps, cls, type)` and `fitting(kind, nps, schedule)` → `{ kg }`; `section(designation)` → `{ kgPerM }`; `bolting(nps, cls)` and `preset(group, key)` → `{ values }`. A tube given in mm matches the `odMm` column within 0.001 mm. `geometryResolvers()` plugs `pipe` and `section` into geometry's context (KERNEL §1.1). Misses are diagnostics, never exceptions: `dataset.unknown`, `-bad-key`, `-not-loaded`, `-row-missing`, `-value-missing`.
- **Snapshots.** `used()` returns every row served, keyed `<dataset>|<key>` and sorted, with values and provenance (for `Snapshot.resolved.datasetRows`); item-layer values are left out because they live on the item. `usedVersions()` and `datasetVersions(index)` give name → version for `Snapshot.datasetVersions` and the PDF footer. `describeProvenance(p)` prints `pipe.b36 v1.0.0 row 6|40` or `… (project override)` for basis strings (KERNEL §11).
- Overrides are stored as sparse rows keyed by the dataset's natural key (e.g. `6|150|WN`), never as full copies. Reset per dataset = drop that dataset's overrides.

## 4. Tests

- `packages/core/test/datasets/*.test.ts`: schema validation of every file; uniqueness of keys; monotonic sanity (e.g. flange mass increases with class and NPS); computed formulas against fixtures; spot-check rows vs a second-source fixture file in `oet-datasets/verification/`.
- CI fails if any transcribed row lacks `verifiedBy`, or if `datasets/VERSION` doesn't match a tagged `oet-datasets` release.

## 5. Standard packs (files of v1.0)

New company standards are Excel files of the data book (ADR-0125, ADR-0144). The format below is still read, and nothing in the app writes it any more.

A pack (`packs/<id>/pack.json` + CSV tables) carries lookup tables, parametric parts and projection/pad rules. Format in `docs/DATA-MODEL.md` §6. The app ships none; the first community pack (EIL-based) is maintained in `oet-datasets/packs/eil/` once contributed. In the app a pack is a "company standard": its file is read in Settings → My data (one version per pack id, ADR-0053, ADR-0144), a project uses it by the tick there (its `scoped.packs`), and packages carry the packs their project uses and install them on import. The app installs a pack `.json` whose tables hold their `rows`, or name CSV files (`tables[].csv`) picked together with it; those are read with the kernel's `lookupTableFromCsv` (KERNEL §15.7, ADR-0051/0053).
