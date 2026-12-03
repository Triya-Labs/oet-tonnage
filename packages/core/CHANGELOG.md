# @oet/tonnage-core

## 1.0.0

### Major Changes

- First stable release of the calculation kernel (Tonnage 1.0).

  - Weights for pressure vessels, shell-and-tube exchangers (including kettle reboilers and hairpins), atmospheric tanks, spheres, silos, jacketed reactors and custom equipment, as fabrication, empty, operating, shop-hydrotest and site-hydrotest buckets, each as modelled weight plus allowance.
  - Parametric primitives, an expression language, lookup tables, parts and standard packs; materials, datasets and override layering with provenance.
  - Centre of gravity per bucket from line positions (ADR-0111), the ring girder support part (ADR-0106, ADR-0107), the quick-thickness helper, rate-card costing, revision snapshots, package export/import and project/package diff.
  - Fifteen hand-checked reference cases run in CI; every `hand_calc.py` agrees with its `expected.json`.
  - Persisted shapes are versioned (`schemaVersion`) with append-only migrations; documents from the 0.x series open unchanged.
