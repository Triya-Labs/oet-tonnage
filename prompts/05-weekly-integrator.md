# Scheduled task — Weekly integrator and digest (Sunday 20:00 Asia/Kolkata; Opus, medium)

Repository: `oet-tonnage`.

1. On `main`: run `pnpm check` and `pnpm test:ref`. If anything fails, open a `fix/` thread task (or fix it directly if under 30 lines) and note it in the digest.
2. List open PRs older than 3 days: rebase those with conflicts; ping stalled threads with "resolve conflicts and finish"; close abandoned branches whose work merged elsewhere.
3. Update the status table at the end of `docs/ROADMAP.md` (add one if missing): milestone → items done/total, PRs merged this week, open issues by label. Commit via a small PR with auto-merge.
4. Check `oet-datasets` for new tags; if a tag is newer than `datasets/VERSION`, run `pnpm sync:datasets` and open a sync PR.
5. Post the weekly digest in the project conversation (≤15 lines): milestones status; what merged; CI/reference health; usage used this week; **Decisions needed from Shubham** (≤5 bullets, each with a recommended default so a one-word reply suffices); `needs-human` PRs waiting.
