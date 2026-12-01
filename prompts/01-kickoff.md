# Kickoff prompt (first message in the project conversation, after the repo is pushed and instructions are set)

Start Tonnage in autodrive. Read `CLAUDE.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DATA-MODEL.md`, `docs/KERNEL.md`, `docs/ROADMAP.md`, `docs/AUTODRIVE.md` in the `oet-tonnage` repository first.

Then, without asking me to confirm:

1. Start **one** M0 thread: "M0 bootstrap". It decides the UI framework (ADR-0003 in `docs/DECISIONS.md`, defaulting to React + TypeScript + Vite + TanStack Table + Zustand unless it documents a stronger reason), scaffolds `apps/web` with the Vite PWA plugin, theme tokens (light default, designed dark), the empty three-pane workbench shell, eslint/prettier/vitest/Playwright config, a trivial e2e test, and makes `pnpm check` green end-to-end including the placeholder `tonnage-cli`. It must not implement any kernel logic. PR → auto-merge.
2. When M0 merges, start M1 threads in the order listed in `docs/ROADMAP.md`, at most 3 at a time: `model/` first (alone, it owns the schema), then `geometry/` + `expr/` + `units/` in parallel, then `materials/` + `datasets/` + `buckets/allowance/`, then `parts/`, then `evaluate/`, then `snapshots/package/`, then CLI + reference cases + benchmark. Each thread writes tests first with hand-derived expected values, keeps `pnpm check` green, opens one PR and enables auto-merge.
3. In parallel with M1, start one thread in `oet-datasets` for M2 item 1 (`pipe.b36` + `tube.tema` generators with provenance) — add that repository to the thread when needed.
4. Set up the scheduled tasks described in `docs/AUTODRIVE.md` §7 using the prompts in `prompts/04-nightly-review.md`, `prompts/05-weekly-integrator.md` and `prompts/06-issue-triage.md` (schedule in Asia/Kolkata time).
5. Post in this conversation only when a milestone completes, when something is `needs-human`, and for the weekly digest. Keep every update under ten lines.

Remember these preferences in project memory: start threads without confirmation; one roadmap item per thread; at most 3 concurrent threads in M0–M1 and 5 afterwards; Opus/high for kernel and dataset work, Sonnet/medium for UI polish, docs, triage and the nightly review; stop watching PRs after merge.

Go.
