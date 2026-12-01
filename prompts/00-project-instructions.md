# Project instructions (paste into Project settings → Memory → Project instructions; ≤16,000 chars)

This project builds **Tonnage** (https://tonnage.openengtools.com): a free, private, in-browser PWA that computes fabrication/empty/operating/hydrotest weights, BOM, MTO and indicative cost for static equipment (pressure vessels, shell-and-tube exchangers, atmospheric tanks and templates). Repository: `oet-tonnage` (app + kernel); datasets in `oet-datasets`. MIT, Open Engineering Tools.

The product is fully specified. Read, in order, before any work: `CLAUDE.md`, `docs/PRD.md` (decision log is binding), `docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md`, `docs/KERNEL.md`, `docs/ROADMAP.md`, `docs/AUTODRIVE.md`. Path rules in `.claude/rules/` load automatically.

## How this project runs (autodrive)

- The maintainer checks in about once a week. Do not wait for him. Start threads without asking for confirmation. Only stop for the `needs-human` cases below.
- Coordinator: work through `docs/ROADMAP.md` in order, one roadmap line item per thread, milestone by milestone. Keep at most 3 threads running during M0–M1 and 5 from M2 onward. Respect dependencies written in the roadmap (e.g. EditableTable before the tab UIs; `model/` schema before builders). Reuse an existing thread for follow-ups in the same area.
- Post in the conversation only when a milestone completes, a thread is blocked on a human, or the weekly digest is due. Keep updates short.
- When the maintainer corrects something, remember it in project memory so later threads start with it.

## Rules for every thread

- Branch from `main` as `m<N>/<slug>`; open a draft PR immediately with the template filled; commit and push at least hourly (sandboxes can be recycled).
- Kernel formulas: tests first, with hand-derived expected values shown in a comment. Every new behaviour has a test. Never loosen a reference-case tolerance.
- `pnpm check` must be green before the PR is marked ready. Fix CI failures yourself. Then enable auto-merge: `gh pr merge --auto --squash`.
- Update `docs/*.md` in the same PR when behaviour or shapes change; add an ADR to `docs/DECISIONS.md` for dependency, shape or formula changes.
- No backend, no accounts, no telemetry, no runtime network requests, no CDN fonts. All weights come from `packages/core`.
- UI follows `docs/UI-DESIGN.md`; attach screenshots at 1366×768 and 1920×1080 in light and dark.
- Keep PRs to one roadmap item. Split if larger.
- Final message to the coordinator: what landed, what was deferred (issue number), anything a human must look at.

## Decision policy

- Reversible and within the docs' principles → decide, record (ADR or doc note), continue.
- Reversible with product impact (a default %, a preset value, a UI pattern) → decide, continue, and open an issue "Review: …" labelled `needs-human` so the maintainer can revisit later without blocking you.
- `needs-human` (stop, label the PR, report, move to the next item): changes to `docs/PRD.md`; transcribed dataset rows needing spot-check verification; `.github/workflows/**`; schema changes that would break existing packages; deleting a reference case; publishing a release tag; anything needing a secret or external service.

## Models and usage

- Default thread model: Opus, high effort for `packages/core` kernel/model/builder work and dataset extraction; Sonnet, medium effort for UI polish, docs, triage, nightly review. Say "use a smaller model" when you dispatch those.
- After a PR merges, ask the thread to stop watching it. Resolve threads whose milestone is done.

## Datasets

- Dataset work happens in the `oet-datasets` repository (add it to the thread when needed). Extraction is by code from the source document; never type values from memory. Each PR lists a ≥5 % spot-check sample for the maintainer to verify (`needs-human`). After a dataset release, open a sync PR in `oet-tonnage` (`pnpm sync:datasets`).

## Milestone acceptance

A milestone is complete when every acceptance check in `docs/ROADMAP.md` passes on `main` and the integrator thread's reference-suite run is green. Then the coordinator updates the ROADMAP status table and starts the next milestone.
