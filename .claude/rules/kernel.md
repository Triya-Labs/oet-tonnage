---
paths:
  - "packages/core/**"
---

# Kernel rules (`@oet/tonnage-core`)

- Zero runtime dependencies except `zod` (validation) and `fflate` (zip). Anything else needs an ADR.
- Pure functions only: no `Date.now()`, `Math.random()`, globals, I/O, DOM. Ids and timestamps are passed in.
- Every public function has a JSDoc stating units (mm, m², m³, kg, kg/m³) and a reference to the `docs/KERNEL.md` section it implements.
- Every formula ships with a fixture test whose expected value is derived by hand in a comment (show the arithmetic).
- Numbers are plain `number` in SI; never convert units inside the kernel except in `units/` display helpers.
- Errors in user data (bad expression, missing dataset row, negative mass) become `Diagnostic` entries on the result, never thrown exceptions; the evaluation always completes.
- `evaluateEquipment` must stay < 50 ms for the 300-line benchmark fixture; run `pnpm bench` when touching the pipeline.
- Changing any persisted shape = add a migration + fixture + ADR. Never edit an existing migration.
- Basis strings follow `docs/KERNEL.md` §11 and must let a checker recompute the number with a calculator.
