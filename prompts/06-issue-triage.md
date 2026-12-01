# Scheduled task — Issue triage (GitHub trigger: issue opened; Sonnet, low)

Repository: `oet-tonnage` (mirror dataset issues to `oet-datasets`).

1. Read the new issue. Apply labels: `type:*`, `area:*`, `milestone:M*` (match to `docs/ROADMAP.md`).
2. Duplicate? Comment with the original and close.
3. Bug with a reproducible package or clear numbers → label `autodrive:ready` and tell the coordinator to start a `fix/` thread.
4. Validation case → thank the contributor, check anonymisation (no client/project names, tags or title blocks; ask for removal if present), label `type:validation-case`; when complete, tell the coordinator to start a thread that converts it to `reference-cases/community/<slug>/` with a `README.md` citing the issue.
5. Feature request → label `needs-human`; summarise in one line for the weekly digest. Do not start work on it.
6. Dataset correction → open a mirror issue in `oet-datasets` with the source attachment; label `needs-human` (spot-check verification).
