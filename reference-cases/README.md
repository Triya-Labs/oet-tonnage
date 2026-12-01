# Reference cases

Hand-checked worked examples run by CI through `tonnage-cli ref` (`pnpm test:ref`). Layout and required set: `docs/TESTING.md` §2. Harness rules: ADR-0021.

```
reference-cases/
  <slug>/case.json        complete ProjectDoc with exactly one equipment
  <slug>/expected.json    see below
  <slug>/README.md        the hand calculation, line by line, or the citation
  <slug>/materials.json   optional: a catalogue { families, specs } replacing the materials dataset for this case
  community/<slug>/…      contributed real items (looser tolerance)
  fixtures/schema/vN/…    archived documents for migration tests (no case.json, not run)
```

`expected.json`:

```json
{
  "fabricationKg": 0,
  "emptyKg": 0,
  "operatingKg": 0,
  "shopHydroKg": 0,
  "siteHydroKg": 0,
  "bundleKg": 0,
  "tolerancePct": 0.5,
  "allowWarnings": ["code.the-case-expects"]
}
```

- Each weight is the bucket **total** (modelled + allowance) for one unit, kg, as the live panel shows it. Show the allowance step in the README.
- `bundleKg` (optional, exchangers): the bundle **total** (modelled + allowance, KERNEL §6.6), checked with the same tolerance; on equipment without a bundle it fails the case.
- A case passes when every weight is within `tolerancePct` % of the expected value, and fails on:
  - any error diagnostic;
  - any warning whose code is not listed in `allowWarnings` (a missing builder is a warning, so a partial weight never passes);
  - two evaluations that differ (determinism);
  - a missing `README.md`, or a `case.json` without exactly one equipment;
  - a missing weight or an unknown key in `expected.json`. `cgMm` (TESTING §2) is refused until the kernel computes it.
- Datasets come from the vendored `datasets/` (`--datasets <dir>` to use others); material families and specs from its `materials` dataset (ADR-0026).

Run one case directory or all of them:

```
pnpm test:ref
pnpm --filter @oet/tonnage-core exec tsx bin/tonnage-cli.ts ref ../../reference-cases/<slug>
pnpm --filter @oet/tonnage-core exec tsx bin/tonnage-cli.ts eval ../../reference-cases/<slug>/case.json --summary
```

A package exported from the app (one equipment) is checked against a case's `expected.json` and README in place of its `case.json` with `--package` (ADR-0054); the `reactor-internals` e2e does this with the package it authors in the UI:

```
pnpm --filter @oet/tonnage-core exec tsx bin/tonnage-cli.ts ref ../../reference-cases/<slug> --package <file.tonnage.zip>
```
