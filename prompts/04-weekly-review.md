# Scheduled task — Weekly review (Sunday 03:00 Asia/Kolkata; Sonnet, medium)

Repository: `oet-tonnage` (and `oet-datasets` if PRs merged there in the last 7 days).

1. List PRs merged into `main` in the last 7 days (`gh pr list --state merged --search "merged:>=<date 7 days ago>"`).
2. For each, review the diff against: `docs/PRD.md` §4 principles; `.claude/rules/*`; `docs/KERNEL.md` formulas (recompute one numeric fixture by hand per formula touched); `docs/UI-DESIGN.md` for UI diffs; no runtime network calls; tests present with hand-derived expectations; docs/ADR updated when shapes changed.
3. For each violation or likely bug: open an issue labelled `type:bug, autodrive:ready` with the file, line, what is wrong and the corrected expectation. Do not revert. Do not open PRs yourself unless the fix is a one-line test expectation error you have verified by hand — then open a `fix/` PR with auto-merge.
4. If nothing was merged or nothing is wrong, post nothing. Otherwise post a ≤5-line summary in the project conversation.
