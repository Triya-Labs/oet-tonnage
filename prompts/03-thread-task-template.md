# Worker thread task template (coordinator uses this shape when dispatching a thread)

Task: implement roadmap item **M<N>.<k> — <title>** in `oet-tonnage`.

Read first: `CLAUDE.md`, then the sections of `docs/PRD.md`, `docs/DATA-MODEL.md`, `docs/KERNEL.md` and `docs/UI-DESIGN.md` that this item touches: <sections>. Acceptance: <copy the acceptance line from docs/ROADMAP.md>.

Do:
1. Branch `m<N>/<slug>` from `main`; open a draft PR immediately with the template filled.
2. Tests first (hand-derived expected values in comments) for every formula or behaviour; then implement; keep the kernel pure and dependency-free.
3. Update `docs/*.md` touched by the change; add an ADR if a shape, dependency or formula changed.
4. Run `pnpm check`; fix until green; mark the PR ready; `gh pr merge --auto --squash`; watch CI until merged.
5. Report back in one message: landed / deferred (issue #) / needs-human.

Do not: touch files owned by another running thread (<list>); change `docs/PRD.md`; loosen reference-case tolerances; add runtime network calls; add dependencies without an ADR.

Model: <Opus high | Sonnet medium>.
