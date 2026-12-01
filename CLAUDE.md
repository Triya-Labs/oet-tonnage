# Tonnage — instructions for Claude Code

Tonnage is a free, private, in-browser PWA that computes fabrication/empty/operating/hydrotest weights, BOM, MTO and indicative cost for static equipment (pressure vessels, shell-and-tube exchangers, atmospheric tanks). Part of Open Engineering Tools. MIT.

## Read first, in this order

1. `docs/PRD.md` — what we are building. The decision log at the end is binding.
2. `docs/ARCHITECTURE.md` — the three layers and the evaluation pipeline.
3. `docs/DATA-MODEL.md`, `docs/KERNEL.md` — the shapes and formulas you code against.
4. `docs/ROADMAP.md` — which milestone your task belongs to and its acceptance checks.
5. `docs/AUTODRIVE.md` — how threads work without a human in the loop.
6. `.claude/rules/` — path-scoped rules (kernel, UI, datasets, testing) are loaded automatically.

## Non-negotiables

- No backend, no accounts, no analytics, no runtime CDN/font/network calls. Everything runs in the browser.
- All weights come from `packages/core`. The UI never computes a weight.
- Every formula has a unit test with a hand-derived expected value in a comment. Every new behaviour has a test. `pnpm check` must be green before a PR is opened.
- Modelled weight and allowance are always separate; estimates are labelled estimates.
- Never transcribe dataset values from memory. Extraction is from the source document by code; spot-checks are listed for a human.
- Persisted shapes change only with a migration + ADR in `docs/DECISIONS.md`.
- Keep PRs small (one roadmap line item), reversible, and described per `.github/PULL_REQUEST_TEMPLATE.md`.

## Commands

```
pnpm install
pnpm dev          # apps/web
pnpm check        # typecheck + lint + unit + reference cases + build + e2e + size — CI runs this
pnpm test         # unit tests
pnpm test:ref     # reference cases
pnpm e2e          # needs `pnpm build` first; PLAYWRIGHT_CHROMIUM_EXECUTABLE=<path> to use a preinstalled Chromium
pnpm format       # prettier --write (lint fails on unformatted code)
pnpm screenshots  # 1366×768 + 1920×1080, light + dark → apps/web/screenshots/ (attach to UI PRs)
```

## Working style

- Branch from `main`; name `m<N>/<slug>`; one PR per task; squash merge.
- Commit and push work-in-progress at least every hour (cloud sandboxes can be recycled).
- If a decision isn't covered by the docs: pick the option that matches the PRD principles (§4), record it as an ADR, and continue. Do not stop to ask unless the decision is irreversible or touches a `needs-human` path (see AUTODRIVE.md).
- When you change behaviour or shapes, update the relevant `docs/*.md` in the same PR.
- UI work: follow `docs/UI-DESIGN.md`; attach screenshots (1366×768 and 1920×1080, light + dark) in the PR.
