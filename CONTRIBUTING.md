# Contributing to Tonnage

Thanks for helping. Tonnage is developed largely by autonomous Claude Code threads following `docs/AUTODRIVE.md`; human contributions follow the same rules.

## Ground rules

- Read `CLAUDE.md` and the docs it points to before changing code.
- One PR per roadmap line item or bug. Keep it small and reversible.
- `pnpm check` must be green. CI enforces it; auto-merge is enabled for green PRs outside protected paths.
- Formulas need tests with hand-derived expected values. Behaviour changes need doc updates in the same PR.
- Persisted shapes change only with a migration and an ADR.

## What is most useful

1. **Validation cases**: an anonymised datasheet (dimensions, thicknesses, nozzle list, internals) and the as-built or vendor-final fabrication weight. Open a "Validation case" issue (a form that asks for each of these); a thread will turn it into `reference-cases/community/<slug>/`.
2. **Dataset corrections and new catalogues**: in [`oet-datasets`](https://github.com/shubhs650/oet-datasets). Never from memory — attach the source page.
3. **Standard packs**: company support/clip/lug standards as lookup tables + parts (see `docs/DATA-MODEL.md` §6).
4. **Bugs with a package**: attach a `.tonnage.zip` that reproduces it (strip cost data if needed).

## Branches and commits

`main` is protected. Branch `m<N>/<slug>` for roadmap work, `fix/<slug>` for bugs. Conventional commit messages (`feat(core): …`, `fix(web): …`, `data: …`, `docs: …`). Squash merge.

## Code of conduct

Be precise, be kind. Disagreements are settled with a worked example or a citation.
