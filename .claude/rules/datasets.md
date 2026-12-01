---
paths:
  - "datasets/**"
  - "scripts/sync-datasets.mjs"
---

# Dataset rules

- `datasets/` is vendored from the `oet-datasets` repository. Do not edit files here; open a PR in `oet-datasets` and run `pnpm sync:datasets`.
- Never type a catalogue value from memory. Values come from code that reads the source document (PDF/CSV); the script and its input are committed in `oet-datasets`.
- Every transcribed row carries `srcValue`, `verifiedBy`, `verifiedOn`. Rows without `verifiedBy` fail CI. Spot-check samples (≥5 %) are listed in the PR for a human to tick; a thread never marks `verifiedBy` with its own name for sampled rows.
- Computed datasets store inputs only (e.g. OD, wall) and let the kernel compute mass.
- Normalise to kg/mm at import; keep originals in `srcValue`.
- Bump semver on every change; the kernel pins dataset versions in snapshots.
