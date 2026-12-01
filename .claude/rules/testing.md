---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "reference-cases/**"
  - "apps/web/e2e/**"
---

# Testing rules

- Tests are written before implementation for kernel formulas (TDD); expected values are hand-derived and shown in a comment.
- Reference cases (`reference-cases/<slug>/`) carry `case.json`, `expected.json` (tolerances) and a `README.md` with the hand calculation or citation. Tolerance ±0.5 % for deterministic cases.
- No snapshot tests on numeric results; snapshots only for SVG/PDF layout.
- Deterministic: evaluate twice → deep-equal. Round-trip: export → import → equal `contentHash`.
- A failing test is fixed, not skipped or deleted. If a test is genuinely wrong, the PR explains why with the corrected hand calculation.
- Keep e2e flows short and named after the user story ("quick-start-to-five-weights", "paste-300-nozzles", "package-round-trip").
